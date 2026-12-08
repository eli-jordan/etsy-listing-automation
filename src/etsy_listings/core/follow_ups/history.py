"""What the follow-up itself knows happened to an order, oldest first: the order, its parcel, the
seller choosing to ask for a review early, once that request went out, the seller handling a
reply, the review and a cancellation (order follow-ups spec, *Order page*).
The messages either way are the conversation's; the receipt's timeline shows both."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from etsy_listings.core.follow_ups.model import FollowUp, Item

Who = Literal["buyer", "you", "app"]
Fact = Literal["ordered", "shipped", "delivered", "review_chosen", "handled", "review", "cancelled"]


@dataclass(frozen=True)
class HistoryEntry:
    fact: Fact
    at: datetime
    who: Who
    title: str
    detail: str | None = None

    @property
    def id(self) -> str:
        return f"follow-up-{self.fact}"


def history(f: FollowUp) -> list[HistoryEntry]:
    entries = [
        HistoryEntry("ordered", f.ordered_at, "buyer", "Ordered", _items(f.items)),
        *_parcel(f),
        *_endings(f),
    ]
    return sorted(entries, key=lambda e: e.at)


def _parcel(f: FollowUp) -> Iterator[HistoryEntry]:
    if f.shipped_at is not None:
        parcel = f.parcels[-1] if f.parcels else None
        carrier = parcel.carrier if parcel else ""
        title = f"Shipped with {carrier}" if carrier else "Shipped"
        yield HistoryEntry("shipped", f.shipped_at, "app", title, parcel.number if parcel else None)
    if f.delivered_at is not None:
        yield HistoryEntry(
            "delivered", f.delivered_at, "app", "Delivered", "Printify reported it delivered"
        )


def _endings(f: FollowUp) -> Iterator[HistoryEntry]:
    chose = f.review_request_queued_at
    if chose is not None and f.message("review-request").sent_at is not None:
        title = "You chose to ask for a review before the buyer replied"
        yield HistoryEntry("review_chosen", chose, "you", title)
    if f.handled_at is not None:
        yield HistoryEntry("handled", f.handled_at, "you", "Marked their reply handled")
    if f.review is not None:
        stars = "★" * f.review.rating
        yield HistoryEntry("review", f.review.at, "buyer", f"Left a review {stars}", f.review.text)
    if f.cancelled_at is not None:
        yield HistoryEntry("cancelled", f.cancelled_at, "app", "Cancelled on Etsy")


def _items(items: list[Item]) -> str | None:
    parts = [_item(i) for i in items]
    return ", ".join(p for p in parts if p) or None


def _item(item: Item) -> str:
    many = f"×{item.quantity}" if item.quantity > 1 else None
    return " · ".join(p for p in (item.variant, many) if p)
