"""The follow-ups sync, run hourly by the ``follow_ups`` job and by **Check now**: every paid
Etsy receipt becomes a follow-up. Etsy reports shipments and reviews. Printify reports held
orders and deliveries.

Every step only fills in what it learns, so running twice, or stopping halfway, changes
nothing a third run wouldn't. A step that fails is recorded and the others still run.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Final

from pydantic import BaseModel, ValidationError

from etsy_listings.core.clients.etsy.market import EtsyMarketClient
from etsy_listings.core.clients.etsy.receipts import EtsyReceiptClient, Receipt, Transaction
from etsy_listings.core.clients.etsy.reviews import EtsyReviewClient, ShopReview
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.clients.printify import PrintifyOrderClient
from etsy_listings.core.config.follow_ups import (
    DELIVERED_TOO_LATE,
    DELIVERY_WAIT,
    SHIPPED_TOO_LATE,
    FollowUpKind,
)
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.follow_ups.model import FollowUp, Item, Parcel, Review, SentOrSkipped
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders.presentation import printify_order_url
from etsy_listings.core.orders.store import UnreadableOrderError
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

FIRST_LOOKBACK: Final = timedelta(days=30)
"""The first sync reads a month of receipts. Orders that shipped or arrived long ago are
recorded with their messages skipped as too late, so nobody gets a stale message."""
_OVERLAP: Final = timedelta(hours=1)
REVIEW_LOOKBACK: Final = timedelta(days=120)
"""Etsy takes reviews for 100 days after delivery; an order older than this has its review
or never will."""
_PRINTIFY_LEEWAY: Final = timedelta(days=2)


@dataclass(frozen=True)
class SyncSources:
    receipts: EtsyReceiptClient
    orders: PrintifyOrderClient
    reviews: EtsyReviewClient
    listing_client: Callable[[Workspace], EtsyMarketClient | None] | None = None


class SyncState(BaseModel):
    read_at: datetime | None = None
    """When the last sync that read every receipt started: the next one reads from an hour
    before it."""
    synced_at: datetime | None = None
    error: str | None = None
    """What the last sync couldn't do, if anything."""
    listing_images: dict[int, str] = {}


def sync_state(workspace: Workspace) -> SyncState:
    try:
        return SyncState.model_validate_json(read_bytes_retrying(workspace.follow_ups_sync_file()))
    except (OSError, ValidationError):
        return SyncState()


def sync_follow_ups(workspace: Workspace, sources: SyncSources, *, now: datetime) -> SyncState:
    state = sync_state(workspace)
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        return _record(workspace, state, now, ["No Etsy shop is set up yet."])
    store = FollowUpStore(workspace)
    errors: list[str] = []
    since = state.read_at - _OVERLAP if state.read_at else now - FIRST_LOOKBACK
    take_in = partial(_take_in, store, sources.receipts, shop_id, since=since, now=now)
    if _step(errors, "Etsy orders", take_in):
        state = state.model_copy(update={"read_at": now})
    _step(errors, "Printify orders", lambda: _sync_printify(workspace, store, sources.orders, now))
    _step(errors, "Etsy reviews", lambda: _reviews(store, sources.reviews, shop_id, now))
    if sources.listing_client is not None:
        read_images = partial(_listing_images, store, sources.listing_client, state.listing_images)
        if (images := _step(errors, "Etsy listing images", read_images)) is not None:
            state = state.model_copy(update={"listing_images": images})
    return _record(workspace, state, now, errors)


def _step[T](errors: list[str], name: str, run: Callable[[], T]) -> T | None:
    try:
        return run()
    except Exception as exc:
        logger.exception("follow-ups sync: %s failed", name)
        errors.append(f"{name}: {exc or type(exc).__name__}")
        return None


def _record(workspace: Workspace, state: SyncState, now: datetime, errors: list[str]) -> SyncState:
    recorded = state.model_copy(update={"synced_at": now, "error": "; ".join(errors) or None})
    write_json_atomic(workspace.follow_ups_sync_file(), recorded.model_dump(mode="json"))
    return recorded


# ---------------------------------------------------------------------------
# Receipts


