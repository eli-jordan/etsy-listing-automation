"""One Etsy receipt through ``core/application/receipts``: its phase decides which record lists
it, which panel the extension shows and which record acts on a reply, unless a hand-off names
the other record's kind, and every message reported goes into the receipt's conversation once.
Every case runs on a temp workspace's real stores."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.orders.messages import draft as order_draft
from etsy_listings.core.application.receipts import panel, reports
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts.receipt import Phase
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.application.receipts.shown import (
    ReceiptShown,
    listed,
    receipt_shown,
    waiting_on_seller,
)
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.follow_ups import FollowUpKind, FollowUpsSettings
from etsy_listings.core.conversations import Conversation, ConversationStore, Message
from etsy_listings.core.follow_ups import (
    FollowUp,
    ReplyTurn,
    SentOrSkipped,
    progress,
)
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    Parcel,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.presentation import STAGES
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
MODEL = "nano-banana-2.1"
BUYER_KIND = "photo-request"
FOLLOW_UP_KIND = "delivered"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    return Workspace.discover(root_override=workspace_root)


def _proof_sent(workspace: Workspace) -> OrderStore:
    """A custom order with its proof sent, waiting on the buyer's reply."""
    store = OrderStore(workspace)
    ordered = NOW - timedelta(days=6)
    order = CustomPart(
        receipt=RECEIPT,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(
        store,
        order,
        at=ordered,
        fields=ReceiptFields(receipt=RECEIPT, ordered_at=ordered, buyer_first_name="Lena"),
    )
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ordered)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ordered)
    store.update_custom(
        RECEIPT,
        lambda o: o.model_copy(
            update={"versions": [Version(id="v1", model=MODEL, made_at=ordered)]}
        ),
    )
    transitions.run_finished(store, RECEIPT, at=ordered, current="v1")
    settings = workspace.capture_settings().custom_designs
    transitions.proof_sent(store, RECEIPT, at=ordered, settings=settings)
    return store


def _shipped(workspace: Workspace) -> OrderStore:
    store = _proof_sent(workspace)
    settings = workspace.capture_settings().custom_designs
    at = NOW - timedelta(days=4)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=at, settings=settings
    )
    transitions.print_file_ready(store, RECEIPT, at=at)
    transitions.printify_status(store, RECEIPT, status="on_hold", printify_order_id="p1", at=at)
    transitions.shipment(store, RECEIPT, parcel=Parcel(carrier="USPS", number="9400"), at=at)
    return store


def _closed(workspace: Workspace) -> OrderStore:
    store = _shipped(workspace)
    transitions.closed(store, RECEIPT, at=NOW - timedelta(days=1))
    return store


def _follow_up(workspace: Workspace, **fields: object) -> FollowUp:
    """Shipped two hours ago, so its shipped note is due."""
    found = FollowUp(
        receipt=RECEIPT,
        ordered_at=NOW - timedelta(days=6),
        buyer_first_name="Lena",
        shipped_at=NOW - timedelta(hours=2),
        **fields,
    )
    FollowUps(workspace).save(found)
    return found


def _checked_in(workspace: Workspace) -> FollowUp:
    return _follow_up(
        workspace,
        delivered_at=NOW - timedelta(days=2),
        messages={
            "shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3)),
            "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
        },
    )


Seed = Callable[[Workspace], None]


def _conversation(workspace: Workspace) -> Conversation:
    return ConversationStore(workspace).load(RECEIPT)


def _none(_: Workspace) -> None:
    return None


def _custom_only(workspace: Workspace) -> None:
    _proof_sent(workspace)


def _custom_with_follow_up(workspace: Workspace) -> None:
    _proof_sent(workspace)
    _follow_up(workspace)


def _shipped_with_follow_up(workspace: Workspace) -> None:
    _shipped(workspace)
    _follow_up(workspace)


def _closed_with_follow_up(workspace: Workspace) -> None:
    _closed(workspace)
    _follow_up(workspace)


def _regular(workspace: Workspace) -> None:
    _follow_up(workspace)


RECEIPTS: dict[str, tuple[Seed, Phase | None, bool]] = {
    "custom order before shipping": (_custom_only, "custom", True),
    "custom order before shipping, followed up": (_custom_with_follow_up, "custom", True),
    "shipped custom order, followed up": (_shipped_with_follow_up, "follow_ups", True),
    "closed custom order, followed up": (_closed_with_follow_up, "follow_ups", True),
    "regular order": (_regular, "follow_ups", False),
    "no record": (_none, None, False),
}


