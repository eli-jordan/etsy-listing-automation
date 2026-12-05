"""Contract layer for Printify orders: create on hold, read, find by external
id, cancel, and the shipments Printify reports.

The cassettes are spikes 3 and 4's recordings (the spike's API order and the
shop's five synced Etsy orders), buyer data replaced (plan P4). The shared
cases at the end run against the HTTP client replaying them and against the
fake, so the two cannot drift apart.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime

import httpx
import pytest

from etsy_listings.core.clients.printify.fakes import FakePrintifyOrderClient
from etsy_listings.core.clients.printify.orders import (
    HttpPrintifyOrderClient,
    Order,
    OrderCreateUncertainError,
    OrderLineItemSpec,
    OrderSpec,
    PrintifyOrderClient,
    ShippingAddress,
)
from etsy_listings.core.clients.printify.transport import PrintifyApiError

from tests.support.http import INSTANT, transport
from tests.support.printify_cassettes import CASSETTES, assert_no_buyer_data, cassette

SHOP_ID = 28877318
ORDER_ID = "6b0f4ef6771a6333bd0cad52"
RECEIPT_ID = "4259189703"


SPEC = OrderSpec(
    external_id=RECEIPT_ID,
    line_items=(
        OrderLineItemSpec(
            blueprint_id=706,
            print_provider_id=29,
            variant_id=73199,
            print_areas={"front": "https://placehold.co/3000x3000/png?text=SPIKE"},
        ),
    ),
    address_to=ShippingAddress(
        first_name="Test",
        last_name="Buyer",
        email="buyer@example.com",
        phone="5555550100",
        country="US",
        region="NJ",
        address1="1 Example Street",
        address2="Apt 2",
        city="Springfield",
        zip="07000",
    ),
)
"""Spike 3's order, with spike 1's receipt as its external id."""


def _client(handler) -> HttpPrintifyOrderClient:
    return HttpPrintifyOrderClient(transport(handler, policy=INSTANT))


@pytest.mark.parametrize("name", sorted(p.name for p in CASSETTES.glob("*.json")))
def test_no_cassette_carries_buyer_data(name: str) -> None:
    assert_no_buyer_data(name)


# ---------------------------------------------------------------- HTTP only


def test_an_order_is_read_from_the_shop() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = (request.method, request.url.path)
        return httpx.Response(200, json=cassette("order-pending.json"))

    order = _client(handler).get_order(SHOP_ID, ORDER_ID)

    assert seen["request"] == ("GET", f"/v1/shops/{SHOP_ID}/orders/{ORDER_ID}.json")
    assert order is not None
    assert (order.id, order.status, order.external_id) == (ORDER_ID, "pending", RECEIPT_ID)
    [item] = order.line_items
    assert (item.blueprint_id, item.print_provider_id, item.variant_id) == (706, 29, 73199)
    assert (item.status, item.product_id) == ("on-hold", "6b0f4ef57486b201fc06c373")


def test_an_unknown_order_reads_as_none() -> None:
    client = _client(lambda _: httpx.Response(404, json={"error": "Not found"}))

    assert client.get_order(SHOP_ID, "000000000000000000000000") is None


def test_shipping_is_the_orders_total_not_the_line_items() -> None:
    """The spike order charged 535 while its line item said 495."""
    order = _client(lambda _: httpx.Response(200, json=cassette("order-pending.json"))).get_order(
        SHOP_ID, ORDER_ID
    )

    assert order is not None
    assert (order.total_price, order.total_shipping) == (1304, 535)


def test_an_order_is_created_with_the_body_spike_3_sent() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = (request.method, request.url.path)
        seen["body"] = httpx.Response(200, content=request.content).json()
        return httpx.Response(200, json=cassette("order-created.json"))

    order_id = _client(handler).create_order(SHOP_ID, SPEC)

    assert order_id == ORDER_ID
    assert seen["request"] == ("POST", f"/v1/shops/{SHOP_ID}/orders.json")
    assert seen["body"] == cassette("order-request.json")


def test_a_create_that_times_out_is_uncertain_and_not_sent_again() -> None:
    """Printify may have made the order: the caller looks it up by external id
    before trying again (technical design, *Idempotency*)."""
    attempts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        attempts.append(request.method)
        raise httpx.ReadTimeout("timed out", request=request)

    with pytest.raises(OrderCreateUncertainError) as uncertain:
        _client(handler).create_order(SHOP_ID, SPEC)

    assert uncertain.value.external_id == RECEIPT_ID
    assert attempts == ["POST"]


def test_a_server_error_on_create_is_uncertain_too() -> None:
    client = _client(lambda _: httpx.Response(502, text="Bad Gateway"))

    with pytest.raises(OrderCreateUncertainError):
        client.create_order(SHOP_ID, SPEC)


def test_a_refused_create_is_a_plain_api_error() -> None:
    """Spike 3: Printify fetches the print file during the create call and
    refuses the order when it cannot."""
    refusal = {
        "status": "error",
        "code": 8201,
        "message": "Validation failed.",
        "errors": {"reason": "Image could not be downloaded: 403 Forbidden", "code": 8201},
    }
    client = _client(lambda _: httpx.Response(400, json=refusal))

    with pytest.raises(PrintifyApiError) as refused:
        client.create_order(SHOP_ID, SPEC)

    assert not isinstance(refused.value, OrderCreateUncertainError)
    assert refused.value.code == 8201


def _pages(request: httpx.Request) -> httpx.Response:
    """The shop's orders as recorded, three per page."""
    page = request.url.params.get("page", "1")
    return httpx.Response(200, json=cassette(f"orders-page-{page}.json"))


