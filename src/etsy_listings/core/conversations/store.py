"""Conversations in ``.state/state.db`` (ADR-0069, ADR-0076): each receipt's entries in the
``conversations`` table with monotonic 1-based ``seq``, written under the receipt's conversation
lock (``locks.hold``) and a ``BEGIN IMMEDIATE`` transaction.

Lock order: a caller may take this lock while holding its order's or follow-up's lock, never the
other way round; nothing here takes another lock."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.conversations.conversation import Conversation, merge_message_order
from etsy_listings.core.conversations.model import (
    ENTRY,
    CustomRead,
    Entry,
    FollowUpRead,
    Message,
    Redacted,
    Sent,
    ThreadOrder,
)
from etsy_listings.core.workspace import locks
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace


def _entry_row(receipt: int, seq: int, entry: Entry) -> tuple[int, int, str, str | None, str]:
    message_id = entry.message_id if isinstance(entry, Message | Sent) else None
    payload_json = ENTRY.dump_json(entry, by_alias=True).decode("utf-8")
    return receipt, seq, entry.type, message_id, payload_json


def _load_conversation(conn: sqlite3.Connection, receipt: int) -> Conversation:
    rows = conn.execute(
        "SELECT payload_json FROM conversations WHERE receipt = ? ORDER BY seq",
        (receipt,),
    ).fetchall()
    return Conversation([ENTRY.validate_json(str(row[0])) for row in rows])


def _insert_entries(conn: sqlite3.Connection, receipt: int, entries: Sequence[Entry]) -> None:
    if not entries:
        return
    row = conn.execute(
        "SELECT COALESCE(MAX(seq), 0) FROM conversations WHERE receipt = ?",
        (receipt,),
    ).fetchone()
    next_seq = int(row[0]) + 1
    conn.executemany(
        "INSERT INTO conversations (receipt, seq, entry_kind, message_id, payload_json) "
        "VALUES (?, ?, ?, ?, ?)",
        [_entry_row(receipt, seq, entry) for seq, entry in enumerate(entries, start=next_seq)],
    )


@dataclass(frozen=True)
class ConversationStore:
    workspace: Workspace

    @contextmanager
    def lock(self, receipt: int) -> Iterator[None]:
        """Re-entrant, so a caller holding it can append."""
        with locks.hold(self.workspace, "conversation", str(receipt)):
            yield

    def load(self, receipt: int) -> Conversation:
        """An empty conversation when the receipt has none yet."""
        with self.lock(receipt), state_db(self.workspace).read() as conn:
            return _load_conversation(conn, receipt)

    def size(self, receipt: int) -> int:
        """How many entries, without reading them: what a page polling for news compares."""
        with self.lock(receipt), state_db(self.workspace).read() as conn:
            row = conn.execute(
                "SELECT COUNT(*) FROM conversations WHERE receipt = ?",
                (receipt,),
            ).fetchone()
            return int(row[0])

    def append(self, receipt: int, *entries: Entry) -> list[Entry]:
        """The entries the conversation lacks, in one write: a message already recorded, or a
        send of a message the extension already reported, is dropped. A seller message read on
        Etsy that is a send marked by hand is linked to it. Answers what was written."""
        if not entries:
            return []
        with self.lock(receipt), state_db(self.workspace).write() as conn:
            before = _load_conversation(conn, receipt)
            kept = _new(before, entries)
            if kept:
                _insert_entries(conn, receipt, kept)
            return kept

    def redact(self, receipt: int, *, at: datetime) -> bool:
        """Every entry's words emptied in place in ``state.db``, keeping who wrote when and how
        each reply read, so a message read again on Etsy is still known and not recorded twice.
        ``False`` when there were no words left to empty (ADR-0076)."""
        with self.lock(receipt), state_db(self.workspace).write() as conn:
            rows = conn.execute(
                "SELECT seq, payload_json FROM conversations WHERE receipt = ? ORDER BY seq",
                (receipt,),
            ).fetchall()
            if not rows:
                return False
            entries = [ENTRY.validate_json(str(payload)) for _, payload in rows]
            emptied = [_emptied(entry) for entry in entries]
            if isinstance(emptied[-1], Redacted) and emptied == entries:
                return False
            updates = [
                (ENTRY.dump_json(after, by_alias=True).decode("utf-8"), receipt, int(seq))
                for (seq, _), before, after in zip(rows, entries, emptied, strict=True)
                if after != before
            ]
            if updates:
                conn.executemany(
                    "UPDATE conversations SET payload_json = ? WHERE receipt = ? AND seq = ?",
                    updates,
                )
            _insert_entries(conn, receipt, (Redacted(at=at, recorded_at=at),))
            return True

    def observe(self, receipt: int, observation: ThreadOrder) -> Conversation:
        with self.lock(receipt), state_db(self.workspace).write() as conn:
            before = _load_conversation(conn, receipt)
            previous = before.thread_order
            order = _merge_observation(before, observation)
            if previous is not None and _thread_state(previous) == _thread_state(order):
                return before
            _insert_entries(conn, receipt, (order,))
            return Conversation([*before.entries, order])


def _thread_state(order: ThreadOrder) -> tuple[object, ...]:
    return order.conversation_id, order.message_ids, order.times, order.verified


def _merge_observation(before: Conversation, observation: ThreadOrder) -> ThreadOrder:
    known = [message.message_id for message in before.messages() if not message.at_checkout]
    known_ids = set(known)
    ids = [message_id for message_id in observation.message_ids if message_id in known_ids]
    previous = before.thread_order
    times = dict(previous.times) if previous else {}
    for message_id in ids:
        sent_at = observation.times[message_id]
        if sent_at is not None or message_id not in times:
            times[message_id] = sent_at
    message_ids = merge_message_order(known, ids)
    was_verified = (
        previous is not None
        and previous.verified
        and observation.conversation_id in (None, previous.conversation_id)
        and message_ids == previous.message_ids
    )
    return observation.model_copy(
        update={
            "conversation_id": observation.conversation_id
            or (previous and previous.conversation_id),
            "message_ids": message_ids,
            "times": times,
            "verified": (observation.verified and known_ids <= set(ids)) or was_verified,
        }
    )


def _new(before: Conversation, entries: tuple[Entry, ...]) -> list[Entry]:
    kept: list[Entry] = []
    for entry in entries:
        seen = Conversation([*before.entries, *kept])
        if not _recorded(seen, entry):
            kept.append(_linked(seen, entry, entries) if isinstance(entry, Message) else entry)
    return kept


def _recorded(seen: Conversation, entry: Entry) -> bool:
    if isinstance(entry, Message):
        return seen.known(entry.message_id)
    if isinstance(entry, Sent) and entry.message_id is not None and entry.replaces is None:
        return any(s.message_id == entry.message_id for s in seen.sends())
    return False


def _linked(seen: Conversation, message: Message, batch: tuple[Entry, ...]) -> Message:
    """A seller message no send names, matched to the hand-marked send it is."""
    named = any(isinstance(e, Sent) and e.message_id == message.message_id for e in batch)
    if message.sender != "seller" or message.sent is not None or named:
        return message
    send = seen.send_matching(message.text)
    return message.model_copy(update={"sent": send.id}) if send else message


def _emptied(entry: Entry) -> Entry:
    if isinstance(entry, Message):
        return entry.model_copy(update={"text": "", "attachments": []})
    if isinstance(entry, Sent):
        return entry.model_copy(update={"text": None})
    if isinstance(entry, CustomRead):
        return entry.model_copy(update={"note": None, "summary": None, "change_notes": None})
    if isinstance(entry, FollowUpRead):
        return entry.model_copy(update={"note": None})
    return entry