@pytest.mark.parametrize(("seed", "phase", "custom"), RECEIPTS.values(), ids=RECEIPTS.keys())
def test_the_phase_is_the_custom_parts_until_it_ships(
    workspace: Workspace, seed: Seed, phase: Phase | None, *, custom: bool
) -> None:
    seed(workspace)

    found = receipts.load(workspace, RECEIPT)

    assert (found.phase if found else None, found.custom if found else False) == (phase, custom)
    assert receipts.is_custom(workspace, RECEIPT) == custom
    rows = listed(workspace, now=NOW)
    assert [s.phase for s in rows] == ([phase] if phase else [])


PANELS: dict[str, tuple[Seed, str | None, Phase | None, str | None]] = {
    # The phase decides with no hand-off.
    "custom, no hand-off": (_custom_with_follow_up, None, "custom", "reminder"),
    "shipped, no hand-off": (_shipped_with_follow_up, None, "follow_ups", "shipped"),
    "closed, no hand-off": (_closed_with_follow_up, None, "follow_ups", "shipped"),
    "regular, no hand-off": (_regular, None, "follow_ups", "shipped"),
    # A custom order's kind shows the custom order whenever there is one.
    "custom, buyer kind": (_custom_only, BUYER_KIND, "custom", BUYER_KIND),
    "custom followed up, buyer kind": (_custom_with_follow_up, BUYER_KIND, "custom", BUYER_KIND),
    "shipped, buyer kind": (_shipped_with_follow_up, BUYER_KIND, "custom", BUYER_KIND),
    "regular, buyer kind": (_regular, BUYER_KIND, "follow_ups", "shipped"),
    # A follow-up's kind shows the follow-up, which every order has (ADR-0070).
    "custom, follow-up kind": (_custom_only, FOLLOW_UP_KIND, "follow_ups", FOLLOW_UP_KIND),
    "custom followed up, follow-up kind": (
        _custom_with_follow_up,
        FOLLOW_UP_KIND,
        "follow_ups",
        FOLLOW_UP_KIND,
    ),
    "shipped, follow-up kind": (
        _shipped_with_follow_up,
        FOLLOW_UP_KIND,
        "follow_ups",
        FOLLOW_UP_KIND,
    ),
    "regular, follow-up kind": (_regular, FOLLOW_UP_KIND, "follow_ups", FOLLOW_UP_KIND),
    "no record": (_none, FOLLOW_UP_KIND, None, None),
}


@pytest.mark.parametrize(
    ("seed", "requested", "source", "message"), PANELS.values(), ids=PANELS.keys()
)
def test_the_panel_follows_the_phase_unless_the_hand_off_is_the_other_records(
    workspace: Workspace,
    seed: Seed,
    requested: PanelKind | None,
    source: Phase | None,
    message: str | None,
) -> None:
    seed(workspace)

    shown = panel.panel(workspace, RECEIPT, requested, now=NOW)

    assert (shown.source if shown else None) == source
    assert (shown.message.kind if shown and shown.message else None) == message


def test_a_handed_off_follow_up_shows_until_it_is_sent_then_the_one_due(
    workspace: Workspace,
) -> None:
    _follow_up(workspace, messages={"delivered": SentOrSkipped(sent_at=NOW)})

    shown = panel.panel(workspace, RECEIPT, FOLLOW_UP_KIND, now=NOW)

    assert shown is not None
    assert shown.message is not None
    assert (shown.message.kind, shown.state, shown.label) == (
        "shipped",
        "message_ready",
        "Shipped ready",
    )


def test_a_reply_the_follow_up_couldnt_read_waits_on_the_seller(workspace: Workspace) -> None:
    _shipped(workspace)
    found = _checked_in(workspace)
    at = NOW - timedelta(hours=1)
    said = Message(message_id="m1", sender="buyer", text="Hmm", at=at, recorded_at=at)
    ConversationStore(workspace).append(RECEIPT, said)
    turn = ReplyTurn(message_id="m1", read_attempts=3)
    FollowUps(workspace).save(found.model_copy(update={"replies": [turn]}))

    shown = panel.panel(workspace, RECEIPT, None, now=NOW)

    assert shown is not None
    assert (shown.source, shown.state, shown.status, shown.message) == (
        "follow_ups",
        "reply_captured",
        "shipped",
        None,
    )
    assert shown.reply is not None
    assert (shown.reply.text, shown.reply.classification, shown.reply.action) == (
        "Hmm",
        None,
        panel.READ_IT,
    )


