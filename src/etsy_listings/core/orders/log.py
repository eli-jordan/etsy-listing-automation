"""One order's event log, asked: what the order's jobs, its page and the extension's panel
want to know of ``order_events`` in ``state.db``, read through the typed variants in ``events``.
What the buyer and the seller said is the receipt's conversation's (``core/conversations``)."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.orders.events import (
    AgentRunStep,
    AttachmentSaved,
    Drafted,
    EventBody,
    StatusChanged,
    Warned,
)
from etsy_listings.core.orders.model import Event, Status

_DRAFT_HOLDS: Final[dict[BuyerMessageKind, frozenset[Status]]] = {
    "reminder": frozenset({"silent"}),
    "printing-notice": frozenset({"approved", "finishing", "on_hold_in_printify", "in_production"}),
}
"""Where a drafted message still fits: a reminder after the buyer replied, or a printing
notice once the shirt shipped, would tell the buyer something no longer true."""


@dataclass(frozen=True)
class Logged[B: EventBody]:
    event: Event
    body: B


class OrderLog:
    """The events of one order, oldest first, each read once."""

    def __init__(self, events: Sequence[Event]) -> None:
        self.events: tuple[Event, ...] = tuple(events)
        self._bodies: tuple[EventBody, ...] = tuple(e.body for e in self.events)

    def __iter__(self) -> Iterator[Logged[EventBody]]:
        return (Logged(e, b) for e, b in zip(self.events, self._bodies, strict=True))

    def of[B: EventBody](self, variant: type[B]) -> list[Logged[B]]:
        """Every line that reads as ``variant``, oldest first."""
        return [
            Logged(e, b)
            for e, b in zip(self.events, self._bodies, strict=True)
            if isinstance(b, variant)
        ]

    def pending_draft(self, status: Status, conversation: Conversation) -> Drafted | None:
        """The latest message the deadlines job drafted, while ``status`` still fits it and the
        app hasn't recorded the seller sending that kind since it was drafted."""
        drafts = self.of(Drafted)
        if not drafts:
            return None
        latest = drafts[-1]
        if status not in _DRAFT_HOLDS.get(latest.body.drafted, frozenset()):
            return None
        if conversation.sent_since(latest.body.drafted, latest.event.at):
            return None
        return latest.body

    def saved_attachments(self) -> set[tuple[str, str]]:
        saved = [(a.body.message, a.body.attachment) for a in self.of(AttachmentSaved)]
        return {(m, url) for m, url in saved if m is not None and url is not None}

    def last_moved_to(self, status: Status) -> datetime | None:
        """When the order last moved to ``status``."""
        moves = [s.event.at for s in self.of(StatusChanged) if s.body.to == status]
        return moves[-1] if moves else None

    def warned(self, title: str) -> bool:
        return any(w.body.title == title for w in self.of(Warned))

    def ended_runs(self) -> set[str]:
        """Runs whose end is on the timeline; a session's entry marks its start instead."""
        return {r.body.run for r in self.of(AgentRunStep) if r.body.outcome != "interactive"}
