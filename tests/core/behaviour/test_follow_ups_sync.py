"""The receipts job and the follow-ups sync against fake Etsy receipts, Printify orders and Etsy
reviews, as **Sync orders** runs them: every paid order is taken in (ADR-0070, *One intake*),
learns its shipment, delivery and review, and a sync step that fails leaves the others to run."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups.sync import (
    SyncSources,
    SyncState,
    printify_ship,
    sync_follow_ups,
    sync_state,
)
from etsy_listings.core.application.orders.intake import FIRST_LOOKBACK, take_in_receipts
from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient, FakeEtsyReviewClient
from etsy_listings.core.clients.etsy.receipts import (
    Receipt,
    ReceiptShipment,
    Transaction,
    TransactionVariation,
)
from etsy_listings.core.clients.etsy.reviews import ShopReview
from etsy_listings.core.clients.printify import PrintifyApiError
from etsy_listings.core.clients.printify.fakes import FakePrintifyOrderClient
from etsy_listings.core.clients.printify.orders import (
    Order,
    OrderLineItem,
    OrderMetadata,
    Shipment,
)
from etsy_listings.core.engine.stages.etsy_target import ETSY_LISTING_ID_KEY
from etsy_listings.core.follow_ups import SentOrSkipped
from etsy_listings.core.orders.model import CustomPart, PrintifyShip, Variant
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, a_lock, set_etsy_shop_id, set_shop_id
from tests.support.follow_ups import FollowUps

ETSY_SHOP = 67961328
PRINTIFY_SHOP = 28877318
RECEIPT = 4270000001
TRANSACTION = 5100000001
NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)


def _epoch(at: datetime) -> int:
    return int(at.timestamp())


def _receipt(
    receipt_id: int = RECEIPT, *, ordered: datetime = NOW - timedelta(days=2), **fields: object
) -> Receipt:
    defaults: dict[str, object] = {
        "receipt_id": receipt_id,
        "status": "Paid",
        "is_paid": True,
        "name": "Sam Rivera",
        "buyer_user_id": 900,
        "created_timestamp": _epoch(ordered),
        "updated_timestamp": _epoch(NOW - timedelta(minutes=5)),
        "transactions": (
            Transaction(
                transaction_id=TRANSACTION + receipt_id % 10, title="Duck Debugging Tee, Gift"
            ),
        ),
    }
    return Receipt.model_validate({**defaults, **fields})


def _shipped(
    at: datetime, number: str = "1Z999AA1", carrier: str = "UPS", **fields: object
) -> Receipt:
    shipment = ReceiptShipment(
        carrier_name=carrier, tracking_code=number, shipment_notification_timestamp=_epoch(at)
    )
    return _receipt(status="Completed", is_shipped=True, shipments=(shipment,), **fields)


def _printify(receipt_id: int, *, delivered: datetime | None, number: str = "1Z999AA1") -> Order:
    return Order(
        id=f"po-{receipt_id}",
        status="fulfilled" if delivered else "in-production",
        metadata=OrderMetadata(shop_order_id=str(receipt_id)),
        created_at="2026-12-01 10:00:00+00:00",
        shipments=(
            Shipment(
                carrier="usps",
                number=number,
                url=f"https://easyordertracking.aftership.com/{number}",
                delivered_at=f"{delivered:%Y-%m-%d %H:%M:%S}+00:00" if delivered else None,
            ),
        ),
    )


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, ETSY_SHOP)
    set_shop_id(workspace_root, PRINTIFY_SHOP)
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def receipts() -> FakeEtsyReceiptClient:
    return FakeEtsyReceiptClient()


@pytest.fixture
def orders() -> FakePrintifyOrderClient:
    return FakePrintifyOrderClient()


@pytest.fixture
def reviews() -> FakeEtsyReviewClient:
    return FakeEtsyReviewClient()


@pytest.fixture
def sources(orders: FakePrintifyOrderClient, reviews: FakeEtsyReviewClient) -> SyncSources:
    return SyncSources(orders=orders, reviews=reviews)


def _no_photos(url: str) -> bytes:
    raise AssertionError(f"no custom listing here, so no photo to fetch: {url}")


def _sync(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources, *, now: datetime
) -> SyncState:
    """The receipts job, then the follow-ups sync."""
    take_in_receipts(workspace, receipts, fetch_photo=_no_photos, now=lambda: now)
    return sync_follow_ups(workspace, sources, now=now)


def test_a_paid_order_is_followed_up(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())

    state = _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert (found.buyer_first_name, found.buyer_user_id, found.shipped_at) == ("Sam", 900, None)
    assert [(i.transaction_id, i.title) for i in found.items] == [
        (TRANSACTION + 1, "Duck Debugging Tee, Gift")
    ]
    assert (state.synced_at, state.error) == (NOW, None)


def test_messages_greet_the_buyer_by_their_etsy_account_name_not_the_ship_to_name(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_user(900, first_name="Judy")
    receipts.seed_receipt(ETSY_SHOP, _receipt(name="Monica Gift-Recipient"))

    _sync(workspace, receipts, sources, now=NOW)
    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert FollowUps(workspace).require(RECEIPT).buyer_first_name == "Judy"
    assert receipts.users_asked == [900]


def test_an_account_without_a_name_keeps_the_ship_to_name_and_is_not_asked_again(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())

    _sync(workspace, receipts, sources, now=NOW)
    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert FollowUps(workspace).require(RECEIPT).buyer_first_name == "Sam"
    assert receipts.users_asked == [900]


def test_a_refused_name_lookup_keeps_the_ship_to_name_and_is_tried_next_sync(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_user(900, first_name="Judy")
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    receipts.refuse_users = True

    state = _sync(workspace, receipts, sources, now=NOW)

    assert FollowUps(workspace).require(RECEIPT).buyer_first_name == "Sam"
    assert state.error is None
    receipts.refuse_users = False
    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))
    assert FollowUps(workspace).require(RECEIPT).buyer_first_name == "Judy"


def test_an_order_taken_in_before_names_were_looked_up_is_renamed_without_its_receipt_changing(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    receipts.refuse_users = True
    _sync(workspace, receipts, sources, now=NOW)
    receipts.refuse_users = False
    receipts.seed_user(900, first_name="Judy")

    _sync(workspace, receipts, sources, now=NOW + timedelta(days=3))

    assert FollowUps(workspace).require(RECEIPT).buyer_first_name == "Judy"


def test_items_carry_the_buyers_choices_their_listing_and_the_ship_by_date(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    a_lock(remote={ETSY_LISTING_ID_KEY: "555"}).write(workspace.lock_file(FIXTURE_LISTING))
    ship_by = NOW + timedelta(days=3)
    sold = Transaction(
        transaction_id=TRANSACTION,
        listing_id=555,
        title="Duck Debugging Tee, Gift",
        quantity=2,
        expected_ship_date=_epoch(ship_by),
        variations=(
            TransactionVariation(property_id=200, formatted_name="Color", formatted_value="Ivory"),
            TransactionVariation(
                property_id=62809790395, formatted_name="Size", formatted_value="L"
            ),
        ),
    )
    other = Transaction(transaction_id=TRANSACTION + 5, listing_id=999, title="Mug")
    receipts.seed_receipt(ETSY_SHOP, _receipt(transactions=(sold, other)))

    _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert [(i.listing, i.variant, i.quantity) for i in found.items] == [
        (FIXTURE_LISTING, "Ivory · L", 2),
        (None, None, 1),
    ]
    assert found.ship_by == ship_by.replace(microsecond=0)


def test_an_unpaid_receipt_is_left_until_it_is_paid(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt(status="Payment Processing", is_paid=False))

    _sync(workspace, receipts, sources, now=NOW)

    assert FollowUps(workspace).receipts() == []


def test_a_shipment_records_the_parcel_and_its_carriers_page(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    shipped = NOW - timedelta(hours=3)
    receipts.seed_receipt(ETSY_SHOP, _shipped(shipped))

    _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert found.shipped_at == shipped
    [parcel] = found.parcels
    assert (parcel.number, parcel.carrier, parcel.url) == (
        "1Z999AA1",
        "UPS",
        "https://www.ups.com/track?tracknum=1Z999AA1",
    )
    assert found.message("shipped") == SentOrSkipped()


def test_a_shipment_learned_of_days_late_skips_the_shipped_message(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(
        ETSY_SHOP, _shipped(NOW - timedelta(days=5), ordered=NOW - timedelta(days=8))
    )

    _sync(workspace, receipts, sources, now=NOW)

    assert FollowUps(workspace).require(RECEIPT).message("shipped").skipped == "late"


def test_printify_reports_the_delivery_and_a_tracking_page_etsy_lacks(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _shipped(NOW - timedelta(days=2), carrier="other"))
    delivered = NOW - timedelta(hours=6)
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=delivered))

    _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert found.delivered_at == delivered
    assert found.parcels[0].url == "https://easyordertracking.aftership.com/1Z999AA1"
    assert found.message("delivered") == SentOrSkipped()


def test_a_parcel_still_on_its_way_is_not_delivered(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _shipped(NOW - timedelta(days=1)))
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=None))

    _sync(workspace, receipts, sources, now=NOW)

    assert FollowUps(workspace).require(RECEIPT).delivered_at is None


def test_a_receipt_split_across_printify_orders_is_delivered_when_both_are(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _shipped(NOW - timedelta(days=2)))
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=NOW - timedelta(hours=8)))
    later = _printify(RECEIPT, delivered=None, number="9400111").model_copy(
        update={"id": "po-second"}
    )
    orders.seed_order(PRINTIFY_SHOP, later)

    _sync(workspace, receipts, sources, now=NOW)

    assert FollowUps(workspace).require(RECEIPT).delivered_at is None


def test_a_regular_order_learns_its_printify_order(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    """Printify synced the order from Etsy: the order page can name and link it, as a custom
    order's own create does."""
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    printify = _printify(RECEIPT, delivered=None).model_copy(update={"app_order_id": "1234.5"})
    orders.seed_order(PRINTIFY_SHOP, printify)

    _sync(workspace, receipts, sources, now=NOW)

    order = OrderStore(workspace).require(RECEIPT)
    assert (order.printify_order_id, order.printify_order_label) == (f"po-{RECEIPT}", "1234.5")


