"""What an order's fields say happened to it outside its custom part, as the log lines that record
it (ADR-0070, *Consequences*; order follow-ups spec, *Order page*): the order, its parcel, its
delivery, the seller choosing to ask for a review early once that request went out, the review
and a cancellation. ``OrderStore`` writes each one once, when a save first makes it true, so
every order's timeline reads its facts from its log.

A custom order's own log has its order, its shipment and its cancellation already (the intake's
*Order placed*, the shipment's tracking note, the cancelled status), so those three are not
written for it twice."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from typing import Final

from etsy_listings.core.orders.events import Fact, FollowUpFact
from etsy_listings.core.orders.model import Event, FollowUpPart, Item, Order

_IN_A_CUSTOM_LOG: Final[frozenset[Fact]] = frozenset({"ordered", "shipped", "cancelled"})

PREFIX: Final = "follow-up-"
"""A fact's line is ``follow-up-<fact>``: one per order, so a fact found logged is never
written again, and the timeline entry keeps the id the order page knew it by."""


def fact_id(fact: Fact) -> str:
    return f"{PREFIX}{fact}"


def facts(order: Order) -> list[Event]:
    """Every fact the order's fields hold now, each as the line that records it."""
    found = [
        _event(fact, at, title, detail)
        for fact, at, title, detail in _from_fields(order)
        if order.custom is None or fact not in _IN_A_CUSTOM_LOG
    ]
    return sorted(found, key=lambda e: e.at)


def _event(fact: Fact, at: datetime, title: str, detail: str | None) -> Event:
    body = FollowUpFact(fact=fact, title=title, detail=detail)
    return Event(id=fact_id(fact), at=at, kind=body.kind, payload=body.payload())


_Found = tuple[Fact, datetime, str, str | None]


def _from_fields(order: Order) -> Iterator[_Found]:
    yield "ordered", order.ordered_at, "Ordered", _items(order.items)
    if (change := order.ship_by_change) is not None:
        day = f"{change.to.astimezone():%b} {change.to.astimezone().day}"
        yield "ship_by_moved", change.at, f"Ship-by date moved to {day} on Etsy", None
    yield from _parcel(order)
    yield from _follow_up(order.follow_up)
    if order.cancelled_at is not None:
        yield "cancelled", order.cancelled_at, "Cancelled on Etsy", None


def _parcel(order: Order) -> Iterator[_Found]:
    if order.shipped_at is not None:
        parcel = order.parcels[-1] if order.parcels else None
        carrier = parcel.carrier if parcel else ""
        title = f"Shipped with {carrier}" if carrier else "Shipped"
        yield "shipped", order.shipped_at, title, parcel.number if parcel else None
    if order.delivered_at is not None:
        yield "delivered", order.delivered_at, "Delivered", "Printify reported it delivered"


def _follow_up(part: FollowUpPart) -> Iterator[_Found]:
    chose = part.review_request_queued_at
    sent = part.messages.get("review-request")
    if chose is not None and sent is not None and sent.sent_at is not None:
        yield "review_chosen", chose, "You chose to ask for a review before the buyer replied", None
    if (review := part.review) is not None:
        yield "review", review.at, f"Left a review {'★' * review.rating}", review.text


def _items(items: list[Item]) -> str | None:
    parts = [_item(i) for i in items]
    return ", ".join(p for p in parts if p) or None


def _item(item: Item) -> str:
    many = f"×{item.quantity}" if item.quantity > 1 else None
    return " · ".join(p for p in (item.variant, many) if p)
