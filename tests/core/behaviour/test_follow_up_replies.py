"""Buyer replies to the delivered check-in: which messages of a capture the follow-up points
at, how the reader's answer or failure lands, and the seller's actions over
it."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.actions import FollowUpRefusedError
from etsy_listings.core.application.orders.buyer_replies import Captured, CapturedMessage
from etsy_listings.core.application.receipts import reports
from etsy_listings.core.application.receipts.readings import (
    AlreadyReadError,
    read_as_seller,
    record_reading,
    send_readings,
)
from etsy_listings.core.application.receipts.vocabularies import NoReplyError
from etsy_listings.core.clients.t3 import ThreadRun, ThreadStart
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.follow_ups import FollowUp, Reply, SentOrSkipped, replies
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import AgentThread, order_thread, save_thread
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING
from tests.support.follow_ups import FollowUps

RECEIPT = 4270000001
CHECKED_IN = datetime(2026, 12, 3, 10, 0, 30, tzinfo=UTC)
NOW = CHECKED_IN + timedelta(hours=3)


@dataclass
class ScriptedThreads:
    """T3 Code as the job meets it: each start or send answers the next outcome."""

    outcomes: list[str] = field(default_factory=lambda: ["started"] * 10)
    started: list[ThreadStart] = field(default_factory=list)
    sent: list[tuple[str, str]] = field(default_factory=list)

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        self.started.append(start)
        outcome = self.outcomes.pop(0)
        if outcome != "started":
            return ThreadRun("not_running", error="T3 Code isn't running")
        return ThreadRun("started", "thread-1", "http://t3/thread-1")

    def send(self, thread_id: str, message: str) -> ThreadRun:
        self.sent.append((thread_id, message))
        self.outcomes.pop(0)
        return ThreadRun("started", thread_id)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> FollowUps:
    store = FollowUps(workspace)
    store.save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=CHECKED_IN - timedelta(days=8),
            buyer_first_name="Sam",
            shipped_at=CHECKED_IN - timedelta(days=5),
            delivered_at=CHECKED_IN - timedelta(days=1),
            messages={"delivered": SentOrSkipped(sent_at=CHECKED_IN)},
        )
    )
    return store


def _message(
    message_id: str, text: str, at: datetime | None, sender: str = "buyer"
) -> CapturedMessage:
    return CapturedMessage.model_validate(
        {"id": message_id, "sender": sender, "text": text, "at": at}
    )


def _capture(
    workspace: Workspace, messages: list[CapturedMessage], *, at: datetime, receipt: int = RECEIPT
) -> Captured | None:
    return reports.record_captured(workspace, receipt, messages, at=at)


def _reply_turns(store: FollowUps) -> list[str]:
    return [t.message_id for t in store.require(RECEIPT).turns("follow_up")]


def _replies(workspace: Workspace) -> list[Reply]:
    f = FollowUps(workspace).require(RECEIPT)
    return replies(f, ConversationStore(workspace).load(RECEIPT))


def test_buyer_messages_after_the_check_in_are_recorded_once(
    workspace: Workspace, store: FollowUps
) -> None:
    """Etsy shows minutes, so a reply in the check-in's own minute counts."""
    later = CHECKED_IN + timedelta(hours=2)
    messages = [
        _message("old", "When will it ship?", CHECKED_IN - timedelta(days=4)),
        _message("ours", "How do you like it?", CHECKED_IN, sender="seller"),
        _message("same-minute", "Got it!", CHECKED_IN.replace(second=0)),
        _message("later", "Love it", later),
        _message("blank", "  ", CHECKED_IN + timedelta(hours=1)),
    ]

    _capture(workspace, messages, at=NOW)
    first = _reply_turns(store)
    _capture(workspace, messages, at=NOW)

    assert first == _reply_turns(store) == ["same-minute", "later"]
    assert [(r.text, r.at) for r in _replies(workspace)] == [
        ("Got it!", CHECKED_IN.replace(second=0)),
        ("Love it", later),
    ]


def test_a_capture_with_a_reply_keeps_the_turn_for_a_seller_message_it_could_not_place(
    workspace: Workspace, store: FollowUps
) -> None:
    later = CHECKED_IN + timedelta(hours=1)
    unplaced = _message("s1", "Glad the parcel found you, Sam!", later, sender="seller")
    reply = _message("m1", "Love it", later + timedelta(minutes=5))

    reports.record_captured(workspace, RECEIPT, [unplaced, reply], at=NOW)

    turns = [(t.message_id, t.vocabulary) for t in store.require(RECEIPT).replies]
    assert turns == [("s1", "sent"), ("m1", "follow_up")]
    assert [r.message_id for r in _replies(workspace)] == ["m1"]


