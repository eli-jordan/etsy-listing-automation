"""What `FakePrintifyOrderClient` adds over the replayed cassettes: a create
whose outcome is unknown, the product every order creates, the seller's
approval, and shipping, so fulfilment can be driven through time."""

from __future__ import annotations

import pytest

from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.clients.printify.orders import (
    OrderCreateUncertainError,
    OrderLineItemSpec,
    OrderSpec,
    ShippingAddress,
)
from etsy_listings.core.clients.printify.transport import PrintifyApiError

SHOP_ID = 28877318
FRONT = {"front": "https://images.printify.com/print-file.png"}
SPEC = OrderSpec(
    external_id="4259189703",
    line_items=(
        OrderLineItemSpec(
            blueprint_id=706, print_provider_id=29, variant_id=73199, print_areas=FRONT
        ),
        OrderLineItemSpec(
            blueprint_id=706, print_provider_id=29, variant_id=73200, print_areas=FRONT
        ),
    ),
    address_to=ShippingAddress(
        first_name="Test",
        last_name="Buyer",
        country="US",
        address1="1 Example Street",
        city="Springfield",
        zip="07000",
    ),
)


def test_a_create_lost_before_printify_made_it_leaves_nothing_to_find() -> None:
    fake = FakePrintifyOrderClient()
    fake.create_times_out = "lost"

    with pytest.raises(OrderCreateUncertainError):
        fake.create_order(SHOP_ID, SPEC)

    assert fake.orders_by_external_id(SHOP_ID, SPEC.external_id) == []
    order_id = fake.create_order(SHOP_ID, SPEC)
    assert [o.id for o in fake.orders_by_external_id(SHOP_ID, SPEC.external_id)] == [order_id]


def test_creating_again_after_a_timeout_that_landed_is_the_duplicate_the_lookup_prevents() -> None:
    fake = FakePrintifyOrderClient()
    fake.create_times_out = "landed"
    with pytest.raises(OrderCreateUncertainError):
        fake.create_order(SHOP_ID, SPEC)

    newer = fake.create_order(SHOP_ID, SPEC)

    found = fake.orders_by_external_id(SHOP_ID, SPEC.external_id)
    assert len(found) == 2
    assert found[0].id == newer
    assert len(fake.created) == 2


def test_every_order_adds_a_product_titled_as_printify_titles_it() -> None:
    products = FakePrintifyClient()
    fake = FakePrintifyOrderClient(products=products)

    order = fake.get_order(SHOP_ID, fake.create_order(SHOP_ID, SPEC))

    assert order is not None
    product_ids = [item.product_id for item in order.line_items]
    assert [products.products[p].title for p in product_ids if p] == [
        "API 4259189703 - Test Buyer",
        "API 4259189703 - Test Buyer",
    ]


def test_deleting_the_orders_product_leaves_the_order() -> None:
    """Unverified against Printify until the recheck of 2026-12-03 (spike
    report, *Still open*); the fake assumes the order survives."""
    products = FakePrintifyClient()
    fake = FakePrintifyOrderClient(products=products)
    order_id = fake.create_order(SHOP_ID, SPEC)
    order = fake.get_order(SHOP_ID, order_id)
    assert order is not None

    for item in order.line_items:
        assert item.product_id is not None
        products.delete_product(SHOP_ID, item.product_id)

    assert products.products == {}
    assert fake.get_order(SHOP_ID, order_id) == order


def test_an_order_stays_on_hold_until_the_seller_submits_it() -> None:
    fake = FakePrintifyOrderClient()
    order_id = fake.create_order(SHOP_ID, SPEC)

    held = fake.get_order(SHOP_ID, order_id)
    submitted = fake.submit(SHOP_ID, order_id)

    assert held is not None
    assert (held.status, held.sent_to_production_at) == ("on-hold", None)
    assert submitted.status == "in-production"
    assert {item.status for item in submitted.line_items} == {"in-production"}
    assert submitted.sent_to_production_at is not None


def test_a_submitted_order_no_longer_cancels() -> None:
    fake = FakePrintifyOrderClient()
    order_id = fake.create_order(SHOP_ID, SPEC)
    fake.submit(SHOP_ID, order_id)

    with pytest.raises(PrintifyApiError):
        fake.cancel_order(SHOP_ID, order_id)

    assert fake.cancelled == []


def test_a_cancelled_order_reads_cancelled() -> None:
    fake = FakePrintifyOrderClient()
    order_id = fake.create_order(SHOP_ID, SPEC)

    fake.cancel_order(SHOP_ID, order_id)

    order = fake.get_order(SHOP_ID, order_id)
    assert order is not None
    assert order.status == "canceled"
    assert fake.cancelled == [order_id]


def test_shipping_repeats_the_tracking_number_per_line_item() -> None:
    fake = FakePrintifyOrderClient()
    order_id = fake.create_order(SHOP_ID, SPEC)
    fake.submit(SHOP_ID, order_id)

    shipped = fake.ship(SHOP_ID, order_id, carrier="UPS_MAIL_INNOVATIONS", number="TEST001")

    assert shipped.status == "fulfilled"
    assert [s.number for s in shipped.shipments] == ["TEST001", "TEST001"]
    [package] = shipped.distinct_shipments
    assert (package.etsy_carrier_name, len(package.line_item_ids)) == ("UPS", 2)


def test_another_shops_orders_are_not_found() -> None:
    fake = FakePrintifyOrderClient()
    order_id = fake.create_order(SHOP_ID, SPEC)

    assert fake.orders_by_external_id(SHOP_ID + 1, SPEC.external_id) == []
    assert fake.get_order(SHOP_ID + 1, order_id) is None


def test_an_unknown_order_does_not_cancel() -> None:
    with pytest.raises(PrintifyApiError) as missing:
        FakePrintifyOrderClient().cancel_order(SHOP_ID, "fake-order-404")

    assert missing.value.status_code == 404
