"""Buyer replies to the delivered check-in: which messages of the receipt's conversation the
follow-up points at, how the reader's answer or failure lands, and the seller's actions over
it."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.actions import FollowUpRefusedError
from etsy_listings.core.application.follow_ups.reading_turns import (
    NO_READING,
    READ_WAIT,
    AlreadyReadError,
    NoSuchReplyError,
    record_reading,
    send_replies,
)
from etsy_listings.core.application.follow_ups.replies import capture_replies
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage, message_entry
from etsy_listings.core.clients.t3 import ThreadRun, ThreadStart
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.follow_ups import FollowUp, FollowUpStore, Reply, SentOrSkipped, replies
from etsy_listings.core.follow_ups.model import ReadingThread
from etsy_listings.core.follow_ups.progress import MAX_READ_ATTEMPTS
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import AgentThread, save_thread
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING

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
def store(workspace: Workspace) -> FollowUpStore:
    store = FollowUpStore(workspace)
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
) -> list[str] | None:
    """As a capture does: the conversation records the messages, then the follow-up points at
    its replies."""
    conversations = ConversationStore(workspace)
    conversations.append(receipt, *(message_entry(m, at) for m in messages))
    said = conversations.load(receipt)
    recorded = [found for m in messages if (found := said.message(m.id)) is not None]
    return capture_replies(workspace, receipt, recorded)


def _replies(workspace: Workspace) -> list[Reply]:
    f = FollowUpStore(workspace).require(RECEIPT)
    return replies(f, ConversationStore(workspace).load(RECEIPT))


def test_buyer_messages_after_the_check_in_are_recorded_once(
    workspace: Workspace, store: FollowUpStore
) -> None:
    """Etsy shows minutes, so a reply in the check-in's own minute counts."""
    messages = [
        _message("old", "When will it ship?", CHECKED_IN - timedelta(days=4)),
        _message("ours", "How do you like it?", CHECKED_IN, sender="seller"),
        _message("same-minute", "Got it!", CHECKED_IN.replace(second=0)),
        _message("later", "Love it", None),
        _message("blank", "  ", CHECKED_IN + timedelta(hours=1)),
    ]

    first = _capture(workspace, messages, at=NOW)
    again = _capture(workspace, messages, at=NOW)

    assert (first, again) == (["same-minute", "later"], [])
    assert [t.message_id for t in store.require(RECEIPT).replies] == ["same-minute", "later"]
    assert [(r.text, r.at) for r in _replies(workspace)] == [
        ("Got it!", CHECKED_IN.replace(second=0)),
        ("Love it", NOW),
    ]


def test_before_the_check_in_nothing_is_recorded(
    workspace: Workspace, store: FollowUpStore
) -> None:
    store.update(RECEIPT, lambda f: f.model_copy(update={"messages": {}}))

    assert _capture(workspace, [_message("m1", "Hi", NOW)], at=NOW) == []


def test_a_receipt_not_followed_up_is_none(workspace: Workspace) -> None:
    assert _capture(workspace, [_message("m1", "Hi", NOW)], at=NOW, receipt=1) is None