def _take_in(
    store: FollowUpStore,
    receipts: EtsyReceiptClient,
    shop_id: int,
    *,
    since: datetime,
    now: datetime,
) -> bool:
    listings: dict[int, str] | None = None
    for receipt in receipts.receipts_changed_since(shop_id, int(since.timestamp())):
        if not receipt.is_paid and not receipt.is_cancelled:
            continue
        listings = listings if listings is not None else listing_names_by_id(store.workspace)
        try:
            store.upsert(
                receipt.receipt_id,
                create=partial(_new, receipt, now),
                change=partial(_from_receipt, receipt=receipt, now=now, listings=listings),
            )
        except UnreadableOrderError:
            logger.exception("follow-ups sync: receipt %s left as it is", receipt.receipt_id)
    return True


def listing_names_by_id(workspace: Workspace) -> dict[int, str]:
    """Each deployed workspace listing by its Etsy listing id."""
    found: dict[int, str] = {}
    for name in workspace.listing_names():
        etsy_id, _ = remote_ids(workspace, name)
        if etsy_id is not None:
            found[etsy_id] = name
    return found


def _listing_images(
    store: FollowUpStore,
    client_for: Callable[[Workspace], EtsyMarketClient | None],
    previous: dict[int, str],
) -> dict[int, str]:
    ids = {item.listing_id for order in store.all() for item in order.items if item.listing_id}
    images = {listing_id: url for listing_id, url in previous.items() if listing_id in ids}
    if not ids or (listings := client_for(store.workspace)) is None:
        return images
    for listing in listings.listings_by_ids(sorted(ids)):
        if url := listing.image_url or listing.thumbnail_url:
            images[listing.listing_id] = url
    return images


def _new(receipt: Receipt, now: datetime) -> FollowUp:
    return FollowUp(
        receipt=receipt.receipt_id,
        ordered_at=_epoch(receipt.created_timestamp) or now,
        buyer_first_name=receipt.name.split()[0] if receipt.name.strip() else None,
        buyer_user_id=receipt.buyer_user_id,
    )


def _from_receipt(
    f: FollowUp,
    *,
    receipt: Receipt,
    now: datetime,
    listings: dict[int, str],
) -> FollowUp:
    items = [
        Item(
            transaction_id=t.transaction_id,
            listing_id=t.listing_id,
            listing=listings.get(t.listing_id) if t.listing_id is not None else None,
            title=t.title,
            variant=_variant(t),
            quantity=t.quantity,
        )
        for t in receipt.transactions
    ]
    update: dict[str, object] = {"items": items or f.items}
    ship_by = min((s for t in receipt.transactions if (s := t.expected_ship_date)), default=None)
    if ship_by is not None:
        update["ship_by"] = _epoch(ship_by)
    if receipt.is_cancelled and f.cancelled_at is None:
        update["cancelled_at"] = now
        update["printify_approval_url"] = None
    update["parcels"] = _parcels(f.parcels, receipt)
    found = f.model_copy(update=update)
    if receipt.is_shipped and f.shipped_at is None:
        shipped_at = _shipped_at(receipt) or now
        found = found.model_copy(update={"shipped_at": shipped_at, "printify_approval_url": None})
        found = _late(found, "shipped", shipped_at, SHIPPED_TOO_LATE, now)
    return found


def _variant(t: Transaction) -> str | None:
    """Size and colour as Etsy shows them; personalization answers stay with custom orders."""
    chosen = [v.formatted_value for v in t.variations if not v.is_personalization]
    return " · ".join(v for v in chosen if v) or None


def _parcels(known: list[Parcel], receipt: Receipt) -> list[Parcel]:
    parcels = list(known)
    numbers = {p.number for p in parcels}
    for shipment in receipt.shipments:
        number = (shipment.tracking_code or "").strip()
        if not number or number in numbers:
            continue
        carrier = (shipment.carrier_name or "").strip()
        parcels.append(
            Parcel(number=number, carrier=carrier, url=carrier_tracking_url(carrier, number))
        )
        numbers.add(number)
    return parcels


def _shipped_at(receipt: Receipt) -> datetime | None:
    stamps = [s.shipment_notification_timestamp for s in receipt.shipments]
    first = min((stamp for stamp in stamps if stamp), default=None)
    return _epoch(first) or _epoch(receipt.updated_timestamp)