def test_before_the_check_in_nothing_is_recorded(workspace: Workspace, store: FollowUps) -> None:
    store.update(RECEIPT, lambda f: f.model_copy(update={"messages": {}}))

    _capture(workspace, [_message("m1", "Hi", NOW)], at=NOW)

    assert _reply_turns(store) == []


def test_a_receipt_not_followed_up_is_none(workspace: Workspace) -> None:
    assert _capture(workspace, [_message("m1", "Hi", NOW)], at=NOW, receipt=1) is None


def test_a_later_reply_goes_into_the_same_thread(workspace: Workspace, store: FollowUps) -> None:
    _capture(workspace, [_message("m1", "Hmm", NOW)], at=NOW)
    threads = ScriptedThreads()
    send_readings(workspace, threads, now=NOW)
    record_reading(workspace, RECEIPT, message="m1", value="unclear", note="too short", at=NOW)
    later = NOW + timedelta(hours=1)
    _capture(workspace, [_message("m2", "Actually I love it", later)], at=later)

    send_readings(workspace, threads, now=later)

    assert len(threads.started) == 1
    [(thread_id, brief)] = threads.sent
    assert thread_id == "thread-1"
    assert f"design reading {RECEIPT} m2 " in brief
    assert order_thread(workspace, RECEIPT) is not None


def test_a_shipped_custom_orders_reply_goes_into_its_design_thread(
    workspace: Workspace, store: FollowUps
) -> None:
    order = CustomPart(
        receipt=RECEIPT,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Black", size="L"),
    )
    transitions.intake(OrderStore(workspace), order, at=NOW)
    orders = OrderStore(workspace)
    whole = orders.require(RECEIPT)
    shipped = order.model_copy(update={"status": "shipped"})
    orders.save(whole.model_copy(update={"custom": shipped}))
    design = AgentThread(thread_id="design-7", started_at=NOW)
    save_thread(workspace, f"{RECEIPT}-1", design)
    _capture(workspace, [_message("m1", "Perfect", NOW)], at=NOW)
    threads = ScriptedThreads()

    send_readings(workspace, threads, now=NOW)

    assert threads.started == []
    assert [thread for thread, _ in threads.sent] == ["design-7"]


def test_the_sellers_reading_wins_over_the_agents(workspace: Workspace, store: FollowUps) -> None:
    _capture(workspace, [_message("m1", "Hmm, ok", NOW)], at=NOW)
    threads = ScriptedThreads()
    send_readings(workspace, threads, now=NOW)

    read_as_seller(workspace, RECEIPT, "follow_up", "happy", message=None, at=NOW)

    with pytest.raises(AlreadyReadError):
        record_reading(workspace, RECEIPT, message="m1", value="unclear", note="", at=NOW)
    assert send_readings(workspace, threads, now=NOW + timedelta(minutes=20)) == 0
    reply = _replies(workspace)[-1]
    assert (reply.reading, reply.read_by) == ("happy", "seller")


def test_reading_without_a_reply_is_refused(workspace: Workspace, store: FollowUps) -> None:
    with pytest.raises(NoReplyError):
        read_as_seller(workspace, RECEIPT, "follow_up", "happy", message=None, at=NOW)


def test_a_message_is_marked_sent_once(workspace: Workspace, store: FollowUps) -> None:
    first = SentOrSkipped(sent_at=NOW, message_id="e1")
    actions.mark_sent(workspace, RECEIPT, "shipped", first)
    later = SentOrSkipped(sent_at=NOW + timedelta(hours=1), message_id="e2")
    actions.mark_sent(workspace, RECEIPT, "shipped", later)

    assert store.require(RECEIPT).message("shipped") == first


def test_a_skip_can_be_undone_but_a_sent_message_cant_be_skipped(
    workspace: Workspace, store: FollowUps
) -> None:
    actions.skip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request").skipped == "seller"

    actions.unskip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request") == SentOrSkipped()

    with pytest.raises(FollowUpRefusedError, match="already sent"):
        actions.skip(workspace, RECEIPT, "delivered")


def test_undoing_leaves_a_message_skipped_as_too_late(
    workspace: Workspace, store: FollowUps
) -> None:
    store.update(RECEIPT, lambda f: f.with_message("shipped", SentOrSkipped(skipped="late")))

    actions.unskip(workspace, RECEIPT, "shipped")

    assert store.require(RECEIPT).message("shipped").skipped == "late"
