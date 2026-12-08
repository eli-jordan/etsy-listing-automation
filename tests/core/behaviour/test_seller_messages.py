"""Every message the seller sends gets its kind from one classifier, on both ways the app hears
of it: the extension's send report (``/sent``) and a conversation read (spec, *How a message
the seller sent gets its type*; ADR-0070, *One way to know what the seller sent*). Each stage
of an order meets each way a seller sends; the kind must be the same on both paths. Every case
runs on a temp workspace's real stores."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups import messages as follow_up_messages
from etsy_listings.core.application.orders import messages as order_messages
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.receipts import reports, sent
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.application.receipts.sent import OWN_WORDS, Placed
from etsy_listings.core.config.custom_designs import as_buyer_message_kind
from etsy_listings.core.config.follow_ups import as_follow_up_kind
from etsy_listings.core.conversations import Conversation, ConversationStore
from etsy_listings.core.follow_ups import FollowUp, SentOrSkipped
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    Parcel,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.events import Drafted
from etsy_listings.core.orders.model import new_event
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
ORDERED = NOW - timedelta(days=8)
MODEL = "nano-banana-2.1"
OWN = "Sounds good! I'll have another look at the colours tonight and get back to you."


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    return Workspace.discover(root_override=workspace_root)


# ---------------------------------------------------------------------------
# Stages


def _settings(workspace: Workspace):
    return workspace.capture_settings().custom_designs


def _taken_in(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=RECEIPT, listing=FIXTURE_LISTING, variant=Variant(colour="Ivory", size="M")
    )
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Lena")
    transitions.intake(store, order, at=ORDERED, fields=fields)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ORDERED)
    return store


def _photo_refused(workspace: Workspace) -> None:
    store = _taken_in(workspace)
    transitions.photo_checked(store, RECEIPT, problem="the face is in shadow", at=ORDERED)


def _proof_ready(workspace: Workspace) -> OrderStore:
    store = _taken_in(workspace)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ORDERED)
    version = Version(id="v1", model=MODEL, made_at=ORDERED)
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, RECEIPT, at=ORDERED, current="v1")
    return store


def _proof_sent(workspace: Workspace) -> OrderStore:
    store = _proof_ready(workspace)
    transitions.proof_sent(store, RECEIPT, at=ORDERED, settings=_settings(workspace))
    return store


def _ready(workspace: Workspace) -> None:
    _proof_ready(workspace)


def _waiting(workspace: Workspace) -> None:
    _proof_sent(workspace)


def _question(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    settings = _settings(workspace)
    transitions.reply_classified(
        store, RECEIPT, classification="question", at=ORDERED, settings=settings
    )


def _revised(store: OrderStore, workspace: Workspace, n: int) -> CustomPart:
    """The buyer asks for a change; while it is made, revision ``n`` is ready to send."""
    settings = _settings(workspace)
    order = transitions.reply_classified(
        store, RECEIPT, classification="changes", at=ORDERED, settings=settings
    )
    if order.status != "changes_requested":
        return order
    transitions.run_requested(store, RECEIPT, job="edit", at=ORDERED)
    version = Version(id=f"v{n + 1}", model=MODEL, made_at=ORDERED)
    store.update_custom(
        RECEIPT, lambda o: o.model_copy(update={"versions": [*o.versions, version]})
    )
    return transitions.run_finished(store, RECEIPT, at=ORDERED, current=version.id)


def _revision_ready(workspace: Workspace) -> None:
    _revised(_proof_sent(workspace), workspace, 1)


def _extra_revision_asked(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    for n in range(1, 10):
        if _revised(store, workspace, n).status == "extra_revision_requested":
            return
        transitions.proof_sent(store, RECEIPT, at=ORDERED, settings=_settings(workspace))
    pytest.fail("the buyer never ran out of revisions")


def _printing(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    settings = _settings(workspace)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=ORDERED, settings=settings
    )
    drafted = Drafted(
        title="Printing", detail="Send the printing notice.", drafted="printing-notice"
    )
    store.append(RECEIPT, new_event(drafted, ORDERED))


def _shipped_order(workspace: Workspace, **fields: object) -> None:
    store = _proof_sent(workspace)
    settings = _settings(workspace)
    at = NOW - timedelta(days=4)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=at, settings=settings
    )
    transitions.print_file_ready(store, RECEIPT, at=at)
    transitions.printify_status(store, RECEIPT, status="on_hold", printify_order_id="p1", at=at)
    transitions.shipment(store, RECEIPT, parcel=Parcel(carrier="USPS", number="9400"), at=at)
    _follow_up(workspace, **fields)


def _follow_up(workspace: Workspace, **fields: object) -> None:
    FollowUps(workspace).save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=ORDERED,
            buyer_first_name="Lena",
            shipped_at=NOW - timedelta(days=4),
            parcels=[Parcel(carrier="USPS", number="9400")],
            **fields,
        )
    )


_SHIPPED_SENT = {"shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3))}
_CHECKED_IN = {
    **_SHIPPED_SENT,
    "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
}


def _shipped(workspace: Workspace) -> None:
    _shipped_order(workspace)


def _delivered(workspace: Workspace) -> None:
    _shipped_order(workspace, delivered_at=NOW - timedelta(days=2), messages=_SHIPPED_SENT)


def _review_due(workspace: Workspace) -> None:
    _shipped_order(workspace, delivered_at=NOW - timedelta(days=2), messages=_CHECKED_IN)


def _regular_shipped(workspace: Workspace) -> None:
    _follow_up(workspace)


@dataclass(frozen=True)
class Stage:
    seed: Callable[[Workspace], None]
    message: PanelKind | None
    """The message the order could send at this stage; ``None`` when it could send none."""


STAGES: dict[str, Stage] = {
    "custom before proof, photo refused": Stage(_photo_refused, "photo-request"),
    "proof ready": Stage(_ready, "proof"),
    "proof sent": Stage(_waiting, "reminder"),
    "question pending": Stage(_question, None),
    "revision ready": Stage(_revision_ready, "revised-proof"),
    "extra revision requested": Stage(_extra_revision_asked, "extra-revision-price"),
    "printing": Stage(_printing, "printing-notice"),
    "shipped": Stage(_shipped, "shipped"),
    "delivered": Stage(_delivered, "delivered"),
    "review due": Stage(_review_due, "review-request"),
    "regular order shipped": Stage(_regular_shipped, "shipped"),
}


def _draft(workspace: Workspace, kind: PanelKind) -> str:
    if (follow_up := as_follow_up_kind(kind)) is not None:
        f = FollowUps(workspace).require(RECEIPT)
        settings = workspace.capture_settings().follow_ups
        return follow_up_messages.draft(workspace, f, follow_up, settings)
    custom = as_buyer_message_kind(kind)
    assert custom is not None
    order = OrderStore(workspace).require_custom(RECEIPT)
    drafted = order_messages.draft(
        workspace, order, custom, _settings(workspace), buyer_first_name="Lena"
    )
    assert drafted is not None, f"the fixture fills the {kind} message"
    return drafted


# ---------------------------------------------------------------------------
# Senders: what the panel inserted (if anything) and the words that went


@dataclass(frozen=True)
class Sender:
    inserts: bool
    """The panel inserted the stage's message before the seller pressed Send."""
    words: Callable[[str], str] | None
    """The words sent, from the stage's draft; ``None`` for the seller's own words."""
    is_the_message: bool