def _late(
    f: FollowUp, kind: FollowUpKind, at: datetime, limit: timedelta, now: datetime
) -> FollowUp:
    """The app learned of the shipment or delivery too late for ``kind`` to make sense."""
    if now - at <= limit or f.message(kind).settled:
        return f
    return f.with_message(kind, SentOrSkipped(skipped="late"))


def _epoch(stamp: int | None) -> datetime | None:
    return datetime.fromtimestamp(stamp, UTC) if stamp else None


# ---------------------------------------------------------------------------
# Printify orders


def _sync_printify(
    workspace: Workspace, store: FollowUpStore, orders: PrintifyOrderClient, now: datetime
) -> None:
    waiting = [
        f
        for f in store.all()
        if f.delivered_at is None
        and f.cancelled_at is None
        and (f.shipped_at is None or now - f.shipped_at <= DELIVERY_WAIT)
    ]
    shop_id = workspace.defaults.printify.shop_id
    if not waiting or shop_id is None:
        return
    since = min(f.ordered_at for f in waiting) - _PRINTIFY_LEEWAY
    by_receipt = _by_receipt(orders.orders_since(shop_id, since))
    for f in waiting:
        _update_from_printify(store, f, by_receipt.get(f.receipt, []), now=now)


def _update_from_printify(
    store: FollowUpStore, f: FollowUp, orders: list[PrintifyOrder], *, now: datetime
) -> None:
    if f.shipped_at is not None:
        if orders:
            store.update(f.receipt, partial(_delivered, orders=orders, now=now))
        return
    held = next((o for o in orders if o.status == "on-hold" and not o.sent_to_production_at), None)
    url = printify_order_url(held.app_order_id) if held is not None else None
    if f.printify_approval_url != url:
        store.update(
            f.receipt, lambda current: current.model_copy(update={"printify_approval_url": url})
        )


def _by_receipt(orders: Iterable[PrintifyOrder]) -> dict[int, list[PrintifyOrder]]:
    """A receipt whose items print at different providers has a Printify order for each."""
    found: dict[int, list[PrintifyOrder]] = {}
    for order in orders:
        external = order.external_id or ""
        if external.isdigit() and order.status != "canceled":
            found.setdefault(int(external), []).append(order)
    return found


def _delivered(f: FollowUp, *, orders: list[PrintifyOrder], now: datetime) -> FollowUp:
    f = f.model_copy(update={"parcels": _with_printify_urls(f.parcels, orders)})
    stamps = [order.delivered_at for order in orders]
    if f.delivered_at is not None or not stamps or any(s is None for s in stamps):
        return f
    delivered_at = max(s for s in stamps if s is not None)
    f = f.model_copy(update={"delivered_at": delivered_at})
    return _late(f, "delivered", delivered_at, DELIVERED_TOO_LATE, now)


def _with_printify_urls(parcels: list[Parcel], orders: list[PrintifyOrder]) -> list[Parcel]:
    """Printify's tracking page for a parcel whose carrier has none the app knows."""
    urls = {s.number: s.url for order in orders for s in order.shipments if s.url}
    return [
        p if p.url or p.number not in urls else p.model_copy(update={"url": urls[p.number]})
        for p in parcels
    ]


# ---------------------------------------------------------------------------
# Reviews


def _reviews(store: FollowUpStore, reviews: EtsyReviewClient, shop_id: int, now: datetime) -> None:
    open_ = [f for f in store.all() if _may_review(f, now)]
    if not open_:
        return
    since = int(min(f.ordered_at for f in open_).timestamp())
    by_transaction = {r.transaction_id: r for r in reviews.reviews_since(shop_id, since)}
    for f in open_:
        found = next((by_transaction[t] for t in f.transaction_ids if t in by_transaction), None)
        if found is not None:
            store.update(f.receipt, partial(_reviewed, review=found, now=now))


def _may_review(f: FollowUp, now: datetime) -> bool:
    return f.review is None and f.cancelled_at is None and now - f.ordered_at <= REVIEW_LOOKBACK


def _reviewed(f: FollowUp, *, review: ShopReview, now: datetime) -> FollowUp:
    at = _epoch(review.created_timestamp) or now
    text = (review.review or "").strip() or None
    rating = min(max(review.rating, 1), 5)
    return f.model_copy(update={"review": Review(rating=rating, text=text, at=at)})
