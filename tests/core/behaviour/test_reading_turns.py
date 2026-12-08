"""One way to read a buyer's reply (ADR-0070): the reading job sends each unread reply as a
turn into the order's one T3 thread, the order's phase picks the vocabulary, and both
vocabularies share the retries and the fall to the seller. T3 Code is a scripted fake."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.orders.design_runs import owner_lock
from etsy_listings.core.application.receipts import readings
from etsy_listings.core.application.receipts.readings import (
    NO_READING,
    READ_WAIT,
    AlreadyReadError,
    NoSuchReplyError,
    NotThisVocabularyError,
    record_reading,
    send_readings,
)
from etsy_listings.core.application.receipts.reports import SentReport, record_captured, record_sent
from etsy_listings.core.clients.t3 import ThreadRun, ThreadStart
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.orders import (
    CustomPart,
    Order,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.events import Warned
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, ReplyTurn
from etsy_listings.core.orders.runs import (
    AgentThread,
    load_run,
    new_run,
    order_runs,
    order_thread,
    save_order_thread,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, set_follow_up_message

RECEIPT = 4269902218
SENT = datetime(2026, 12, 2, 18, 30, tzinfo=UTC)
NOW = SENT + timedelta(hours=2)
MODEL = "nano-banana-2.1"


@dataclass
class ScriptedThreads:
    """T3 Code as the job meets it: each start or send answers the next outcome."""

    outcomes: list[str] = field(default_factory=lambda: ["started"] * 10)
    started: list[ThreadStart] = field(default_factory=list)
    sent: list[tuple[str, str]] = field(default_factory=list)

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        self.started.append(start)
        if self.outcomes.pop(0) != "started":
            return ThreadRun("not_running", error="T3 Code isn't running")
        return ThreadRun("started", "thread-1", "http://t3/thread-1")

    def send(self, thread_id: str, message: str) -> ThreadRun:
        self.sent.append((thread_id, message))
        if self.outcomes.pop(0) != "started":
            return ThreadRun("not_running", error="T3 Code isn't running")
        return ThreadRun("started", thread_id)

    @property
    def briefs(self) -> list[str]:
        return [s.brief for s in self.started] + [message for _, message in self.sent]


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    set_follow_up_message(workspace_root, "delivered", "Did it arrive?")
    return Workspace.discover(root_override=workspace_root)


def _proof_sent(workspace: Workspace) -> OrderStore:
    """A custom order with its first proof sent, waiting on the buyer, and its design thread."""
    store = OrderStore(workspace)
    ordered = SENT - timedelta(days=1)
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Ivory", size="M"))
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ordered, buyer_first_name="Lena")
    transitions.intake(store, order, at=ordered, fields=fields)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ordered)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ordered)
    versions = [Version(id="v1", model=MODEL, made_at=ordered)]
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, RECEIPT, at=ordered, current="v1")
    settings = workspace.capture_settings().custom_designs
    transitions.proof_sent(store, RECEIPT, at=SENT, settings=settings)
    save_order_thread(workspace, RECEIPT, AgentThread(thread_id="design-7", started_at=ordered))
    return store


def _checked_in(workspace: Workspace) -> OrderStore:
    """A regular order delivered, its check-in sent, with no T3 thread yet."""
    store = OrderStore(workspace)
    fields = ReceiptFields(
        receipt=RECEIPT,
        ordered_at=SENT - timedelta(days=8),
        buyer_first_name="Sam",
        shipped_at=SENT - timedelta(days=5),
        delivered_at=SENT - timedelta(days=1),
    )
    store.save(Order(**dict(fields)))
    check_in = SentReport(
        receipt=RECEIPT, message_id="s1", kind="delivered", text="Did it arrive?", at=SENT
    )
    record_sent(workspace, check_in, now=SENT)
    return store


def _reply(workspace: Workspace, message_id: str, text: str, at: datetime = NOW) -> None:
    said = CapturedMessage(id=message_id, sender="buyer", text=text, at=at)
    record_captured(workspace, RECEIPT, [said], at=at)


def _turn(store: OrderStore, message_id: str) -> ReplyTurn:
    return next(t for t in store.require(RECEIPT).replies if t.message_id == message_id)


def test_a_custom_reply_is_a_turn_in_the_design_thread_and_its_reading_moves_the_order(
    workspace: Workspace,
) -> None:
    store = _proof_sent(workspace)
    _reply(workspace, "m1", "Could his collar be red?")
    threads = ScriptedThreads()

    assert buyer_replies.unread(workspace, RECEIPT)
    assert send_readings(workspace, threads, now=NOW) == 1
    assert send_readings(workspace, threads, now=NOW + timedelta(minutes=1)) == 0

    [(thread, brief)] = threads.sent
    assert (thread, threads.started) == ("design-7", [])
    assert "> Could his collar be red?\n" in brief
    assert f"etsy-listings design reading {RECEIPT} m1 <approval|changes|question|note>" in brief
    assert f"{Path('versions') / 'v1.png'}`" in brief
    assert _turn(store, "m1").vocabulary == "custom"

    record_reading(workspace, RECEIPT, message="m1", value="changes", note="Red collar", at=NOW)

    assert store.require_custom(RECEIPT).status == "generating"
    [edit] = [r for r in order_runs(workspace, RECEIPT) if r.job == "edit"]
    assert edit.notes == "Red collar"
    read = ConversationStore(workspace).load(RECEIPT).custom_readings()[-1]
    assert (read.by, read.messages, read.value) == ("ai", ["m1"], "changes")
    assert not buyer_replies.unread(workspace, RECEIPT)


def test_one_custom_reading_covers_every_unread_reply_before_the_one_it_names(
    workspace: Workspace,
) -> None:
    _proof_sent(workspace)
    _reply(workspace, "m1", "Love it")
    _reply(workspace, "m2", "Print it please")
    threads = ScriptedThreads()

    send_readings(workspace, threads, now=NOW)

    [(_, brief)] = threads.sent
    assert "> Love it\n> \n> Print it please\n" in brief
    assert f"design reading {RECEIPT} m2 " in brief
    record_reading(workspace, RECEIPT, message="m2", value="approval", note="", at=NOW)
    read = ConversationStore(workspace).load(RECEIPT).custom_readings()[-1]
    assert read.messages == ["m1", "m2"]


def test_a_follow_up_reply_starts_the_orders_one_thread(workspace: Workspace) -> None:
    store = _checked_in(workspace)
    _reply(workspace, "m1", "Fits great")
    threads = ScriptedThreads()

    assert send_readings(workspace, threads, now=NOW) == 1

    [start] = threads.started
    assert start.title == f"Order {RECEIPT}"
    assert "> Fits great\n" in start.brief
    assert f"etsy-listings design reading {RECEIPT} m1 <happy|unhappy|question|unclear>" in (
        start.brief
    )
    assert order_thread(workspace, RECEIPT) == AgentThread(
        thread_id="thread-1", link="http://t3/thread-1", started_at=NOW
    )
    assert _turn(store, "m1").sent_at == NOW

    record_reading(workspace, RECEIPT, message="m1", value="happy", note=" fits ", at=NOW)

    read = ConversationStore(workspace).load(RECEIPT).follow_up_reading("m1")
    assert read is not None
    assert (read.by, read.value, read.note) == ("ai", "happy", "fits")


@pytest.mark.parametrize("phase", ["custom", "follow_up"])
def test_an_unanswered_turn_is_sent_again_then_falls_to_the_seller(
    workspace: Workspace, phase: str
) -> None:
    store = _proof_sent(workspace) if phase == "custom" else _checked_in(workspace)
    _reply(workspace, "m1", "ok")
    threads = ScriptedThreads()

    at = NOW
    for _ in range(MAX_READ_ATTEMPTS + 2):
        send_readings(workspace, threads, now=at)
        at += READ_WAIT

    turn = _turn(store, "m1")
    assert len(threads.briefs) == MAX_READ_ATTEMPTS
    assert (turn.read_attempts, turn.read_error) == (MAX_READ_ATTEMPTS, NO_READING)
    warnings = OrderLog(store.events(RECEIPT)).of(Warned)
    assert len(warnings) == (1 if phase == "custom" else 0)
    assert not buyer_replies.unread(workspace, RECEIPT)


def test_t3_code_not_running_counts_as_a_failed_attempt(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    _reply(workspace, "m1", "ok")

    send_readings(workspace, ScriptedThreads(outcomes=["not_running"]), now=NOW)

    turn = _turn(store, "m1")
    assert (turn.sent_at, turn.read_attempts, turn.read_error) == (None, 1, "T3 Code isn't running")
    assert buyer_replies.unread(workspace, RECEIPT)


def test_a_reading_in_the_other_vocabulary_or_twice_is_refused(workspace: Workspace) -> None:
    _proof_sent(workspace)
    _reply(workspace, "m1", "Thanks")
    send_readings(workspace, ScriptedThreads(), now=NOW)

    with pytest.raises(NotThisVocabularyError):
        record_reading(workspace, RECEIPT, message="m1", value="happy", note="", at=NOW)
    with pytest.raises(NoSuchReplyError):
        record_reading(workspace, RECEIPT, message="nope", value="note", note="", at=NOW)
    record_reading(workspace, RECEIPT, message="m1", value="note", note="", at=NOW)
    with pytest.raises(AlreadyReadError):
        record_reading(workspace, RECEIPT, message="m1", value="approval", note="", at=NOW)


def test_a_classify_run_left_from_before_becomes_a_reading_turn(workspace: Workspace) -> None:
    store = _proof_sent(workspace)
    ConversationStore(workspace).append(
        RECEIPT,
        buyer_replies.message_entry(CapturedMessage(id="m1", sender="buyer", text="Hi"), NOW),
    )
    run = new_run(workspace, RECEIPT, job="classify", notes="Hi", at=NOW, messages=["m1"])
    threads = ScriptedThreads()

    assert buyer_replies.unread(workspace, RECEIPT)
    assert send_readings(workspace, threads, now=NOW) == 1

    assert load_run(workspace, run.id).state == "cancelled"
    assert _turn(store, "m1").vocabulary == "custom"
    assert f"design reading {RECEIPT} m1 " in threads.sent[0][1]


@pytest.mark.parametrize(("phase", "value"), [("custom", "changes"), ("follow_up", "unhappy")])
def test_the_sellers_reading_goes_through_one_action_and_wins(
    workspace: Workspace, phase: str, value: str
) -> None:
    if phase == "custom":
        _proof_sent(workspace)
    else:
        _checked_in(workspace)
    _reply(workspace, "m1", "Hmm")
    threads = ScriptedThreads()
    send_readings(workspace, threads, now=NOW)

    readings.read_as_seller(workspace, RECEIPT, phase, value, message="m1", at=NOW)

    conversation = ConversationStore(workspace).load(RECEIPT)
    read = conversation.custom_reading("m1") or conversation.follow_up_reading("m1")
    assert read is not None
    assert (read.by, read.value) == ("seller", value)
    assert send_readings(workspace, threads, now=NOW + READ_WAIT) == 0
    with pytest.raises(AlreadyReadError):
        record_reading(workspace, RECEIPT, message="m1", value=value, note="", at=NOW)


@dataclass
class SlowThreads(ScriptedThreads):
    """A start that takes a moment, as ``t3 thread start`` does, and names a new thread."""

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        self.started.append(start)
        time.sleep(0.2)
        return ThreadRun("started", f"thread-{len(self.started)}", None)


def test_two_starters_for_one_order_start_one_thread(workspace: Workspace) -> None:
    """A design run and a reading turn (or two reading jobs) that find the order without a
    thread take the design runs' owner lock, so only the first starts one (ADR-0070)."""
    _checked_in(workspace)
    _reply(workspace, "m1", "Fits great")
    threads = SlowThreads()
    jobs = [
        threading.Thread(target=send_readings, args=(workspace, threads), kwargs={"now": NOW})
        for _ in range(2)
    ]

    with owner_lock(workspace, str(RECEIPT)):
        for job in jobs:
            job.start()
        time.sleep(0.1)
        assert threads.started == []
    for job in jobs:
        job.join(timeout=10)

    assert len(threads.started) == 1
    assert [thread for thread, _ in threads.sent] in ([], ["thread-1"])
    saved = order_thread(workspace, RECEIPT)
    assert saved is not None
    assert saved.thread_id == "thread-1"