def test_a_printify_order_once_known_is_kept(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=None))
    _sync(workspace, receipts, sources, now=NOW)
    later = _printify(RECEIPT, delivered=None, number="9400111").model_copy(
        update={"id": "po-second", "created_at": "2026-12-02 10:00:00+00:00"}
    )
    orders.seed_order(PRINTIFY_SHOP, later)

    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert OrderStore(workspace).require(RECEIPT).printify_order_id == f"po-{RECEIPT}"


def test_a_custom_order_keeps_the_printify_order_it_made(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    """A custom order's id is its own create's, written when the create is (``printify_orders``):
    the sync leaves it to that path."""
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    _sync(workspace, receipts, sources, now=NOW)
    custom = CustomPart(
        receipt=RECEIPT,
        listing="western-pet-portrait-tee",
        variant=Variant(colour="Ivory", size="L"),
    )
    store = OrderStore(workspace)
    store.update(RECEIPT, lambda order: order.model_copy(update={"custom": custom}))
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=None))

    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert store.require(RECEIPT).printify_order_id is None


def test_the_first_sync_skips_messages_for_orders_long_delivered(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    reviews: FakeEtsyReviewClient,
    sources: SyncSources,
) -> None:
    """A month of history comes in on day one, and nobody gets a stale message."""
    receipts.seed_receipt(
        ETSY_SHOP, _shipped(NOW - timedelta(days=20), ordered=NOW - timedelta(days=24))
    )
    orders.seed_order(PRINTIFY_SHOP, _printify(RECEIPT, delivered=NOW - timedelta(days=14)))

    _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert found.message("shipped").skipped == "late"
    assert found.message("delivered").skipped == "late"
    assert reviews.calls == [(ETSY_SHOP, _epoch(NOW - timedelta(days=24)))]