SENDERS: dict[str, Sender] = {
    "panel kind kept": Sender(inserts=True, words=lambda d: d, is_the_message=True),
    "panel kind rewritten": Sender(inserts=True, words=None, is_the_message=False),
    "pasted draft": Sender(inserts=False, words=lambda d: d, is_the_message=True),
    "phone draft edited": Sender(
        inserts=False,
        words=lambda d: d.replace("Hi ", "Hey ", 1) + "\nThanks!",
        is_the_message=True,
    ),
    "own words": Sender(inserts=False, words=None, is_the_message=False),
}


def _expected(stage: Stage, sender: Sender) -> Placed | None:
    if sender.is_the_message:
        return stage.message
    return OWN_WORDS if stage.message is None else None


def _cases() -> list[object]:
    return [
        pytest.param(stage, sender, path, id=f"{stage_name} / {sender_name} / {path}")
        for stage_name, stage in STAGES.items()
        for sender_name, sender in SENDERS.items()
        if stage.message is not None or (not sender.inserts and sender.words is None)
        for path in ("report", "capture")
    ]


def _send(workspace: Workspace, stage: Stage, sender: Sender, path: str) -> None:
    words = OWN
    if sender.words is not None:
        assert stage.message is not None
        words = sender.words(_draft(workspace, stage.message))
    if path == "report":
        kind = stage.message if sender.inserts else None
        report = SentReport(receipt=RECEIPT, message_id="e1", kind=kind, text=words, at=NOW)
        assert reports.record_sent(workspace, report, now=NOW) is not None
    else:
        said = CapturedMessage(id="e1", sender="seller", text=words, at=NOW)
        assert reports.record_captured(workspace, RECEIPT, [said], at=NOW) is not None


