"""One way to read a buyer's reply (ADR-0070): the reading job sends each unread reply as a
turn into the order's one T3 Code thread, started for an order that has none, and the agent
records how it reads with ``etsy-listings design reading``. The order's phase picks the
vocabulary (``vocabularies``): a custom order's before it ships, the follow-up's after. A
turn that brings no reading back is sent again after :data:`READ_WAIT`, up to
``MAX_READ_ATTEMPTS``; then the reply waits on the seller, whose reading always wins.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Protocol

from etsy_listings.core.application.orders.design_runs import owner_lock, t3_project_of
from etsy_listings.core.application.receipts.receipt import Receipt, load, load_all
from etsy_listings.core.application.receipts.vocabularies import VOCABULARIES, Answer, Vocabulary
from etsy_listings.core.clients.t3 import ThreadRun, ThreadStart
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, ReadingVocabulary, ReplyTurn
from etsy_listings.core.orders.runs import (
    ACTIVE,
    AgentThread,
    RunRecord,
    order_runs,
    order_thread,
    save_order_thread,
    save_run,
)
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

READ_WAIT: Final = timedelta(minutes=20)
"""How long a turn has to record its reading before it is sent again."""
NO_READING: Final = (
    f"The T3 Code thread recorded no reading within {READ_WAIT.seconds // 60} minutes."
)


class Threads(Protocol):
    """``T3Client``'s two calls the job makes."""

    def start_thread(self, start: ThreadStart) -> ThreadRun: ...

    def send(self, thread_id: str, message: str) -> ThreadRun: ...


def send_readings(workspace: Workspace, threads: Threads, *, now: datetime) -> int:
    """Sends each order's unread reply, one order at a time; answers how many went."""
    for order in OrderStore(workspace).all():
        _adopt_classify_runs(workspace, order.receipt, now)
    job = _Job(workspace, threads, now)
    return sum(job.tend(found) for found in load_all(workspace))