def test_orders_are_found_by_external_id_on_any_page() -> None:
    seen: list[tuple[str, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.path, dict(request.url.params)))
        return _pages(request)

    [order] = _client(handler).orders_by_external_id(SHOP_ID, "4200000004")

    assert (order.id, order.external_id) == ("6aeefd567921b11ec109ff06", "4200000004")
    assert seen == [
        (f"/v1/shops/{SHOP_ID}/orders.json", {"page": "1", "limit": "10"}),
        (f"/v1/shops/{SHOP_ID}/orders.json", {"page": "2", "limit": "10"}),
    ]


def test_an_external_id_no_order_has_finds_nothing() -> None:
    assert _client(_pages).orders_by_external_id(SHOP_ID, RECEIPT_ID) == []


def test_every_order_with_the_external_id_is_returned() -> None:
    """Two orders for one receipt is the duplicate the lookup exists to
    prevent; when it has happened anyway, the caller sees both."""
    first = cassette("orders-page-1.json")
    duplicate = {**first["data"][0], "id": "6b0dc50368f254a2f4022d99"}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("page") == "2":
            body = cassette("orders-page-2.json")
            return httpx.Response(200, json={**body, "data": [*body["data"], duplicate]})
        return httpx.Response(200, json=first)

    found = _client(handler).orders_by_external_id(SHOP_ID, "4200000001")

    assert [o.id for o in found] == ["6b0dc50368f254a2f4022d14", "6b0dc50368f254a2f4022d99"]


def test_an_old_order_the_model_cant_read_doesnt_stop_the_lookup() -> None:
    """A synced order from a country without postcodes comes with a null zip."""
    first = cassette("orders-page-1.json")
    odd = {**first["data"][1], "address_to": {**first["data"][1]["address_to"], "zip": None}}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("page") == "2":
            return _pages(request)
        return httpx.Response(200, json={**first, "data": [first["data"][0], odd]})

    [order] = _client(handler).orders_by_external_id(SHOP_ID, "4200000001")

    assert order.external_id == "4200000001"


def test_shipments_come_one_per_line_item_repeating_the_tracking_number() -> None:
    """Spike 3: a two-item order had two shipment entries with one tracking
    number. Posting each would email the buyer twice for one package."""
    [order] = _client(_pages).orders_by_external_id(SHOP_ID, "4200000001")

    assert [(s.carrier, s.number) for s in order.shipments] == [
        ("UPS_MAIL_INNOVATIONS", "TEST00000000000001"),
        ("UPS_MAIL_INNOVATIONS", "TEST00000000000001"),
    ]
    [package] = order.distinct_shipments
    assert (package.number, package.etsy_carrier_name) == ("TEST00000000000001", "UPS")
    assert package.line_item_ids == ("6b0dc50268f254a2f4022d12", "6b0dc50268f254a2f4022d13")


