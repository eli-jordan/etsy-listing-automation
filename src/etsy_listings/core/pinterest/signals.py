"""What the shortlist ranks listings by (technical design, *Signals*): units sold in 90 days
from the ``orders`` table, and Etsy's creation date, views and favourites from the daily fetch
cached in ``cache.db``'s ``pinterest_signals``. A workspace listing is matched to Etsy through
its lockfile's Etsy listing id."""

from __future__ import annotations

import sqlite3
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.clients.etsy.market import EtsyMarketClient
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.orders.model import Order
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace

SALES_WINDOW: Final = timedelta(days=90)


@dataclass(frozen=True)
class _EtsySignal:
    created_at: int | None
    views: int
    favourites: int


@dataclass(frozen=True)
class ListingSignals:
    etsy_id: int | None
    """``None`` for a listing never deployed."""
    active: bool
    """In the last fetch of the shop's active listings."""
    created_at: datetime | None = None
    views: int = 0
    favourites: int = 0
    units_sold: int = 0
    """In the 90 days before ``now``."""


def refresh_signals(
    workspace: Workspace, client: EtsyMarketClient, shop_id: int, *, now: datetime
) -> int:
    """Replaces the cached signals with the shop's active listings now; a listing missing from
    the answer is no longer active. Returns how many were active."""
    found = client.shop_active_listings(shop_id)
    fetched_at = int(now.timestamp())
    rows = [
        (c.listing_id, c.original_creation_timestamp, c.views, c.num_favorers, fetched_at)
        for c in found
    ]

    def replace(conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM pinterest_signals")
        conn.executemany(
            "INSERT OR REPLACE INTO pinterest_signals "
            "(listing_id, created_at, views, favourites, fetched_at) VALUES (?, ?, ?, ?, ?)",
            rows,
        )

    cache_db(workspace).write_with_recovery(replace)
    return len(rows)


def has_signals(workspace: Workspace) -> bool:
    """Whether the cache holds a fetch; ``cache.db`` is disposable, so a build checks first."""

    def read(conn: sqlite3.Connection) -> bool:
        return conn.execute("SELECT 1 FROM pinterest_signals LIMIT 1").fetchone() is not None

    return cache_db(workspace).read_with_recovery(read)


def _cached(workspace: Workspace) -> dict[int, _EtsySignal]:
    def read(conn: sqlite3.Connection) -> dict[int, _EtsySignal]:
        rows = conn.execute(
            "SELECT listing_id, created_at, views, favourites FROM pinterest_signals"
        ).fetchall()
        return {
            int(listing_id): _EtsySignal(created_at, views or 0, favourites or 0)
            for listing_id, created_at, views, favourites in rows
        }

    return cache_db(workspace).read_with_recovery(read)


def units_sold(orders: Iterable[Order], *, now: datetime) -> Counter[int]:
    """Units per Etsy listing id over orders placed in the 90 days before ``now``; a cancelled
    order sold nothing."""
    since = now - SALES_WINDOW
    sold: Counter[int] = Counter()
    for order in orders:
        if order.cancelled_at is not None or not since <= order.ordered_at <= now:
            continue
        for item in order.items:
            if item.listing_id is not None:
                sold[item.listing_id] += item.quantity
    return sold


def listing_signals(workspace: Workspace, *, now: datetime) -> dict[str, ListingSignals]:
    """Every workspace listing's signals, by listing name."""
    cached = _cached(workspace)
    sold = units_sold(OrderStore(workspace).all(), now=now)
    found: dict[str, ListingSignals] = {}
    for name in workspace.listing_names():
        etsy_id, _product = remote_ids(workspace, name)
        if etsy_id is None:
            found[name] = ListingSignals(etsy_id=None, active=False)
            continue
        etsy = cached.get(etsy_id)
        if etsy is None:
            found[name] = ListingSignals(etsy_id, active=False, units_sold=sold[etsy_id])
            continue
        created = etsy.created_at
        found[name] = ListingSignals(
            etsy_id=etsy_id,
            active=True,
            created_at=None if created is None else datetime.fromtimestamp(created, tz=UTC),
            views=etsy.views,
            favourites=etsy.favourites,
            units_sold=sold[etsy_id],
        )
    return found