def test_an_unread_reply_goes_to_a_thread_of_its_own_with_the_check_in_and_the_command(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(
        workspace, [_message("m1", "Arrived!", NOW), _message("m2", "Fits great", NOW)], at=NOW
    )
    threads = ScriptedThreads()

    assert send_replies(workspace, threads, now=NOW) == 1
    assert send_replies(workspace, threads, now=NOW + timedelta(minutes=1)) == 0

    [start] = threads.started
    assert start.title == f"Order {RECEIPT} follow-ups"
    assert "> Hi Sam," in start.brief
    assert "> Arrived!\n> Fits great\n" in start.brief
    assert f"etsy-listings design reply-reading {RECEIPT} --message m2" in start.brief
    found = store.require(RECEIPT)
    assert found.thread == ReadingThread(thread_id="thread-1", link="http://t3/thread-1")
    assert found.replies[-1].sent_at == NOW


def test_the_agents_reading_lands_on_the_reply_it_named(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(workspace, [_message("m1", "Love it", NOW)], at=NOW)
    send_replies(workspace, ScriptedThreads(), now=NOW)

    record_reading(workspace, RECEIPT, message="m1", reading="happy", note=" loves   it ", at=NOW)

    reply = _replies(workspace)[-1]
    assert (reply.reading, reply.read_by, reply.note) == ("happy", "ai", "loves it")
    [read] = [e for e in ConversationStore(workspace).load(RECEIPT).entries if e.type == "reading"]
    assert (read.vocabulary, read.messages, read.at) == ("follow_up", ["m1"], NOW)
    with pytest.raises(AlreadyReadError):
        record_reading(workspace, RECEIPT, message="m1", reading="unhappy", note="", at=NOW)
    with pytest.raises(NoSuchReplyError):
        record_reading(workspace, RECEIPT, message="nope", reading="happy", note="", at=NOW)


def test_a_later_reply_goes_into_the_same_thread(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(workspace, [_message("m1", "Hmm", NOW)], at=NOW)
    threads = ScriptedThreads()
    send_replies(workspace, threads, now=NOW)
    record_reading(workspace, RECEIPT, message="m1", reading="unclear", note="too short", at=NOW)
    later = NOW + timedelta(hours=1)
    _capture(workspace, [_message("m2", "Actually I love it", later)], at=later)

    send_replies(workspace, threads, now=later)

    assert len(threads.started) == 1
    [(thread_id, brief)] = threads.sent
    assert thread_id == "thread-1"
    assert "--message m2" in brief


def test_a_custom_orders_reply_goes_into_its_design_thread(
    workspace: Workspace, store: FollowUpStore
) -> None:
    order = CustomPart(
        receipt=RECEIPT,
        listing=FIXTURE_LISTING,
        ordered_at=NOW,
        variant=Variant(colour="Black", size="L"),
    )
    transitions.intake(OrderStore(workspace), order, at=NOW)
    design = AgentThread(thread_id="design-7", started_at=NOW)
    save_thread(workspace, f"{RECEIPT}-1", design)
    _capture(workspace, [_message("m1", "Perfect", NOW)], at=NOW)
    threads = ScriptedThreads()

    send_replies(workspace, threads, now=NOW)

    assert threads.started == []
    assert [thread for thread, _ in threads.sent] == ["design-7"]
    assert store.require(RECEIPT).thread is None


def test_a_turn_that_records_nothing_is_sent_again_then_left_to_the_seller(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(workspace, [_message("m1", "ok", NOW)], at=NOW)
    threads = ScriptedThreads()

    at = NOW
    for _ in range(MAX_READ_ATTEMPTS + 2):
        send_replies(workspace, threads, now=at)
        at += READ_WAIT

    reply = _replies(workspace)[-1]
    assert len(threads.started) + len(threads.sent) == MAX_READ_ATTEMPTS
    assert (reply.reading, reply.read_attempts, reply.read_error) == (
        None,
        MAX_READ_ATTEMPTS,
        NO_READING,
    )


def test_t3_code_not_running_counts_as_a_failed_attempt(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(workspace, [_message("m1", "ok", NOW)], at=NOW)

    send_replies(workspace, ScriptedThreads(outcomes=["not_running"]), now=NOW)

    reply = _replies(workspace)[-1]
    assert (reply.sent_at, reply.read_attempts, reply.read_error) == (
        None,
        1,
        "T3 Code isn't running",
    )


def test_the_sellers_reading_wins_over_the_agents(
    workspace: Workspace, store: FollowUpStore
) -> None:
    _capture(workspace, [_message("m1", "Hmm, ok", NOW)], at=NOW)
    threads = ScriptedThreads()
    send_replies(workspace, threads, now=NOW)

    actions.read_as(workspace, RECEIPT, "happy", at=NOW)

    with pytest.raises(AlreadyReadError):
        record_reading(workspace, RECEIPT, message="m1", reading="unclear", note="", at=NOW)
    assert send_replies(workspace, threads, now=NOW + READ_WAIT) == 0
    reply = _replies(workspace)[-1]
    assert (reply.reading, reply.read_by) == ("happy", "seller")


def test_reading_without_a_reply_is_refused(workspace: Workspace, store: FollowUpStore) -> None:
    with pytest.raises(FollowUpRefusedError):
        actions.read_as(workspace, RECEIPT, "happy", at=NOW)


def test_a_message_is_marked_sent_once(workspace: Workspace, store: FollowUpStore) -> None:
    first = SentOrSkipped(sent_at=NOW, message_id="e1")
    actions.mark_sent(workspace, RECEIPT, "shipped", first)
    later = SentOrSkipped(sent_at=NOW + timedelta(hours=1), message_id="e2")
    actions.mark_sent(workspace, RECEIPT, "shipped", later)

    assert store.require(RECEIPT).message("shipped") == first


def test_a_skip_can_be_undone_but_a_sent_message_cant_be_skipped(
    workspace: Workspace, store: FollowUpStore
) -> None:
    actions.skip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request").skipped == "seller"

    actions.unskip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request") == SentOrSkipped()

    with pytest.raises(FollowUpRefusedError, match="already sent"):
        actions.skip(workspace, RECEIPT, "delivered")


def test_undoing_leaves_a_message_skipped_as_too_late(
    workspace: Workspace, store: FollowUpStore
) -> None:
    store.update(RECEIPT, lambda f: f.with_message("shipped", SentOrSkipped(skipped="late")))

    actions.unskip(workspace, RECEIPT, "shipped")

    assert store.require(RECEIPT).message("shipped").skipped == "late"
