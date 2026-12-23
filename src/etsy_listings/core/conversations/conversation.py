"""One receipt's conversation, asked: what the records that point into it want to know of its
messages, its sends and how each reply reads."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from difflib import SequenceMatcher
from typing import Final

from etsy_listings.core.conversations.model import (
    CustomRead,
    Entry,
    FollowUpRead,
    Message,
    Redacted,
    Sent,
    SentKind,
    ThreadOrder,
)

SAME_MESSAGE: Final = 0.85
"""How close a seller message must be to a drafted one, words and spacing normalised, to be
taken for it: the seller may touch the text up before sending."""


def normalised(text: str) -> str:
    return " ".join(text.split()).casefold()


def similarity(said: str, drafted: str) -> float:
    """How alike the two read, from 0 to 1, words and spacing normalised. ``autojunk`` stays
    off: past 200 characters it would drop every common letter and space as junk, so a long
    draft touched up by one word would read as a different message."""
    return SequenceMatcher(None, normalised(said), normalised(drafted), autojunk=False).ratio()


def alike(said: str, drafted: str) -> bool:
    return similarity(said, drafted) >= SAME_MESSAGE


def merge_message_order(previous: Sequence[str], observed: Sequence[str]) -> list[str]:
    positions = {message_id: index for index, message_id in enumerate(observed, start=1)}
    gaps: list[list[str]] = [[] for _ in range(len(observed) + 1)]
    position = 0
    for message_id in previous:
        if message_id in positions:
            position = positions[message_id]
        else:
            gaps[position].append(message_id)
    merged = list(gaps[0])
    for message_id, after in zip(observed, gaps[1:], strict=True):
        merged.extend((message_id, *after))
    return merged


class Conversation:
    """The entries, oldest first."""

    def __init__(self, entries: Sequence[Entry] = ()) -> None:
        self.entries: tuple[Entry, ...] = tuple(entries)
        self.thread_order = next(
            (entry for entry in reversed(self.entries) if isinstance(entry, ThreadOrder)), None
        )

    def messages(self) -> list[Message]:
        messages = {entry.message_id: entry for entry in self.entries if isinstance(entry, Message)}
        if self.thread_order is None:
            return list(messages.values())
        seen = [
            message_id for message_id in self.thread_order.message_ids if message_id in messages
        ]
        return [messages[message_id] for message_id in merge_message_order(list(messages), seen)]

    def message_time(self, message: Message) -> datetime | None:
        if self.thread_order is not None and message.message_id in self.thread_order.times:
            return self.thread_order.times[message.message_id]
        return message.at

    def sends(self) -> list[Sent]:
        """Every send no later send corrects."""
        sends = [e for e in self.entries if isinstance(e, Sent)]
        replaced = {s.replaces for s in sends}
        return [s for s in sends if s.id not in replaced]

    def message(self, message_id: str) -> Message | None:
        return next((m for m in self.messages() if m.message_id == message_id), None)

    def known(self, message_id: str) -> bool:
        """The message is recorded, as a message or as a send the extension saw go."""
        return self.message(message_id) is not None or any(
            s.message_id == message_id for s in self.sends()
        )

    def buyer_messages(self) -> list[Message]:
        return [m for m in self.messages() if m.sender == "buyer"]

    def latest_buyer_message(self) -> Message | None:
        said = self.buyer_messages()
        return said[-1] if said else None

    def buyer_spoke_last(self) -> bool:
        said = self.messages()
        return bool(said) and said[-1].sender == "buyer"

    def unanswered(self, kind: SentKind) -> bool:
        """The seller sent ``kind`` and the buyer hasn't written since."""
        for message in reversed(self.messages()):
            if message.sender == "buyer":
                return False
            sent = self.send_of(message)
            if sent is not None and sent.kind == kind:
                return True
        return False

    def send_of(self, message: Message) -> Sent | None:
        """The app's send the message is: the one naming its Etsy id, else the hand-marked send
        it was linked to."""
        sends = self.sends()
        named = next((s for s in sends if s.message_id == message.message_id), None)
        return named or next((s for s in sends if s.id == message.sent), None)

    def unmatched_sends(self) -> list[Sent]:
        """Sends no recorded message is: marked by hand and not read on Etsy since."""
        ids = {m.message_id for m in self.messages()}
        linked = {m.sent for m in self.messages() if m.sent is not None}
        return [s for s in self.sends() if s.id not in linked and s.message_id not in ids]

    def send_matching(self, text: str) -> Sent | None:
        """The oldest hand-marked send no message is yet, whose drafted words ``text`` is."""
        marked = (s for s in self.unmatched_sends() if s.message_id is None and s.text)
        return next((s for s in marked if s.text and alike(text, s.text)), None)

    def sent_since(self, kind: SentKind, since: datetime) -> bool:
        """The app recorded a send of ``kind`` at or after ``since`` (its own clock: Etsy's shown
        send time may be rounded)."""
        return any(s.kind == kind and s.recorded_at >= since for s in self.sends())

    def custom_readings(self) -> list[CustomRead]:
        return [e for e in self.entries if isinstance(e, CustomRead)]

    def custom_reading(self, message_id: str) -> CustomRead | None:
        """The latest custom reading naming the message."""
        found = [r for r in self.custom_readings() if message_id in r.messages]
        return found[-1] if found else None

    def follow_up_reading(self, message_id: str) -> FollowUpRead | None:
        found = [
            e for e in self.entries if isinstance(e, FollowUpRead) and message_id in e.messages
        ]
        return found[-1] if found else None

    @property
    def redacted(self) -> bool:
        return any(isinstance(e, Redacted) for e in self.entries)
