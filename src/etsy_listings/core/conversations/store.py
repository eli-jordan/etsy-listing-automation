"""Conversations on disk: one append-only ``conversations/<receipt>.jsonl`` per receipt, appended
under the receipt's conversation lock (``locks.hold``), which is per process: the UI server is
the only writer (ADR-0065).

Lock order: a caller may take this lock while holding its order's or follow-up's lock, never the
other way round; nothing here takes another lock."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.model import (
    ENTRY,
    CustomRead,
    Entry,
    FollowUpRead,
    Message,
    Redacted,
    Sent,
)
from etsy_listings.core.workspace import jsonl, locks
from etsy_listings.core.workspace.workspace import Workspace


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
        with self.lock(receipt):
            lines = jsonl.read_lines(self.workspace.conversation_file(receipt))
        return Conversation([ENTRY.validate_json(line) for line in lines])

    def size(self, receipt: int) -> int:
        """How many entries, without reading them: what a page polling for news compares."""
        with self.lock(receipt):
            return len(jsonl.read_lines(self.workspace.conversation_file(receipt)))

    def append(self, receipt: int, *entries: Entry) -> list[Entry]:
        """The entries the conversation lacks, in one write: a message already recorded, or a
        send of a message the extension already reported, is dropped. A seller message read on
        Etsy that is a send marked by hand is linked to it. Answers what was written."""
        with self.lock(receipt):
            before = self.load(receipt)
            kept = _new(before, entries)
            jsonl.append_lines(
                self.workspace.conversation_file(receipt),
                (ENTRY.dump_json(e, by_alias=True) for e in kept),
            )
            return kept

    def redact(self, receipt: int, *, at: datetime) -> bool:
        """Every entry's words emptied, keeping who wrote when and how each reply read, so a
        message read again on Etsy is still known and not recorded twice. ``False`` when there
        were no words left to empty."""
        with self.lock(receipt):
            conversation = self.load(receipt)
            emptied = [_emptied(e) for e in conversation.entries]
            if not emptied or (
                isinstance(emptied[-1], Redacted) and emptied == list(conversation.entries)
            ):
                return False
            marker = Redacted(at=at, recorded_at=at)
            jsonl.replace_lines(
                self.workspace.conversation_file(receipt),
                (ENTRY.dump_json(e, by_alias=True) for e in (*emptied, marker)),
            )
            return True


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
    if isinstance(entry, Sent) and entry.message_id is not None:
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