def test_a_list_reads_each_receipt_by_its_phases_record(workspace: Workspace) -> None:
    _shipped_with_follow_up(workspace)

    [shown] = listed(workspace, now=NOW)

    assert shown.followed is not None
    assert (shown.label, shown.group, shown.tone) == ("Send shipped note", "needs_you", "accent")
    assert shown.followed.message is not None


FOLLOW_UP_STAGES = ["Ordered", "Shipped", "Delivered", "Check-in", "Review"]


def _shown(workspace: Workspace) -> ReceiptShown:
    shown = receipt_shown(workspace, RECEIPT, now=NOW)
    assert shown is not None
    return shown


def test_a_regular_order_is_shown_by_its_follow_up(workspace: Workspace) -> None:
    _regular(workspace)

    shown = _shown(workspace)

    assert (shown.phase, shown.presentation, shown.card) == ("follow_ups", None, None)
    assert shown.followed is not None
    assert (shown.label, shown.next) == ("Send shipped note", shown.followed.progress.next)
    assert [s.name for s in shown.stages] == FOLLOW_UP_STAGES


def test_a_custom_order_before_shipping_is_shown_by_its_custom_part(workspace: Workspace) -> None:
    _custom_with_follow_up(workspace)

    shown = _shown(workspace)

    presentation = shown.presentation
    assert presentation is not None
    assert (shown.phase, shown.followed, shown.card) == ("custom", None, presentation.next)
    assert (shown.label, shown.group, shown.next, shown.action) == (
        presentation.label,
        presentation.group,
        presentation.next.title,
        presentation.next.primary,
    )
    assert [s.name for s in shown.stages] == list(STAGES)
    assert shown.follow_up.progress.due == "shipped", "its follow-up page still reads it"


def test_a_shipped_custom_order_is_shown_by_its_follow_up_after_its_own_stages(
    workspace: Workspace,
) -> None:
    _shipped_with_follow_up(workspace)

    shown = _shown(workspace)

    assert (shown.phase, shown.card) == ("follow_ups", None)
    assert shown.presentation is not None, "its order page keeps the custom part's tools"
    assert shown.followed is not None
    assert (shown.label, shown.group) == ("Send shipped note", "needs_you")
    assert [s.name for s in shown.stages] == [*STAGES, *FOLLOW_UP_STAGES[2:]]


def test_only_the_phases_record_puts_a_receipt_in_front_of_the_seller(
    workspace: Workspace,
) -> None:
    _custom_with_follow_up(workspace)

    waiting = waiting_on_seller(workspace, now=NOW)

    followed = progress(FollowUps(workspace).require(RECEIPT), [], FollowUpsSettings(), NOW)
    assert (followed.group, waiting) == ("needs_you", [])


def test_a_regular_orders_due_follow_up_waits_on_the_seller(workspace: Workspace) -> None:
    _regular(workspace)

    [waiting] = waiting_on_seller(workspace, now=NOW)

    assert waiting.followed is not None
    assert waiting.followed.progress.due == "shipped"