def test_a_review_is_matched_by_its_transaction(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    reviews: FakeEtsyReviewClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _shipped(NOW - timedelta(days=1)))
    reviewed = NOW - timedelta(hours=1)
    reviews.seed_review(
        ETSY_SHOP,
        ShopReview(
            transaction_id=TRANSACTION + 1,
            rating=5,
            review=" Love it ",
            created_timestamp=_epoch(reviewed),
        ),
    )

    _sync(workspace, receipts, sources, now=NOW)

    review = FollowUps(workspace).require(RECEIPT).review
    assert review is not None
    assert (review.rating, review.text, review.at) == (5, "Love it", reviewed)


def test_a_cancelled_order_is_marked_once(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt(status="Canceled", is_paid=True))

    _sync(workspace, receipts, sources, now=NOW)
    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert FollowUps(workspace).require(RECEIPT).cancelled_at == NOW


def test_the_watermark_reads_from_an_hour_before_the_last_sync(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_receipt(
        ETSY_SHOP, _receipt(updated_timestamp=_epoch(NOW - FIRST_LOOKBACK + timedelta(hours=1)))
    )
    _sync(workspace, receipts, sources, now=NOW)
    old = _receipt(4270000002, updated_timestamp=_epoch(NOW - timedelta(hours=2)))
    receipts.seed_receipt(ETSY_SHOP, old)

    _sync(workspace, receipts, sources, now=NOW + timedelta(hours=1))

    assert FollowUps(workspace).receipts() == [RECEIPT]


def test_a_failing_step_is_recorded_and_the_others_still_run(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    reviews: FakeEtsyReviewClient,
    sources: SyncSources,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _shipped(NOW - timedelta(days=1)))
    take_in_receipts(workspace, receipts, fetch_photo=_no_photos, now=lambda: NOW)

    def down(*_args: object) -> list[Order]:
        raise ConnectionError("Printify is down")

    monkeypatch.setattr(sources.orders, "orders_since", down)
    reviews.seed_review(
        ETSY_SHOP,
        ShopReview(transaction_id=TRANSACTION + 1, rating=4, created_timestamp=_epoch(NOW)),
    )
    state = sync_follow_ups(workspace, sources, now=NOW + timedelta(hours=1))

    assert state.error == "Printify orders: Printify is down"
    review = FollowUps(workspace).require(RECEIPT).review
    assert review is not None
    assert review.rating == 4
    assert sync_state(workspace) == state


def test_without_an_etsy_shop_nothing_is_read(workspace_root: Path, sources: SyncSources) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    state = sync_follow_ups(workspace, sources, now=NOW)

    assert state.error == "No Etsy shop is set up yet."


def _due(at: datetime) -> tuple[Transaction, ...]:
    return (Transaction(transaction_id=TRANSACTION, title="Tee", expected_ship_date=_epoch(at)),)


def _item(**fields: object) -> OrderLineItem:
    known = {"id": "i", "blueprint_id": 1, "print_provider_id": 1, "variant_id": 1}
    return OrderLineItem.model_validate({**known, **fields})


def _making(*items: OrderLineItem, number: int = 1, status: str = "in-production") -> Order:
    return Order(
        id=f"po-{number}",
        status=status,
        metadata=OrderMetadata(shop_order_id=str(RECEIPT)),
        created_at="2026-12-03 10:00:00+00:00",
        line_items=items,
    )


def test_a_gift_keeps_both_names(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_user(900, first_name="Judy", last_name="Rivera")
    receipts.seed_receipt(ETSY_SHOP, _receipt(name="Monica Bell", is_gift=True))

    _sync(workspace, receipts, sources, now=NOW)

    found = FollowUps(workspace).require(RECEIPT)
    assert (found.buyer_name, found.recipient_name) == ("Judy Rivera", "Monica Bell")
    assert found.is_gift


def test_an_order_from_before_gifts_were_read_learns_its_names_though_etsy_lists_no_change(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    receipts.seed_user(900, first_name="Judy", last_name="Rivera")
    receipts.seed_receipt(ETSY_SHOP, _receipt(name="Monica Bell", is_gift=True))
    _sync(workspace, receipts, sources, now=NOW)
    before = {"is_gift": None, "recipient_name": None, "buyer_name": None}
    OrderStore(workspace).update(RECEIPT, lambda o: o.model_copy(update=before))

    _sync(workspace, receipts, sources, now=NOW + timedelta(days=3))

    found = FollowUps(workspace).require(RECEIPT)
    assert (found.buyer_name, found.recipient_name) == ("Judy Rivera", "Monica Bell")


def test_a_date_moved_on_etsy_is_found_near_the_ship_by_date(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    first = NOW + timedelta(days=3)
    receipts.seed_receipt(ETSY_SHOP, _receipt(transactions=_due(first)))
    _sync(workspace, receipts, sources, now=NOW)
    later = first + timedelta(days=5)
    receipts.seed_receipt(ETSY_SHOP, _receipt(transactions=_due(later)))

    _sync(workspace, receipts, sources, now=NOW + timedelta(days=2))

    found = FollowUps(workspace).require(RECEIPT)
    assert found.due_to_ship == later
    assert found.ship_by_change is not None
    assert (found.ship_by_change.original, found.ship_by_change.to) == (first, later)


def test_shipping_keeps_the_ship_by_date_etsy_replaces(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    due, shipped = NOW + timedelta(days=3), NOW + timedelta(days=1)
    receipts.seed_receipt(ETSY_SHOP, _receipt(transactions=_due(due)))
    _sync(workspace, receipts, sources, now=NOW)
    receipts.seed_receipt(
        ETSY_SHOP,
        _receipt(transactions=_due(shipped), is_shipped=True, updated_timestamp=_epoch(shipped)),
    )

    for hours in (1, 2):
        _sync(workspace, receipts, sources, now=shipped + timedelta(hours=hours))

    found = FollowUps(workspace).require(RECEIPT)
    assert (found.shipped_at, found.ship_by, found.ship_by_change) == (shipped, due, None)


def test_the_last_unshipped_item_says_when_printify_ships_the_order(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    orders.seed_order(
        PRINTIFY_SHOP,
        _making(
            _item(estimated_ship_at="2026-12-08T00:00:00.000Z"),
            _item(estimated_ship_at="2026-12-10T00:00:00.000Z"),
            _item(fulfilled_at="2026-12-04 10:00:00+00:00"),
        ),
    )

    _sync(workspace, receipts, sources, now=NOW)

    ship = FollowUps(workspace).require(RECEIPT).printify_ship
    assert ship == PrintifyShip(status="in-production", ships_at=datetime(2026, 12, 10, tzinfo=UTC))


@pytest.mark.parametrize(
    ("made", "expected"),
    [
        ([], PrintifyShip(status=None)),
        ([_making(_item())], PrintifyShip(status="in-production")),
        ([_making(_item(), status="fulfilled")], PrintifyShip(status="fulfilled")),
        (
            [_making(_item()), _making(_item(), number=2, status="has-issues")],
            PrintifyShip(status="has-issues"),
        ),
    ],
    ids=["no order", "no estimate", "shipped", "one of two has a problem"],
)
def test_what_printify_says_of_an_order_without_a_date(
    made: list[Order], expected: PrintifyShip
) -> None:
    assert printify_ship(made) == expected


def test_an_order_whose_estimate_cant_be_read_is_named_and_the_rest_are_read(
    workspace: Workspace,
    receipts: FakeEtsyReceiptClient,
    orders: FakePrintifyOrderClient,
    sources: SyncSources,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    receipts.seed_receipt(ETSY_SHOP, _receipt())
    receipts.seed_receipt(ETSY_SHOP, _receipt(RECEIPT + 1))
    orders.seed_order(PRINTIFY_SHOP, _making(_item()))

    def refuse(shop_id: int, order_id: str) -> Order | None:
        raise PrintifyApiError(500, code=None, reason="down")

    monkeypatch.setattr(orders, "get_order", refuse)

    state = _sync(workspace, receipts, sources, now=NOW)

    assert state.error is not None
    assert f"#{RECEIPT}" in state.error
    assert FollowUps(workspace).require(RECEIPT).printify_ship is None
    assert FollowUps(workspace).require(RECEIPT + 1).printify_ship == PrintifyShip(status=None)


def test_follow_ups_sync_persists_state_in_state_db_without_legacy_json(
    workspace: Workspace, receipts: FakeEtsyReceiptClient, sources: SyncSources
) -> None:
    _sync(workspace, receipts, sources, now=NOW)

    assert sync_state(workspace).synced_at == NOW
    assert workspace.state_db_file().is_file()
    assert not workspace.follow_ups_sync_file().exists()