def test_a_delivered_shipment_carries_its_delivery_time() -> None:
    [order] = _client(_pages).orders_by_external_id(SHOP_ID, "4200000003")

    [package] = order.distinct_shipments
    assert package.delivered_at == "2026-11-25 18:20:00+00:00"
    assert package.url == "https://easyordertracking.aftership.com/TEST00000000000003"


def test_recent_orders_stop_at_the_first_older_than_asked() -> None:
    """Newest first, so page 2 is never read once page 1 reaches past ``since``."""
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.params["page"])
        assert request.url.params["limit"] == "50"
        return _pages(request)

    found = _client(handler).orders_since(SHOP_ID, datetime(2026, 11, 20, tzinfo=UTC))

    assert [o.external_id for o in found] == ["4200000001", "4200000002"]
    assert seen == ["1"]


def test_recent_orders_read_on_while_every_order_is_new_enough() -> None:
    found = _client(_pages).orders_since(SHOP_ID, datetime(2026, 11, 1, tzinfo=UTC))

    assert [o.external_id for o in found] == [f"420000000{n}" for n in range(1, 6)]


def test_an_order_is_delivered_once_every_package_is() -> None:
    orders = {
        o.external_id: o
        for o in _client(_pages).orders_since(SHOP_ID, datetime(2026, 11, 1, tzinfo=UTC))
    }

    assert orders["4200000003"].delivered_at == datetime(2026, 11, 25, 18, 20, tzinfo=UTC)
    assert orders["4200000001"].delivered_at is None


@pytest.mark.parametrize("receipt", [f"420000000{n}" for n in range(1, 6)])
def test_every_carrier_code_in_the_cassettes_has_an_etsy_name(
    receipt: str, caplog: pytest.LogCaptureFixture
) -> None:
    [order] = _client(_pages).orders_by_external_id(SHOP_ID, receipt)

    assert order.shipments
    assert all(s.etsy_carrier_name != "other" for s in order.distinct_shipments)
    assert caplog.text == ""


def _canceled() -> dict:
    """The spike order as Printify's docs say cancel returns it. Not recorded:
    the spike order is cancelled at its recheck on 2026-12-03."""
    order = cassette("order-pending.json")
    items = [{**item, "status": "canceled"} for item in order["line_items"]]
    return {**order, "status": "canceled", "line_items": items}


def test_cancel_posts_to_the_order_and_returns_it_canceled() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = (request.method, request.url.path, request.content)
        return httpx.Response(200, json=_canceled())

    order = _client(handler).cancel_order(SHOP_ID, ORDER_ID)

    assert seen["request"] == ("POST", f"/v1/shops/{SHOP_ID}/orders/{ORDER_ID}/cancel.json", b"")
    assert (order.id, order.status) == (ORDER_ID, "canceled")


def test_no_call_sends_an_order_to_production() -> None:
    """The seller approves every order in Printify (design.md, *Fulfilment*)."""
    paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        if request.method == "POST" and request.url.path.endswith("/orders.json"):
            return httpx.Response(200, json=cassette("order-created.json"))
        if request.url.path.endswith("/cancel.json"):
            return httpx.Response(200, json=_canceled())
        if request.url.path.endswith("/orders.json"):
            return _pages(request)
        return httpx.Response(200, json=cassette("order-pending.json"))

    client = _client(handler)
    order_id = client.create_order(SHOP_ID, SPEC)
    client.get_order(SHOP_ID, order_id)
    client.orders_by_external_id(SHOP_ID, RECEIPT_ID)
    client.cancel_order(SHOP_ID, order_id)

    assert len(paths) == 5  # create, get, two pages of orders, cancel
    assert not [p for p in paths if "send_to_production" in p]


# ------------------------------------------------- shared with the fake


