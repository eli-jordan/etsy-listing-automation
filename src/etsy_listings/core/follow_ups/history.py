"""A follow-up's timeline, oldest first, as a regular order's page shows it: the order, its
parcel, each message, the buyer's replies and review (order follow-ups spec, *Order page*)."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal

from etsy_listings.core.config.follow_ups import FOLLOW_UP_KINDS, FOLLOW_UP_TITLES
from etsy_listings.core.follow_ups.model import FollowUp, Item, Reply

Who = Literal["buyer", "you", "app"]

_READINGS: Final = {
    "happy": "Reads as happy",
    "unhappy": "Reads as not happy",
    "question": "Reads as a question",
    "unclear": "Reads as unclear",
}


@dataclass(frozen=True)
class HistoryEntry:
    at: datetime
    who: Who
    title: str
    detail: str | None = None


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
    for kind in FOLLOW_UP_KINDS:
        sent = f.message(kind).sent_at
        if sent is not None:
            yield HistoryEntry(sent, "you", f"{FOLLOW_UP_TITLES[kind]} message sent")


def _reply(reply: Reply) -> HistoryEntry:
    detail = _READINGS[reply.reading] if reply.reading else None
    if detail and reply.note:
        detail = f"{detail}: {reply.note}"
    return HistoryEntry(reply.at, "buyer", f"“{reply.text}”", detail)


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
