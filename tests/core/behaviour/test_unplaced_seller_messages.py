"""A seller message the classifier can't place (spec, *How a message the seller sent gets its
type*, step 3, and *Messages the app couldn't place*): a turn in the order's T3 thread names
its kind, three silent turns hand the question to the seller, and the seller's answer and
*Not right?* go through the same apply (ADR-0070). T3 Code is a scripted fake."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.receipts import readings, receipt, sent
from etsy_listings.core.application.receipts.readings import (
    READ_WAIT,
    record_reading,
    send_readings,
)
from etsy_listings.core.application.receipts.reports import SentReport, record_captured, record_sent
from etsy_listings.core.application.receipts.shown import waiting_on_seller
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
from etsy_listings.core.orders.events import AppNote
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, ReplyTurn
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, set_follow_up_message
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
ORDERED = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
NOW = datetime(2026, 12, 2, 18, 30, tzinfo=UTC)
MODEL = "nano-banana-2.1"
REWRITTEN = "Here's your first look! Tell me what you think, happy to tweak anything at all."
CHECK_IN = "Did it arrive?"


@dataclass
class ScriptedThreads:
    started: list[ThreadStart] = field(default_factory=list)
    sent: list[str] = field(default_factory=list)

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        self.started.append(start)
        return ThreadRun("started", "thread-1", "http://t3/thread-1")

    def send(self, thread_id: str, message: str) -> ThreadRun:
        self.sent.append(message)
        return ThreadRun("started", thread_id)

    @property
    def briefs(self) -> list[str]:
        return [s.brief for s in self.started] + self.sent


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    set_follow_up_message(workspace_root, "delivered", CHECK_IN)
    return Workspace.discover(root_override=workspace_root)


def _proof_ready(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Ivory", size="M"))
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Lena")
    transitions.intake(store, order, at=ORDERED, fields=fields)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ORDERED)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ORDERED)
    version = Version(id="v1", model=MODEL, made_at=ORDERED)
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, RECEIPT, at=ORDERED, current="v1")
    return store


def _delivered(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    fields = ReceiptFields(
        receipt=RECEIPT,
        ordered_at=ORDERED - timedelta(days=8),
        buyer_first_name="Sam",
        shipped_at=ORDERED - timedelta(days=5),
        delivered_at=ORDERED - timedelta(days=1),
    )
    store.save(Order(**dict(fields)))
    return store


def _seller_sends(workspace: Workspace, text: str, message_id: str = "s1") -> None:
    said = CapturedMessage(id=message_id, sender="seller", text=text, at=NOW)
    record_captured(workspace, RECEIPT, [said], at=NOW)


def _turn(store: OrderStore, message_id: str = "s1") -> ReplyTurn:
    return next(t for t in store.require(RECEIPT).replies if t.message_id == message_id)


def _silent_turns(workspace: Workspace, threads: ScriptedThreads) -> None:
    for attempt in range(MAX_READ_ATTEMPTS + 1):
        send_readings(workspace, threads, now=NOW + attempt * (READ_WAIT + timedelta(minutes=1)))


def _status(store: OrderStore) -> str:
    return store.require_custom(RECEIPT).status


def test_a_rewritten_message_gets_a_turn_whose_answer_moves_the_order(
    workspace: Workspace,
) -> None:
    store = _proof_ready(workspace)
    _seller_sends(workspace, REWRITTEN)
    assert _status(store) == "awaiting_review"
    assert _turn(store).vocabulary == "sent"
    assert _turn(store).kinds == ["proof", "own_words"]

    threads = ScriptedThreads()
    assert send_readings(workspace, threads, now=NOW) == 1
    brief = threads.briefs[0]
    assert REWRITTEN in brief
    found = receipt.load(workspace, RECEIPT)
    assert found is not None
    proof = sent.candidate(workspace, found, "proof")
    assert proof is not None
    assert proof.draft is not None
    assert proof.draft.splitlines()[0] in brief
    assert f"etsy-listings design reading {RECEIPT} s1 <proof|own_words>" in brief

    assert record_reading(workspace, RECEIPT, message="s1", value="proof", note="", at=NOW) == (
        "sent"
    )
    assert _status(store) == "proof_sent"
    send = ConversationStore(workspace).load(RECEIPT).sends()[-1]
    assert (send.kind, send.how) == ("proof", "ai")
    assert send_readings(workspace, threads, now=NOW + READ_WAIT * 2) == 0


def test_an_answer_the_message_could_not_be_is_refused(workspace: Workspace) -> None:
    store = _proof_ready(workspace)
    _seller_sends(workspace, REWRITTEN)
    with pytest.raises(sent.NotAChoiceError):
        record_reading(workspace, RECEIPT, message="s1", value="reminder", note="", at=NOW)
    assert _status(store) == "awaiting_review"


def test_three_silent_turns_ask_the_seller_and_the_sellers_answer_moves_the_order(
    workspace: Workspace,
) -> None:
    store = _proof_ready(workspace)
    _seller_sends(workspace, REWRITTEN)
    found = receipt.load(workspace, RECEIPT)
    assert found is not None
    assert found.asking is None

    threads = ScriptedThreads()
    _silent_turns(workspace, threads)
    assert len(threads.briefs) == MAX_READ_ATTEMPTS
    found = receipt.load(workspace, RECEIPT)
    assert found is not None
    question = found.asking
    assert question is not None
    assert (question.message_id, question.text, question.kinds) == (
        "s1",
        REWRITTEN,
        ["proof", "own_words"],
    )
    waiting = waiting_on_seller(workspace, now=NOW)
    assert [(w.receipt.receipt, w.label) for w in waiting] == [(RECEIPT, "What was this message?")]

    readings.read_as_seller(workspace, RECEIPT, "sent", "proof", message="s1", at=NOW)
    assert _status(store) == "proof_sent"
    found = receipt.load(workspace, RECEIPT)
    assert found is not None
    assert found.asking is None
    assert ConversationStore(workspace).load(RECEIPT).sends()[-1].how == "seller"


def test_not_right_on_a_check_in_unmarks_it_and_tags_the_message_again(
    workspace: Workspace,
) -> None:
    _delivered(workspace)
    report = SentReport(receipt=RECEIPT, message_id="s1", kind=None, text=CHECK_IN, at=NOW)
    record_sent(workspace, report, now=NOW)
    assert FollowUps(workspace).require(RECEIPT).message("delivered").sent_at is not None

    readings.read_as_seller(workspace, RECEIPT, "sent", "own_words", message="s1", at=NOW)

    assert FollowUps(workspace).require(RECEIPT).message("delivered").sent_at is None
    conversation = ConversationStore(workspace).load(RECEIPT)
    message = conversation.message("s1")
    assert message is not None
    send = conversation.send_of(message)
    assert send is not None
    assert (send.kind, send.how) == (None, "seller")
    assert [s.kind for s in conversation.sends()] == [None]


def test_not_right_on_a_proof_keeps_the_order_where_it_moved_and_says_so(
    workspace: Workspace,
) -> None:
    store = _proof_ready(workspace)
    found = receipt.load(workspace, RECEIPT)
    assert found is not None
    proof = sent.candidate(workspace, found, "proof")
    assert proof is not None
    assert proof.draft is not None
    _seller_sends(workspace, proof.draft)
    assert _status(store) == "proof_sent"

    readings.read_as_seller(workspace, RECEIPT, "sent", "own_words", message="s1", at=NOW)

    assert _status(store) == "proof_sent"
    notes = [e.body for e in OrderLog(store.events(RECEIPT)) if isinstance(e.body, AppNote)]
    assert [n.detail for n in notes if n.title == "Your message re-tagged"] == [
        "Your own words instead of Proof. The order stays where Proof moved it."
    ]
    conversation = ConversationStore(workspace).load(RECEIPT)
    message = conversation.message("s1")
    assert message is not None
    send = conversation.send_of(message)
    assert send is not None
    assert send.kind is None
