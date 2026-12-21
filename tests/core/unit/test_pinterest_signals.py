"""``core/pinterest/signals.py``: the shop's active listings' Etsy signals cached from the daily
fetch, and units sold in 90 days from the orders, mapped to workspace listings through each
lockfile's Etsy id (technical design, *Signals*)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.orders.model import Item, Order
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.pinterest.signals import (
    ListingSignals,
    listing_signals,
    refresh_signals,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, copy_listing
from tests.support.listings import applied

SHOP_ID = 67961328
NOW = datetime(2026, 12, 26, 14, 0, tzinfo=UTC)
HIKE, MOSS, FERN = 4630158848, 4630158849, 4630158850


def _order(receipt: int, days_ago: float, *items: tuple[int, int]) -> Order:
    return Order(
        receipt=receipt,
        ordered_at=NOW - timedelta(days=days_ago),
        items=[
            Item(transaction_id=receipt * 10 + n, listing_id=listing_id, quantity=quantity)
            for n, (listing_id, quantity) in enumerate(items)
        ],
    )


def _shop(*ids: int) -> FakeEtsyMarketClient:
    client = FakeEtsyMarketClient()
    for n, listing_id in enumerate(ids):
        client.seed_listing(
            market_listing(
                listing_id,
                shop_id=SHOP_ID,
                views=100 + n,
                num_favorers=10 + n,
                original_creation_timestamp=1_796_000_000 + n,
            )
        )
    client.seed_listing(market_listing(9999, shop_id=SHOP_ID + 1))
    return client


def test_the_fetch_keeps_each_active_listing_s_signals(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)

    count = refresh_signals(workspace, _shop(HIKE, MOSS), SHOP_ID, now=NOW)

    assert count == 2
    assert listing_signals(workspace, now=NOW)[FIXTURE_LISTING] == ListingSignals(
        etsy_id=HIKE,
        active=True,
        created_at=datetime.fromtimestamp(1_796_000_000, tz=UTC),
        views=100,
        favourites=10,
        units_sold=0,
    )


def test_a_listing_gone_from_the_next_fetch_is_no_longer_active(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    refresh_signals(workspace, _shop(HIKE, MOSS), SHOP_ID, now=NOW)

    refresh_signals(workspace, _shop(MOSS), SHOP_ID, now=NOW + timedelta(days=1))

    signals = listing_signals(workspace, now=NOW)[FIXTURE_LISTING]
    assert signals.active is False
    assert signals.etsy_id == HIKE


def test_units_sold_count_quantities_in_the_last_90_days(workspace_root: Path) -> None:
    copy_listing(workspace_root, "moss")
    copy_listing(workspace_root, "fern")
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    applied(workspace, "moss", etsy_listing_id=MOSS)
    orders = OrderStore(workspace)
    orders.save(_order(1, 10, (HIKE, 3), (MOSS, 1)))
    orders.save(_order(2, 89, (HIKE, 1)))
    orders.save(_order(3, 91, (HIKE, 5), (MOSS, 2)))
    orders.save(_order(4, 5, (FERN, 2)))

    signals = listing_signals(workspace, now=NOW)

    assert signals[FIXTURE_LISTING].units_sold == 4
    assert signals["moss"].units_sold == 1
    # No lockfile: never deployed, so no Etsy id to count its sales by.
    assert signals["fern"] == ListingSignals(etsy_id=None, active=False)


def test_a_cancelled_order_sells_nothing(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    cancelled = _order(1, 3, (HIKE, 2)).model_copy(update={"cancelled_at": NOW})
    OrderStore(workspace).save(cancelled)

    assert listing_signals(workspace, now=NOW)[FIXTURE_LISTING].units_sold == 0
