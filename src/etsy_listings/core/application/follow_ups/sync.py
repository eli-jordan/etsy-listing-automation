"""The follow-ups sync, run hourly by the ``follow_ups`` job and by **Check now**: Printify
reports held orders and deliveries, Etsy reports reviews. Printify's delivery is learned here
only: it sets the order's ``delivered_at``, which closes a shipped custom part (plan PR 4b).
The receipts job takes every paid receipt in as an order first (``orders/intake.py``, ADR-0070
*One intake*), with the receipt's own facts ``orders/receipt_fields.py`` keeps: items, ship-by,
shipment, parcels and cancellation.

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

import httpx
from pydantic import BaseModel

from etsy_listings.core.application.orders.receipt_fields import skip_late
from etsy_listings.core.application.orders.shipping import close_delivered
from etsy_listings.core.clients.etsy.market import EtsyMarketClient
from etsy_listings.core.clients.etsy.reviews import EtsyReviewClient, ShopReview
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.clients.printify import PrintifyApiError, PrintifyOrderClient
from etsy_listings.core.clients.printify.orders import printify_time
from etsy_listings.core.config.follow_ups import (
    DELIVERED_TOO_LATE,
    DELIVERY_WAIT,
)
from etsy_listings.core.follow_ups.model import (
    FollowUp,
    Parcel,
    Review,
    on_follow_up,
)
from etsy_listings.core.orders.model import Order, PrintifyShip
from etsy_listings.core.orders.presentation import printify_order_url
from etsy_listings.core.orders.ship_by import needs_fixing
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.sqlite import KV_FOLLOW_UPS_SYNC
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

REVIEW_LOOKBACK: Final = timedelta(days=120)
"""Etsy takes reviews for 100 days after delivery; an order older than this has its review
or never will."""
_PRINTIFY_LEEWAY: Final = timedelta(days=2)


@dataclass(frozen=True)
class SyncSources:
    orders: PrintifyOrderClient
    reviews: EtsyReviewClient
    listing_client: Callable[[Workspace], EtsyMarketClient | None] | None = None


class SyncState(BaseModel):
    synced_at: datetime | None = None
    error: str | None = None
    """What the last sync couldn't do, if anything."""
    listing_images: dict[int, str] = {}


_SYNC_STORE = KvStore(KV_FOLLOW_UPS_SYNC, SyncState)


def sync_state(workspace: Workspace) -> SyncState:
    return _SYNC_STORE.read(workspace, SyncState())


def sync_follow_ups(workspace: Workspace, sources: SyncSources, *, now: datetime) -> SyncState:
    state = sync_state(workspace)
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        return _record(workspace, state, now, ["No Etsy shop is set up yet."])
    store = OrderStore(workspace)
    errors: list[str] = []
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
    _SYNC_STORE.write(workspace, recorded, updated_at=now)
    return recorded


def _follow_ups(store: OrderStore) -> list[FollowUp]:
    return [FollowUp.of(order) for order in store.all()]