def _placed(conversation: Conversation) -> Placed | None:
    """The kind the conversation records for the message: its send's, the seller's own words
    for a send with no kind, and ``None`` while no send names it (undecided)."""
    message = conversation.message("e1")
    assert message is not None, "the message is recorded whatever its kind"
    send = conversation.send_of(message)
    if send is None:
        return None
    return send.kind if send.kind is not None else OWN_WORDS


@pytest.mark.parametrize(("stage", "sender", "path"), _cases())
def test_a_seller_message_gets_the_same_kind_on_both_paths(
    workspace: Workspace, stage: Stage, sender: Sender, path: str
) -> None:
    stage.seed(workspace)

    _send(workspace, stage, sender, path)

    conversation = ConversationStore(workspace).load(RECEIPT)
    assert _placed(conversation) == _expected(stage, sender)
    assert len(conversation.sends()) <= 1


# ---------------------------------------------------------------------------
# What each kind does to the order, on either path


def _report(workspace: Workspace, words: str, *, kind: PanelKind | None = None) -> None:
    report = SentReport(receipt=RECEIPT, message_id="e1", kind=kind, text=words, at=NOW)
    reports.record_sent(workspace, report, now=NOW)


def _capture(workspace: Workspace, *said: tuple[str, Literal["buyer", "seller"], str]) -> None:
    captured = [CapturedMessage(id=i, sender=who, text=t, at=NOW) for i, who, t in said]
    reports.record_captured(workspace, RECEIPT, captured, at=NOW)


@pytest.mark.parametrize("path", ["report", "capture"])
def test_a_proof_sent_from_the_phone_moves_the_order_and_keeps_the_proof(
    workspace: Workspace, path: str
) -> None:
    store = _proof_ready(workspace)
    words = _draft(workspace, "proof")

    if path == "report":
        _report(workspace, words)
    else:
        _capture(workspace, ("e1", "seller", words))

    order = store.require_custom(RECEIPT)
    assert order.status == "proof_sent"
    assert [p.version for p in order.proofs_sent] == ["v1"]
    assert order.deadlines is not None
    assert (workspace.order_dir(RECEIPT) / "proofs" / "1" / "proof.json").is_file()
    [send] = ConversationStore(workspace).load(RECEIPT).sends()
    assert (send.kind, send.proof, send.how) == ("proof", 1, "recognised")


@pytest.mark.parametrize("path", ["report", "capture"])
def test_a_reminder_sent_from_the_phone_moves_the_order_to_reminder_sent(
    workspace: Workspace, path: str
) -> None:
    store = _proof_sent(workspace)
    words = _draft(workspace, "reminder")

    if path == "report":
        _report(workspace, words)
    else:
        _capture(workspace, ("e1", "seller", words))

    assert store.require_custom(RECEIPT).status == "reminder_sent"