def _adopt_classify_runs(workspace: Workspace, receipt: int, at: datetime) -> None:
    """A ``classify`` design run a workspace kept from before reading turns (still queued,
    running or blocked) is cancelled and its messages become reading turns."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        left = [r for r in order_runs(workspace, receipt) if _left_from_before(r)]
        if not left:
            return
        order = store.require_order(receipt)
        known = {t.message_id for t in order.replies}
        new = dict.fromkeys(m for r in left for m in r.messages if m not in known)
        turns = [ReplyTurn(message_id=m, vocabulary="custom") for m in new]
        store.save_order(order.model_copy(update={"replies": [*order.replies, *turns]}))
        for record in left:
            save_run(workspace, record.model_copy(update={"state": "cancelled", "ended_at": at}))


def _left_from_before(record: RunRecord) -> bool:
    return record.job == "classify" and record.state in ACTIVE | {"blocked"}


@dataclass(frozen=True)
class _Job:
    workspace: Workspace
    threads: Threads
    now: datetime

    def tend(self, found: Receipt) -> bool:
        """``True`` when a reply went to T3 Code now."""
        return any(self._tend(found, vocabulary) for vocabulary in VOCABULARIES.values())

    def _tend(self, found: Receipt, vocabulary: Vocabulary) -> bool:
        messages = vocabulary.unread(found)
        turn = _turn(found, messages[-1]) if messages else None
        if turn is None or turn.read_attempts >= MAX_READ_ATTEMPTS:
            return False
        if turn.sent_at is not None and self.now - turn.sent_at < READ_WAIT:
            return False
        if turn.sent_at is not None:
            self._fail(found.receipt, vocabulary, turn, NO_READING)
            if turn.read_attempts + 1 >= MAX_READ_ATTEMPTS:
                return False
        return self._send(found, vocabulary, turn, messages)

    def _send(
        self, found: Receipt, vocabulary: Vocabulary, turn: ReplyTurn, messages: list[str]
    ) -> bool:
        brief = vocabulary.brief(self.workspace, found, messages)
        try:
            run = _deliver(self.workspace, self.threads, found, brief, self.now)
        except Exception as exc:
            logger.exception("order %s: sending the reply to T3 Code failed", found.receipt)
            run = ThreadRun("failed", error=str(exc) or type(exc).__name__)
        if run.outcome != "started":
            self._fail(found.receipt, vocabulary, turn, run.error or "T3 Code didn't take it.")
            return False
        _change_turn(self.workspace, found.receipt, turn.message_id, sent_at=self.now)
        return True

    def _fail(self, receipt: int, vocabulary: Vocabulary, turn: ReplyTurn, why: str) -> None:
        attempts = turn.read_attempts + 1
        changes = {"read_attempts": attempts, "read_error": why, "sent_at": None}
        _change_turn(self.workspace, receipt, turn.message_id, **changes)
        if attempts >= MAX_READ_ATTEMPTS:
            vocabulary.gave_up(self.workspace, receipt, why, self.now)


def _turn(found: Receipt, message: str) -> ReplyTurn | None:
    return next((t for t in found.follow_up.replies if t.message_id == message), None)


def _change_turn(workspace: Workspace, receipt: int, message: str, **changes: object) -> None:
    store = OrderStore(workspace)

    def change(turn: ReplyTurn) -> ReplyTurn:
        return turn.model_copy(update=changes)

    with store.lock(receipt):
        store.save_order(store.require_order(receipt).with_turn(message, change))


def _deliver(
    workspace: Workspace, threads: Threads, found: Receipt, brief: str, now: datetime
) -> ThreadRun:
    """Into the order's one thread, started now when it has none: under the owner's lock the
    design runs take too, so the two never start two threads for one order."""
    with owner_lock(workspace, str(found.receipt)):
        thread = order_thread(workspace, found.receipt)
        if thread is not None:
            return threads.send(thread.thread_id, brief)
        return _start(workspace, threads, found, brief, now)


def _start(
    workspace: Workspace, threads: Threads, found: Receipt, brief: str, now: datetime
) -> ThreadRun:
    settings = workspace.capture_settings().custom_designs.design_runs
    kind = "Custom order" if found.custom else "Order"
    start = ThreadStart(
        project=t3_project_of(workspace, settings),
        brief=brief,
        provider=settings.provider,
        model=settings.model,
        options=settings.options,
        title=f"{kind} {found.receipt}",
    )
    run = threads.start_thread(start)
    if run.thread_id is not None:
        started = AgentThread(thread_id=run.thread_id, link=run.link, started_at=now)
        with OrderStore(workspace).lock(found.receipt):
            save_order_thread(workspace, found.receipt, started)
    return run


class NoSuchReplyError(MissingError):
    def __init__(self, receipt: int, message: str) -> None:
        super().__init__(f"order {receipt} has no reply {message!r} to read")


class AlreadyReadError(RefusedError):
    def __init__(self) -> None:
        super().__init__("that reply is already read")


class NotThisVocabularyError(RefusedError):
    def __init__(self, choices: tuple[str, ...], value: str) -> None:
        super().__init__(
            f"{value!r} isn't a reading of this message: use one of {', '.join(choices)}"
        )


def record_reading(  # noqa: PLR0913 -- the reply, its reading and when
    workspace: Workspace, receipt: int, *, message: str, value: str, note: str, at: datetime
) -> ReadingVocabulary:
    """``design reading``: the agent's reading of the reply its turn named, in the vocabulary
    the reply's turn was read in. The seller's, or an earlier one, stands. Answers the
    vocabulary."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        found = load(workspace, receipt)
        turn = _turn(found, message) if found is not None else None
        if found is None or turn is None:
            raise NoSuchReplyError(receipt, message)
        vocabulary = VOCABULARIES[turn.vocabulary]
        if value not in vocabulary.values:
            raise NotThisVocabularyError(vocabulary.values, value)
        if vocabulary.is_read(found.conversation, message):
            raise AlreadyReadError
        answer = Answer(_covered(vocabulary, found, message), value, note, at)
        vocabulary.apply(workspace, receipt, answer)
        _change_turn(workspace, receipt, message, read_error=None)
        return vocabulary.name


def _covered(vocabulary: Vocabulary, found: Receipt, message: str) -> list[str]:
    """What a reading naming ``message`` covers: the unread replies up to it, which its turn
    quoted together, else the message alone."""
    unread = vocabulary.unread(found)
    return unread[: unread.index(message) + 1] if message in unread else [message]


def read_as_seller(  # noqa: PLR0913 -- the reply, its reading and when
    workspace: Workspace,
    receipt: int,
    vocabulary: ReadingVocabulary,
    value: str,
    *,
    message: str | None,
    at: datetime,
) -> None:
    """The seller's reading, over the agent's: *Not right?* on a custom order's message, or
    *They're happy* / *Not happy* on the latest reply to the check-in."""
    words = VOCABULARIES[vocabulary]
    if value not in words.values:
        raise NotThisVocabularyError(words.values, value)
    with OrderStore(workspace).lock(receipt):
        words.seller(workspace, receipt, value, message, at)