# ---------------------------------------------------------------------------
# Listing images
def _listing_images(
    store: OrderStore,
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


def _epoch(stamp: int | None) -> datetime | None:
    return datetime.fromtimestamp(stamp, UTC) if stamp else None


# ---------------------------------------------------------------------------
# Printify orders


def _sync_printify(
    workspace: Workspace, store: OrderStore, orders: PrintifyOrderClient, now: datetime
) -> None:
    waiting = [
        f
        for f in _follow_ups(store)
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
        found = by_receipt.get(f.receipt, [])
        if found:
            _identify(store, f.receipt, found)
        _update_from_printify(store, f, found, now=now)
    _ship_dates(store, orders, shop_id, {f.receipt: by_receipt.get(f.receipt, []) for f in waiting})


def _ship_dates(
    store: OrderStore,
    orders: PrintifyOrderClient,
    shop_id: int,
    found: dict[int, list[PrintifyOrder]],
) -> None:
    """What Printify expects of each order not yet shipped. The list leaves the estimates out, so
    each is read on its own; one that fails doesn't stop the others."""
    failed: list[str] = []
    for receipt, listed in found.items():
        if store.require(receipt).shipped_at is not None:
            continue
        try:
            read = [orders.get_order(shop_id, o.id) or o for o in listed]
        except (PrintifyApiError, httpx.TransportError) as exc:
            failed.append(f"#{receipt} ({exc})")
            continue
        ship = printify_ship(read)
        store.update(receipt, partial(_expects, ship=ship))
    if failed:
        raise RuntimeError(f"no ship date read for {', '.join(failed)}")


def _expects(order: Order, *, ship: PrintifyShip) -> Order:
    return order.model_copy(update={"printify_ship": ship})


def printify_ship(orders: list[PrintifyOrder]) -> PrintifyShip:
    """The order furthest behind speaks for a receipt whose items print at several providers."""
    behind = [o for o in orders if o.status != "fulfilled"]
    if not orders or not behind:
        return PrintifyShip(status="fulfilled" if orders else None)
    items = [i for o in behind for i in o.line_items if i.fulfilled_at is None]
    dates = [printify_time(i.estimated_ship_at) for i in items]
    known = [d for d in dates if d is not None]
    return PrintifyShip(
        status=next((o.status for o in behind if needs_fixing(o.status)), behind[0].status),
        ships_at=max(known) if known and len(known) == len(dates) else None,
    )


def _identify(store: OrderStore, receipt: int, orders: list[PrintifyOrder]) -> None:
    """A regular order's Printify order, as Printify synced it from Etsy: the first it made,
    kept once known. A custom order's is its own create's (``orders/printify_orders.py``)."""
    first = min(orders, key=lambda o: o.created_at or "")

    def ids(order: Order) -> Order:
        if order.custom is not None or order.printify_order_id is not None:
            return order
        update = {"printify_order_id": first.id, "printify_order_label": first.app_order_id}
        return order.model_copy(update=update)

    store.update(receipt, ids)


def _update_from_printify(
    store: OrderStore, f: FollowUp, orders: list[PrintifyOrder], *, now: datetime
) -> None:
    if f.shipped_at is not None:
        if orders:
            _delivery(store, f.receipt, orders, now)
        return
    held = next((o for o in orders if o.status == "on-hold" and not o.sent_to_production_at), None)
    url = printify_order_url(held.app_order_id) if held is not None else None
    if f.printify_approval_url != url:
        store.update(
            f.receipt, lambda current: current.model_copy(update={"printify_approval_url": url})
        )


def _delivery(store: OrderStore, receipt: int, orders: list[PrintifyOrder], now: datetime) -> None:
    found = store.update(receipt, on_follow_up(partial(_delivered, orders=orders, now=now)))
    if found.delivered_at is not None:
        close_delivered(store, receipt, at=now)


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
    return skip_late(f, "delivered", delivered_at, DELIVERED_TOO_LATE, now)


def _with_printify_urls(parcels: list[Parcel], orders: list[PrintifyOrder]) -> list[Parcel]:
    """Printify's tracking page for a parcel whose carrier has none the app knows."""
    urls = {s.number: s.url for order in orders for s in order.shipments if s.url}
    return [
        p if p.url or p.number not in urls else p.model_copy(update={"url": urls[p.number]})
        for p in parcels
    ]


# ---------------------------------------------------------------------------
# Reviews


def _reviews(store: OrderStore, reviews: EtsyReviewClient, shop_id: int, now: datetime) -> None:
    open_ = [f for f in _follow_ups(store) if _may_review(f, now)]
    if not open_:
        return
    since = int(min(f.ordered_at for f in open_).timestamp())
    by_transaction = {r.transaction_id: r for r in reviews.reviews_since(shop_id, since)}
    for f in open_:
        found = next((by_transaction[t] for t in f.transaction_ids if t in by_transaction), None)
        if found is not None:
            store.update(f.receipt, on_follow_up(partial(_reviewed, review=found, now=now)))


def _may_review(f: FollowUp, now: datetime) -> bool:
    return f.review is None and f.cancelled_at is None and now - f.ordered_at <= REVIEW_LOOKBACK


def _reviewed(f: FollowUp, *, review: ShopReview, now: datetime) -> FollowUp:
    at = _epoch(review.created_timestamp) or now
    text = (review.review or "").strip() or None
    rating = min(max(review.rating, 1), 5)
    return f.model_copy(update={"review": Review(rating=rating, text=text, at=at)})
