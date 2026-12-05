"""A follow-up's timeline, oldest first, as the order page shows it: the order, its parcel,
each message as it went out, the buyer's replies with how they read, and the review (order
follow-ups spec, *Order page*)."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from etsy_listings.core.config.follow_ups import FOLLOW_UP_KINDS, FOLLOW_UP_TITLES, FollowUpKind
from etsy_listings.core.follow_ups.model import FollowUp, Item, ReadBy, Reading, Reply

Who = Literal["buyer", "you", "app"]


@dataclass(frozen=True)
class HistoryEntry:
    at: datetime
    who: Who
    title: str | None
    """What happened; ``None`` on a message shown with its words."""
    detail: str | None = None
    message: str | None = None
    """What the seller sent or the buyer wrote."""
    reading: Reading | None = None
    """How a reply to the check-in reads: only a happy one leads to a review request."""
    read_by: ReadBy | None = None
    kind: FollowUpKind | None = None
    """Which message the seller sent."""


def history(f: FollowUp) -> list[HistoryEntry]:
    entries = [
        HistoryEntry(f.ordered_at, "buyer", "Ordered", _items(f.items)),
        *_parcel(f),
        *_messages(f),
        *(_reply(reply) for reply in f.replies),
        *_endings(f),
    ]
    return sorted(entries, key=lambda e: e.at)


def _parcel(f: FollowUp) -> Iterator[HistoryEntry]:
    if f.shipped_at is not None:
        parcel = f.parcels[-1] if f.parcels else None
        carrier = parcel.carrier if parcel else ""
        title = f"Shipped with {carrier}" if carrier else "Shipped"
        yield HistoryEntry(f.shipped_at, "app", title, parcel.number if parcel else None)
    if f.delivered_at is not None:
        yield HistoryEntry(f.delivered_at, "app", "Delivered", "Printify reported it delivered")


def _messages(f: FollowUp) -> Iterator[HistoryEntry]:
    """A message sent before the app kept its words shows as sent, without them."""
    for kind in FOLLOW_UP_KINDS:
        state = f.message(kind)
        if state.sent_at is None:
            continue
        title = FOLLOW_UP_TITLES[kind]
        if state.text is None:
            yield HistoryEntry(state.sent_at, "you", f"{title} message sent", kind=kind)
        else:
            yield HistoryEntry(state.sent_at, "you", None, message=state.text, kind=kind)


def _reply(reply: Reply) -> HistoryEntry:
    return HistoryEntry(
        reply.at,
        "buyer",
        None,
        reply.note,
        message=reply.text,
        reading=reply.reading,
        read_by=reply.read_by,
    )


def _endings(f: FollowUp) -> Iterator[HistoryEntry]:
    if f.handled_at is not None:
        yield HistoryEntry(f.handled_at, "you", "Marked their reply handled")
    if f.review is not None:
        stars = "★" * f.review.rating
        yield HistoryEntry(f.review.at, "buyer", f"Left a review {stars}", f.review.text)
    if f.cancelled_at is not None:
        yield HistoryEntry(f.cancelled_at, "app", "Cancelled on Etsy")


def _items(items: list[Item]) -> str | None:
    parts = [_item(i) for i in items]
    return ", ".join(p for p in parts if p) or None


def _item(item: Item) -> str:
    many = f"×{item.quantity}" if item.quantity > 1 else None
    return " · ".join(p for p in (item.variant, many) if p)
