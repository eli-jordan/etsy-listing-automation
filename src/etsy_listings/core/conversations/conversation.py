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
)

SAME_MESSAGE: Final = 0.85
"""How close a seller message must be to a drafted one, words and spacing normalised, to be
taken for it: the seller may touch the text up before sending."""


def normalised(text: str) -> str:
    return " ".join(text.split()).casefold()


def alike(said: str, drafted: str) -> bool:
    return SequenceMatcher(None, normalised(said), normalised(drafted)).ratio() >= SAME_MESSAGE


class Conversation:
    """The entries, oldest first."""

    def __init__(self, entries: Sequence[Entry] = ()) -> None:
        self.entries: tuple[Entry, ...] = tuple(entries)

    def messages(self) -> list[Message]:
        return [e for e in self.entries if isinstance(e, Message)]

    def sends(self) -> list[Sent]:
        return [e for e in self.entries if isinstance(e, Sent)]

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