class _ReplayingPrintify:
    """Printify as spikes 3 and 4 saw it: the create response, the order read
    back pending, the shop's order list with the new order first, and the
    cancel the docs describe."""

    def __init__(self, *, create_times_out: bool = False) -> None:
        self.create_times_out = create_times_out

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if request.method == "POST" and path == f"/v1/shops/{SHOP_ID}/orders.json":
            if self.create_times_out:
                raise httpx.ReadTimeout("timed out after Printify made the order", request=request)
            return httpx.Response(200, json=cassette("order-created.json"))
        if path == f"/v1/shops/{SHOP_ID}/orders/{ORDER_ID}/cancel.json":
            return httpx.Response(200, json=_canceled())
        if path == f"/v1/shops/{SHOP_ID}/orders/{ORDER_ID}.json":
            return httpx.Response(200, json=cassette("order-pending.json"))
        if path == f"/v1/shops/{SHOP_ID}/orders.json":
            return self._list(request)
        return httpx.Response(404, json={"error": "Not found"})

    @staticmethod
    def _list(request: httpx.Request) -> httpx.Response:
        page = request.url.params.get("page", "1")
        body = cassette(f"orders-page-{page}.json")
        if page == "1":
            body["data"].insert(0, cassette("order-pending.json"))
        return httpx.Response(200, json=body)


def _http(*, create_times_out: bool = False) -> PrintifyOrderClient:
    return _client(_ReplayingPrintify(create_times_out=create_times_out))


def _fake(*, create_times_out: bool = False) -> PrintifyOrderClient:
    fake = FakePrintifyOrderClient()
    for page in ("orders-page-1.json", "orders-page-2.json"):
        for row in cassette(page)["data"]:
            fake.seed_order(SHOP_ID, Order.model_validate(row))
    if create_times_out:
        fake.create_times_out = "landed"
    return fake


@pytest.fixture(params=[_http, _fake], ids=["http", "fake"])
def make_client(request: pytest.FixtureRequest) -> Callable[..., PrintifyOrderClient]:
    return request.param


def test_a_created_order_is_held_with_its_external_id_provider_and_address(
    make_client: Callable[..., PrintifyOrderClient],
) -> None:
    client = make_client()

    order = client.get_order(SHOP_ID, client.create_order(SHOP_ID, SPEC))

    assert order is not None
    assert order.status in ("pending", "on-hold")
    assert order.sent_to_production_at is None
    assert order.external_id == RECEIPT_ID
    [item] = order.line_items
    assert (item.blueprint_id, item.print_provider_id, item.variant_id) == (706, 29, 73199)
    assert item.status == "on-hold"
    assert order.address_to is not None
    assert (order.address_to.last_name, order.address_to.zip) == ("Buyer", "07000")


def test_the_order_names_the_product_printify_made_for_it(
    make_client: Callable[..., PrintifyOrderClient],
) -> None:
    """Spike 3: every API order adds an unpublished product to the shop,
    which the app deletes later with ``delete_product``."""
    client = make_client()

    order = client.get_order(SHOP_ID, client.create_order(SHOP_ID, SPEC))

    assert order is not None
    assert all(item.product_id for item in order.line_items)


def test_a_created_order_is_found_by_its_external_id(
    make_client: Callable[..., PrintifyOrderClient],
) -> None:
    client = make_client()
    order_id = client.create_order(SHOP_ID, SPEC)

    assert [o.id for o in client.orders_by_external_id(SHOP_ID, RECEIPT_ID)] == [order_id]


def test_a_create_that_timed_out_is_found_by_its_external_id(
    make_client: Callable[..., PrintifyOrderClient],
) -> None:
    client = make_client(create_times_out=True)

    with pytest.raises(OrderCreateUncertainError):
        client.create_order(SHOP_ID, SPEC)

    [order] = client.orders_by_external_id(SHOP_ID, RECEIPT_ID)
    assert order.status in ("pending", "on-hold")


def test_synced_etsy_orders_carry_their_shipments(
    make_client: Callable[..., PrintifyOrderClient],
) -> None:
    [order] = make_client().orders_by_external_id(SHOP_ID, "4200000001")

    assert order.status == "fulfilled"
    assert [(s.etsy_carrier_name, s.number) for s in order.distinct_shipments] == [
        ("UPS", "TEST00000000000001")
    ]


def test_an_unknown_order_is_none(make_client: Callable[..., PrintifyOrderClient]) -> None:
    assert make_client().get_order(SHOP_ID, "000000000000000000000000") is None


def test_an_order_on_hold_cancels(make_client: Callable[..., PrintifyOrderClient]) -> None:
    client = make_client()
    order_id = client.create_order(SHOP_ID, SPEC)

    order = client.cancel_order(SHOP_ID, order_id)

    assert (order.id, order.status) == (order_id, "canceled")
