"""A buyer reply from capture to the order moving on (design.md, *Reply*, *Revise*), through
``buyer_replies`` alone: its design runs are a recording fake, so no T3 Code and no queue
threads are involved."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.buyer_replies import (
    AgentReading,
    CapturedMessage,
    MessageMissingError,
    NotABuyerMessageError,
    Reading,
    SellerReading,
)
from etsy_listings.core.conversations import Conversation, ConversationStore, CustomRead
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Status,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.runs import new_run
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing

RECEIPT = 4269902218
SENT = datetime(2026, 12, 2, 18, 30, tzinfo=UTC)
NOW = SENT + timedelta(hours=2)
MODEL = "nano-banana-2.1"


@dataclass
class RecordedRuns:
    """The runs a reply asked for, in order."""

    asked: list[tuple[str, str]] = field(default_factory=list)

    def edit(self, receipt: int, *, notes: str, at: datetime) -> None:
        self.asked.append(("edit", notes))


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    """An order with its first proof sent, waiting on the buyer."""
    store = OrderStore(workspace)
    ordered = SENT - timedelta(days=1)
    order = CustomPart(
        receipt=RECEIPT,
        listing=LISTING,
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
    versions = [Version(id="v1", model=MODEL, made_at=ordered)]
    store.update(RECEIPT, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, RECEIPT, at=ordered, current="v1")
    settings = workspace.capture_settings().custom_designs
    transitions.proof_sent(store, RECEIPT, at=SENT, settings=settings)
    return store


def _buyer(message_id: str, text: str, **fields: object) -> CapturedMessage:
    return CapturedMessage.model_validate(
        {"id": message_id, "sender": "buyer", "text": text} | fields
    )


def _status(store: OrderStore) -> Status:
    return store.require(RECEIPT).status


def _conversation(workspace: Workspace) -> Conversation:
    return ConversationStore(workspace).load(RECEIPT)


def _reading(workspace: Workspace, etsy_id: str) -> Reading | None:
    return buyer_replies.reading_of(_conversation(workspace), etsy_id)


def _last_read(workspace: Workspace) -> CustomRead:
    return _conversation(workspace).custom_readings()[-1]


def test_new_buyer_messages_are_recorded_once_and_wait_to_be_read(
    workspace: Workspace, store: OrderStore
) -> None:
    first = [_buyer("m1", "Could his collar be red?"), _buyer("m2", "And bigger ears")]

    repeated = _buyer("m1", "Could his collar be red?")
    captured = buyer_replies.capture(workspace, RECEIPT, [*first, repeated], read=True, at=NOW)
    again = buyer_replies.capture(workspace, RECEIPT, first, read=True, at=NOW)

    assert (captured.recorded, captured.classify_run) == (["m1", "m2"], None)
    assert (again.recorded, again.duplicates) == ([], ["m1", "m2"])
    turns = store.require_order(RECEIPT).turns("custom")
    assert [t.message_id for t in turns] == ["m1", "m2"]
    assert buyer_replies.unread(workspace, RECEIPT)
    said = _conversation(workspace).messages()
    assert [(m.message_id, m.sender, m.recorded_at) for m in said] == [
        ("m1", "buyer", NOW),
        ("m2", "buyer", NOW),
    ]
    assert [e.kind for e in store.events(RECEIPT)].count("app") == 0


def test_a_message_on_an_order_not_waiting_on_the_buyer_is_only_recorded(
    workspace: Workspace, store: OrderStore
) -> None:
    runs = RecordedRuns()
    buyer_replies.apply_reading(
        workspace, RECEIPT, AgentReading(["m0"], "approval", "", None), runs, at=NOW
    )

    captured = buyer_replies.capture(
        workspace, RECEIPT, [_buyer("m1", "Thanks!")], read=True, at=NOW
    )

    assert (captured.recorded, runs.asked) == (["m1"], [])
    assert store.require_order(RECEIPT).replies == []


def test_a_capture_asks_for_the_attachments_not_yet_saved(
    workspace: Workspace, store: OrderStore
) -> None:
    photo = _buyer("m1", "", attachments=["https://i.etsystatic.com/1.jpg"])

    captured = buyer_replies.capture(workspace, RECEIPT, [photo], read=True, at=NOW)

    assert [(a.message_id, a.url) for a in captured.attachments] == [
        ("m1", "https://i.etsystatic.com/1.jpg")
    ]


def test_a_change_request_within_the_free_revisions_starts_the_edit(
    workspace: Workspace, store: OrderStore
) -> None:
    runs = RecordedRuns()
    buyer_replies.capture(workspace, RECEIPT, [_buyer("m1", "Red collar?")], read=True, at=NOW)
    reading = AgentReading(["m1"], "changes", "Make the collar red.", None)

    buyer_replies.apply_reading(workspace, RECEIPT, reading, runs, at=NOW)

    assert _status(store) == "changes_requested"
    assert runs.asked[-1] == ("edit", "Make the collar red.")
    read = _last_read(workspace)
    assert (read.by, read.messages, read.action, read.change_notes) == (
        "ai",
        ["m1"],
        "Revision 1 of 2 free: the design agent edits it",
        "Make the collar red.",
    )
    assert _reading(workspace, "m1") == Reading("changes", read.action, by_seller=False)
    assert buyer_replies.change_notes(_conversation(workspace)) == "Make the collar red."
    assert not [e for e in store.events(RECEIPT) if "classified" in e.payload]


def test_a_reply_stays_unread_while_a_classify_run_left_from_before_is_in_hand(
    workspace: Workspace, store: OrderStore
) -> None:
    assert not buyer_replies.unread(workspace, RECEIPT)

    new_run(workspace, RECEIPT, job="classify", notes="Hi", at=NOW, messages=["m1"])

    assert buyer_replies.unread(workspace, RECEIPT)


def test_not_right_reruns_the_reply_as_the_seller_reads_it(
    workspace: Workspace, store: OrderStore
) -> None:
    runs = RecordedRuns()
    buyer_replies.capture(
        workspace, RECEIPT, [_buyer("m1", "Is the collar red?")], read=True, at=NOW
    )
    buyer_replies.apply_reading(
        workspace, RECEIPT, AgentReading(["m1"], "note", "Is the collar red?", None), runs, at=NOW
    )

    buyer_replies.apply_reading(workspace, RECEIPT, SellerReading("m1", "changes"), runs, at=NOW)

    assert _status(store) == "changes_requested"
    assert runs.asked[-1] == ("edit", "Is the collar red?")
    rerun = _last_read(workspace)
    assert (rerun.by, rerun.previous, rerun.note, rerun.change_notes) == (
        "seller",
        "note",
        "Re-run as Changes requested.",
        "Is the collar red?",
    )
    assert _reading(workspace, "m1") == Reading("changes", None, by_seller=True)


def test_a_reading_after_the_order_moved_on_is_recorded_and_changes_nothing(
    workspace: Workspace, store: OrderStore
) -> None:
    runs = RecordedRuns()
    buyer_replies.capture(workspace, RECEIPT, [_buyer("m1", "Love it")], read=True, at=NOW)
    buyer_replies.apply_reading(
        workspace, RECEIPT, AgentReading(["m1"], "approval", "", None), runs, at=NOW
    )

    buyer_replies.apply_reading(workspace, RECEIPT, SellerReading("m1", "question"), runs, at=NOW)

    assert _status(store) == "approved"
    assert _last_read(workspace).note == (
        "Marked as Question. Nothing changed: the order is approved."
    )


def test_not_right_names_a_buyer_message_on_the_order(
    workspace: Workspace, store: OrderStore
) -> None:
    seller = CapturedMessage(id="s1", sender="seller", text="An answer.")
    buyer_replies.capture(workspace, RECEIPT, [seller], read=True, at=NOW)

    with pytest.raises(MessageMissingError):
        buyer_replies.apply_reading(
            workspace, RECEIPT, SellerReading("nope", "approval"), RecordedRuns(), at=NOW
        )
    with pytest.raises(NotABuyerMessageError):
        buyer_replies.apply_reading(
            workspace, RECEIPT, SellerReading("s1", "approval"), RecordedRuns(), at=NOW
        )


def test_the_latest_reply_says_whether_the_seller_answered_it(
    workspace: Workspace, store: OrderStore
) -> None:
    buyer_replies.capture(workspace, RECEIPT, [_buyer("m1", "A question?")], read=True, at=NOW)
    seller = CapturedMessage(id="s1", sender="seller", text="An answer.")

    latest = buyer_replies.latest_reply(_conversation(workspace))
    assert latest is not None
    assert (latest.message.text, latest.reading, latest.answered) == (
        "A question?",
        None,
        False,
    )
    buyer_replies.capture(workspace, RECEIPT, [seller], read=True, at=NOW)
    answered = buyer_replies.latest_reply(_conversation(workspace))
    assert answered is not None
    assert answered.answered