def test_a_custom_order_needing_the_seller_comes_first(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    transitions.reply_classified(
        store,
        RECEIPT,
        classification="question",
        at=NOW,
        settings=workspace.capture_settings().custom_designs,
    )
    FollowUps(workspace).save(
        FollowUp(receipt=1, ordered_at=NOW, shipped_at=NOW - timedelta(hours=1))
    )

    waiting = waiting_on_seller(workspace, now=NOW)

    assert [(s.phase, s.receipt.receipt) for s in waiting] == [
        ("custom", RECEIPT),
        ("follow_ups", 1),
    ]


# ---------------------------------------------------------------------------
# What the extension reports


def _sent(kind: str | None, message_id: str = "e1", text: str = "Hi Lena") -> SentReport:
    return SentReport(receipt=RECEIPT, message_id=message_id, kind=kind, text=text, at=NOW)


def _custom_draft(workspace: Workspace, kind: BuyerMessageKind) -> str:
    order = OrderStore(workspace).require_custom(RECEIPT)
    settings = workspace.capture_settings().custom_designs
    drafted = order_draft(workspace, order, kind, settings, buyer_first_name="Lena")
    assert drafted is not None
    return drafted


def test_a_sent_follow_up_marks_the_follow_up_and_leaves_the_custom_order(
    workspace: Workspace,
) -> None:
    orders = _shipped(workspace)
    _follow_up(workspace)
    logged = len(orders.events(RECEIPT))
    words = _drafted(workspace, "shipped")

    sent = reports.record_sent(workspace, _sent("shipped", text=words), now=NOW)

    assert sent is not None
    assert (sent.status, sent.duplicate) == (None, False)
    assert FollowUps(workspace).require(RECEIPT).message("shipped").message_id == "e1"
    assert len(orders.events(RECEIPT)) == logged
    said = _conversation(workspace)
    assert [(m.message_id, m.sender, m.text) for m in said.messages()] == [("e1", "seller", words)]
    assert [(s.kind, s.message_id, s.how) for s in said.sends()] == [("shipped", "e1", "extension")]


def test_a_sent_custom_message_goes_on_the_custom_order_whatever_the_phase(
    workspace: Workspace,
) -> None:
    orders = _shipped(workspace)
    before = _follow_up(workspace)
    words = _custom_draft(workspace, BUYER_KIND)

    sent = reports.record_sent(workspace, _sent(BUYER_KIND, text=words), now=NOW)

    assert sent is not None
    assert sent.status == "shipped"
    [send] = _conversation(workspace).sends()
    assert (send.message_id, send.kind) == ("e1", BUYER_KIND)
    assert not [e for e in orders.events(RECEIPT) if words in e.model_dump_json()]
    assert FollowUps(workspace).require(RECEIPT) == before


@pytest.mark.parametrize("kind", [None, BUYER_KIND])
def test_words_unlike_any_draft_on_a_regular_order_wait_for_a_reading_and_move_nothing(
    workspace: Workspace, kind: str | None
) -> None:
    before = _follow_up(workspace)

    sent = reports.record_sent(workspace, _sent(kind), now=NOW)

    assert sent is not None
    assert sent.status is None
    after = FollowUps(workspace).require(RECEIPT)
    assert after.model_copy(update={"replies": []}) == before
    assert [(t.message_id, t.vocabulary) for t in after.replies] == [("e1", "sent")]
    assert [m.text for m in _conversation(workspace).messages()] == ["Hi Lena"]


def _drafted(workspace: Workspace, kind: FollowUpKind) -> str:
    f = FollowUps(workspace).require(RECEIPT)
    return draft(workspace, f, kind, workspace.capture_settings().follow_ups)


def test_a_send_with_no_kind_that_reads_as_a_due_follow_up_marks_it_sent(
    workspace: Workspace,
) -> None:
    _follow_up(workspace)
    words = _drafted(workspace, "shipped").replace("Hi Lena", "Hey Lena")
    report = SentReport(receipt=RECEIPT, message_id="e1", kind=None, text=words, at=NOW)

    reports.record_sent(workspace, report, now=NOW)

    shipped = FollowUps(workspace).require(RECEIPT).message("shipped")
    assert (shipped.sent_at, shipped.message_id) == (NOW, "e1")
    assert [(s.kind, s.message_id, s.how) for s in _conversation(workspace).sends()] == [
        ("shipped", "e1", "recognised")
    ]


def test_a_follow_up_sent_from_the_phone_is_recognised_when_the_thread_is_read(
    workspace: Workspace,
) -> None:
    _shipped(workspace)
    _follow_up(
        workspace,
        delivered_at=NOW - timedelta(days=2),
        messages={"shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3))},
    )
    sent_at = NOW - timedelta(hours=1)
    said = CapturedMessage(
        id="e2", sender="seller", text=_drafted(workspace, "delivered"), at=sent_at
    )

    reports.record_captured(workspace, RECEIPT, [said], at=NOW)

    check_in = FollowUps(workspace).require(RECEIPT).message("delivered")
    assert (check_in.sent_at, check_in.message_id) == (sent_at, "e2")
    [send] = _conversation(workspace).sends()
    assert (send.kind, send.message_id, send.how) == ("delivered", "e2", "recognised")


def test_a_message_already_marked_sent_by_hand_is_not_sent_twice(
    workspace: Workspace,
) -> None:
    marked = SentOrSkipped(sent_at=NOW - timedelta(hours=1))
    _follow_up(workspace, messages={"shipped": marked})
    words = _drafted(workspace, "shipped")

    reports.record_captured(
        workspace,
        RECEIPT,
        [CapturedMessage(id="e3", sender="seller", text=words, at=NOW)],
        at=NOW,
    )

    assert FollowUps(workspace).require(RECEIPT).message("shipped") == marked
    assert _conversation(workspace).sends() == []


def test_nothing_is_reported_for_a_receipt_with_no_record(workspace: Workspace) -> None:
    assert reports.record_sent(workspace, _sent("shipped"), now=NOW) is None
    assert reports.record_captured(workspace, RECEIPT, [], at=NOW) is None


def _reply(message_id: str = "m9", text: str = "Love it!") -> CapturedMessage:
    return CapturedMessage(id=message_id, sender="buyer", text=text, at=NOW)


def test_before_shipping_the_custom_order_reads_the_reply_and_the_follow_up_ignores_it(
    workspace: Workspace,
) -> None:
    orders = _proof_sent(workspace)
    _checked_in(workspace)

    captured = reports.record_captured(workspace, RECEIPT, [_reply()], at=NOW, conversation_id=77)

    assert captured is not None
    assert (captured.recorded, captured.classify_run) == (["m9"], None)
    assert _conversation(workspace).known("m9")
    assert not [e for e in orders.events(RECEIPT) if "Love it!" in e.model_dump_json()]
    followed = FollowUps(workspace).require(RECEIPT)
    assert (followed.turns("follow_up"), followed.conversation_id) == ([], 77)
    assert followed.turns("custom") == [ReplyTurn(message_id="m9", vocabulary="custom")]


def test_after_shipping_the_follow_up_reads_the_reply_the_conversation_keeps_once(
    workspace: Workspace,
) -> None:
    orders = _shipped(workspace)
    _checked_in(workspace)

    captured = reports.record_captured(workspace, RECEIPT, [_reply(), _reply()], at=NOW)
    again = reports.record_captured(workspace, RECEIPT, [_reply()], at=NOW)

    assert captured is not None
    assert again is not None
    assert (captured.recorded, captured.classify_run) == (["m9"], None)
    assert (again.recorded, again.duplicates) == ([], ["m9"])
    assert [m.message_id for m in _conversation(workspace).messages()] == ["m9"]
    assert not [e for e in orders.events(RECEIPT) if "Love it!" in e.model_dump_json()]
    assert [r.message_id for r in FollowUps(workspace).require(RECEIPT).replies] == ["m9"]


def test_a_regular_orders_reply_is_recorded_by_its_follow_up(workspace: Workspace) -> None:
    _checked_in(workspace)

    captured = reports.record_captured(workspace, RECEIPT, [_reply()], at=NOW)

    assert captured is not None
    assert (captured.recorded, captured.duplicates, captured.classify_run) == (["m9"], [], None)


def test_a_sent_check_in_captured_later_is_one_message_neither_record_holds(
    workspace: Workspace,
) -> None:
    """The extension reports the send, then reads the same message when the seller next opens
    the conversation: one message, one send, and no words in the order log or the follow-up."""
    orders = _shipped(workspace)
    _follow_up(workspace, delivered_at=NOW - timedelta(days=2))
    words = _drafted(workspace, FOLLOW_UP_KIND)
    reports.record_sent(workspace, _sent(FOLLOW_UP_KIND, "e7", words), now=NOW)
    seen = CapturedMessage(id="e7", sender="seller", text=words, at=NOW)

    captured = reports.record_captured(workspace, RECEIPT, [seen], at=NOW)

    assert captured is not None
    assert (captured.recorded, captured.duplicates) == ([], ["e7"])
    said = _conversation(workspace)
    assert ([m.message_id for m in said.messages()], len(said.sends())) == (["e7"], 1)
    assert words.encode() not in workspace.order_file(RECEIPT).read_bytes()
    assert not [e for e in orders.events(RECEIPT) if words in e.model_dump_json()]