def test_a_captured_proof_reads_only_the_buyer_replies_after_it(workspace: Workspace) -> None:
    store = _proof_ready(workspace)

    _capture(
        workspace,
        ("m1", "buyer", "Any news?"),
        ("e1", "seller", _draft(workspace, "proof")),
        ("m2", "buyer", "Love it!"),
    )

    assert [t.message_id for t in store.require(RECEIPT).turns("custom")] == ["m2"]


@pytest.mark.parametrize("path", ["report", "capture"])
def test_the_sellers_own_words_answer_a_pending_question(workspace: Workspace, path: str) -> None:
    _question(workspace)

    if path == "report":
        _report(workspace, OWN)
    else:
        _capture(workspace, ("e1", "seller", OWN))

    assert OrderStore(workspace).require_custom(RECEIPT).status == "proof_sent"


@pytest.mark.parametrize("path", ["report", "capture"])
def test_a_follow_up_is_marked_sent_at_the_time_etsy_shows(workspace: Workspace, path: str) -> None:
    _regular_shipped(workspace)
    words = _draft(workspace, "shipped")

    if path == "report":
        _report(workspace, words)
    else:
        _capture(workspace, ("e1", "seller", words))

    shipped = FollowUps(workspace).require(RECEIPT).message("shipped")
    assert (shipped.sent_at, shipped.message_id) == (NOW, "e1")


def test_an_undecided_message_moves_nothing_and_waits_for_a_kind(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    before = store.require_custom(RECEIPT)

    _report(workspace, OWN, kind="reminder")

    assert store.require_custom(RECEIPT) == before
    conversation = ConversationStore(workspace).load(RECEIPT)
    assert [m.message_id for m in sent.undecided(conversation)] == ["e1"]


def test_a_message_read_undecided_is_applied_when_the_extension_reports_it(
    workspace: Workspace,
) -> None:
    """The capture can come first: the report's panel kind then places it."""
    store = _proof_sent(workspace)
    words = _draft(workspace, "reminder")
    _capture(workspace, ("e1", "seller", words + "\n\nAlso, I love the colours you chose!"))

    _report(workspace, words + "\n\nAlso, I love the colours you chose!", kind="reminder")

    assert store.require_custom(RECEIPT).status == "reminder_sent"
    assert len(ConversationStore(workspace).load(RECEIPT).sends()) == 1


def test_a_message_already_applied_is_never_applied_again(workspace: Workspace) -> None:
    store = _proof_ready(workspace)
    words = _draft(workspace, "proof")
    _capture(workspace, ("e1", "seller", words))
    order = store.require_custom(RECEIPT)

    _report(workspace, words, kind="proof")

    assert store.require_custom(RECEIPT) == order
    assert len(ConversationStore(workspace).load(RECEIPT).sends()) == 1


def test_a_send_marked_by_hand_is_not_applied_when_it_is_read(workspace: Workspace) -> None:
    _regular_shipped(workspace)
    words = _draft(workspace, "shipped")
    actions.mark_sent_by_hand(workspace, RECEIPT, "shipped", text=words, at=NOW)
    marked = FollowUps(workspace).require(RECEIPT).message("shipped")

    _capture(workspace, ("e1", "seller", words))

    assert FollowUps(workspace).require(RECEIPT).message("shipped") == marked
    assert len(ConversationStore(workspace).load(RECEIPT).sends()) == 1


@pytest.mark.parametrize("path", ["report", "capture"])
def test_a_message_that_reads_like_a_proof_is_no_proof_while_the_order_has_no_version(
    workspace: Workspace, path: str
) -> None:
    """The panel offers no proof without a version to attach, so neither may the classifier,
    even when a stale panel reports it inserted one."""
    store = _proof_ready(workspace)
    words = _draft(workspace, "proof")
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"current_version": None}))
    before = store.require_custom(RECEIPT)

    if path == "report":
        _report(workspace, words, kind="proof")
    else:
        _capture(workspace, ("e1", "seller", words))

    assert _placed(ConversationStore(workspace).load(RECEIPT)) != "proof"
    assert store.require_custom(RECEIPT) == before
