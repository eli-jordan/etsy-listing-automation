"""One order's event log, asked: what the order's jobs, its page and the extension's panel
want to know of ``events.jsonl``, read through the typed variants in ``events``."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.orders.events import (
    AgentRunStep,
    AttachmentSaved,
    BuyerMessage,
    Classification,
    Drafted,
    EventBody,
    ReplyRead,
    ReplyReclassified,
    SellerMessage,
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
class Reading:
    """How a buyer message reads now."""

    classification: Classification
    action: str | None
    """What the reading did to the order; ``None`` for the seller's re-run, whose note is its
    own timeline line."""
    by_seller: bool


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

    def known_message_ids(self) -> set[str]:
        """Etsy's ids of the messages on the order, either way: each is recorded once."""
        ids = [b.message_id for b in self._bodies if isinstance(b, BuyerMessage | SellerMessage)]
        return {i for i in ids if i is not None}

    def buyer_message(self, event_id: str) -> Logged[BuyerMessage] | None:
        return next((m for m in self.of(BuyerMessage) if m.event.id == event_id), None)

    def latest_buyer_message(self) -> Logged[BuyerMessage] | None:
        messages = self.of(BuyerMessage)
        return messages[-1] if messages else None

    def buyer_spoke_last(self) -> bool:
        """The latest message on the order is the buyer's."""
        said = [b for b in self._bodies if isinstance(b, BuyerMessage | SellerMessage)]
        return bool(said) and isinstance(said[-1], BuyerMessage)

    def reading(self, message: Logged[BuyerMessage]) -> Reading | None:
        """The seller's last re-run of the message, else the classify run's reading of it, else
        the reading the message itself records."""
        readings = [r for r in self._readings() if _reads(r, message)]
        if readings:
            latest = readings[-1].body
            if isinstance(latest, ReplyReclassified):
                return Reading(latest.classification, None, by_seller=True)
            return Reading(latest.classification, latest.action or None, by_seller=False)
        recorded = message.body.classification
        if recorded is None:
            return None
        return Reading(recorded, message.body.action or None, by_seller=False)

    def change_notes(self) -> str:
        """The notes the latest change request's edit works from: what its reading kept, or, on
        an order read before readings kept them, the buyer's own words."""
        readings = self._readings()
        latest = readings[-1] if readings else None
        if latest is None or latest.body.classification != "changes":
            return ""
        if latest.body.change_notes is not None:
            return latest.body.change_notes
        read = [m.body.text for m in self.of(BuyerMessage) if _reads(latest, m)]
        return "\n\n".join(read).strip()

    def pending_draft(self, status: Status) -> Drafted | None:
        """The latest message the deadlines job drafted, while ``status`` still fits it and the
        seller hasn't sent that kind after it in the log (Etsy's shown send time may be
        rounded, so log order decides)."""
        drafts = [n for n, b in enumerate(self._bodies) if isinstance(b, Drafted)]
        if not drafts:
            return None
        latest = self._bodies[drafts[-1]]
        assert isinstance(latest, Drafted)
        if status not in _DRAFT_HOLDS.get(latest.drafted, frozenset()):
            return None
        later = self._bodies[drafts[-1] + 1 :]
        sent = any(isinstance(b, SellerMessage) and b.message == latest.drafted for b in later)
        return None if sent else latest

    def missing_attachments(self) -> list[tuple[str, str]]:
        """``(message id, url)`` of each attachment a buyer message names that isn't saved
        yet."""
        saved = self.saved_attachments()
        return [
            (str(m.body.message_id), url)
            for m in self.of(BuyerMessage)
            for url in m.body.attachments
            if (str(m.body.message_id), url) not in saved
        ]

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

    def _readings(self) -> list[Logged[ReplyRead | ReplyReclassified]]:
        return [
            Logged(e, b)
            for e, b in zip(self.events, self._bodies, strict=True)
            if isinstance(b, ReplyRead | ReplyReclassified)
        ]


def _reads(reading: Logged[ReplyRead | ReplyReclassified], message: Logged[BuyerMessage]) -> bool:
    if isinstance(reading.body, ReplyReclassified):
        return reading.body.reclassified == message.event.id
    etsy_id = message.body.message_id
    return etsy_id is not None and etsy_id in reading.body.classified
