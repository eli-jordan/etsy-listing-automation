"""Contract layer for receipts: changed receipts page by page, a transaction's
personalization answers, and posting tracking.

The cassettes are spike 1 and 2's real test order (receipt 4259189703, bought
on 2026-12-02 with a JPEG in *Main photo*, a PNG in *Extra angle* and a name in
the text question), buyer data replaced (plan P4). The shared cases at the end
run against the HTTP client replaying them and against the fake, so the two
cannot drift apart.
"""

from __future__ import annotations

from collections.abc import Callable
from urllib.parse import urlsplit

import httpx
import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient
from etsy_listings.core.clients.etsy.receipts import (
    EtsyReceiptClient,
    HttpEtsyReceiptClient,
    Receipt,
    ShipmentRequest,
)
from etsy_listings.core.clients.etsy.transport import EtsyApiError

from tests.support.etsy_cassettes import cassette
from tests.support.http import etsy_transport

SHOP_ID = 67961328
RECEIPT_ID = 4259189703
OUTSIDE_THE_SHOP = 1111111111
SINCE = 1796217700
"""Just before the test order was paid."""

NOT_FOUND = {"error": "Could not find a Shop Receipt"}
"""Spike 2: what a receipt outside the shop answers, rather than the
partner-program 403 the documentation warns of."""

SHIPMENT = ShipmentRequest(
    tracking_code="SPIKE0000000001",
    carrier_name="other",
    note_to_buyer="Test shipment from a technical check - please ignore.",
    send_bcc=True,
)


def _stock_receipt(receipt_id: int) -> dict:
    """Another order on the same shop, with no personalization: the paid
    receipt with only its size and colour variations."""
    paid = cassette("receipt-paid.json")
    transaction = paid["transactions"][0]
    return {
        **paid,
        "receipt_id": receipt_id,
        "transactions": [
            {**transaction, "receipt_id": receipt_id, "variations": transaction["variations"][:2]}
        ],
    }


def _page(*receipts: dict, count: int) -> dict:
    return {"count": count, "results": list(receipts)}


# ---------------------------------------------------------------- HTTP only


def test_changed_receipts_are_read_page_by_page_since_a_time() -> None:
    seen: list[dict[str, str]] = []
    pages = {
        "0": _page(cassette("receipt-paid.json"), _stock_receipt(4259189704), count=3),
        "2": _page(_stock_receipt(4259189705), count=3),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.path == f"/v3/application/shops/{SHOP_ID}/receipts"
        params = dict(request.url.params)
        seen.append(params)
        return httpx.Response(200, json=pages[params["offset"]])

    client = HttpEtsyReceiptClient(etsy_transport(handler), page_size=2)

    receipts = client.receipts_changed_since(SHOP_ID, SINCE)

    assert [r.receipt_id for r in receipts] == [RECEIPT_ID, 4259189704, 4259189705]
    assert seen == [
        {"min_last_modified": str(SINCE), "limit": "2", "offset": "0"},
        {"min_last_modified": str(SINCE), "limit": "2", "offset": "2"},
    ]


def test_a_receipt_pushed_onto_the_next_page_is_returned_once() -> None:
    """Etsy lists newest first, so an order placed while the pages are read
    pushes a row already seen onto the next page."""
    pages = {
        "0": _page(_stock_receipt(4259189705), _stock_receipt(4259189704), count=4),
        "2": _page(_stock_receipt(4259189704), cassette("receipt-paid.json"), count=4),
    }
    client = HttpEtsyReceiptClient(
        etsy_transport(lambda r: httpx.Response(200, json=pages[r.url.params["offset"]])),
        page_size=2,
    )

    receipts = client.receipts_changed_since(SHOP_ID, SINCE)

    assert [r.receipt_id for r in receipts] == [4259189705, 4259189704, RECEIPT_ID]


def test_tracking_is_posted_as_the_json_body_spike_2_sent() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["method"] = request.method
        seen["path"] = request.url.path
        seen["body"] = httpx.Response(200, content=request.content).json()
        return httpx.Response(200, json=cassette("receipt-shipped.json"))

    HttpEtsyReceiptClient(etsy_transport(handler)).create_receipt_shipment(
        SHOP_ID, RECEIPT_ID, SHIPMENT
    )

    assert seen["method"] == "POST"
    assert seen["path"] == f"/v3/application/shops/{SHOP_ID}/receipts/{RECEIPT_ID}/tracking"
    assert seen["body"] == cassette("receipt-shipment-request.json")


def test_a_shipment_without_a_note_sends_none() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = httpx.Response(200, content=request.content).json()
        return httpx.Response(200, json=cassette("receipt-shipped.json"))

    HttpEtsyReceiptClient(etsy_transport(handler)).create_receipt_shipment(
        SHOP_ID, RECEIPT_ID, ShipmentRequest(tracking_code="1Z999", carrier_name="ups")
    )

    assert seen["body"] == {"tracking_code": "1Z999", "carrier_name": "ups", "send_bcc": False}


def test_one_receipt_is_read_by_its_id() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["method"] = request.method
        seen["path"] = request.url.path
        return httpx.Response(200, json=cassette("receipt-paid.json"))

    receipt = HttpEtsyReceiptClient(etsy_transport(handler)).get_receipt(SHOP_ID, RECEIPT_ID)

    assert seen == {
        "method": "GET",
        "path": f"/v3/application/shops/{SHOP_ID}/receipts/{RECEIPT_ID}",
    }
    assert receipt.receipt_id == RECEIPT_ID


# ------------------------------------------------- shared with the fake


def _replaying_etsy(request: httpx.Request) -> httpx.Response:
    """Etsy as spikes 1 and 2 saw it: the paid order, the 200 that completed
    it, and the 404 for a receipt outside the shop."""
    path = urlsplit(str(request.url)).path
    if request.method == "GET" and path.endswith("/receipts"):
        return httpx.Response(200, json=_page(cassette("receipt-paid.json"), count=1))
    if request.method == "GET" and path.endswith(f"/receipts/{RECEIPT_ID}"):
        return httpx.Response(200, json=cassette("receipt-paid.json"))
    if request.method == "POST" and path.endswith(f"/receipts/{RECEIPT_ID}/tracking"):
        return httpx.Response(200, json=cassette("receipt-shipped.json"))
    return httpx.Response(404, json=NOT_FOUND)


def _http() -> EtsyReceiptClient:
    return HttpEtsyReceiptClient(etsy_transport(_replaying_etsy))


def _fake() -> EtsyReceiptClient:
    fake = FakeEtsyReceiptClient(clock=lambda: 1796217827)
    fake.seed_receipt(SHOP_ID, Receipt.model_validate(cassette("receipt-paid.json")))
    return fake


@pytest.fixture(params=[_http, _fake], ids=["http", "fake"])
def client(request: pytest.FixtureRequest) -> EtsyReceiptClient:
    factory: Callable[[], EtsyReceiptClient] = request.param
    return factory()


def _the_order(client: EtsyReceiptClient) -> Receipt:
    [receipt] = client.receipts_changed_since(SHOP_ID, SINCE)
    return receipt


def test_each_photo_slot_is_its_own_answer_with_a_public_jpeg_url(
    client: EtsyReceiptClient,
) -> None:
    """Property 54, one variation per upload slot, sharing the question id.
    The *Extra angle* upload was a PNG; Etsy re-encoded it as JPEG."""
    [transaction] = _the_order(client).transactions

    photos = transaction.photo_answers
    assert [p.formatted_name for p in photos] == ["Main photo", "Extra angle"]
    assert {p.mime_type for p in photos} == {"image/jpeg"}
    assert {p.question_id for p in photos} == {1463201270401}
    assert all(urlsplit(p.photo_url or "").hostname == "i.etsystatic.com" for p in photos)
    assert all(urlsplit(p.photo_url or "").path.endswith(".jpg") for p in photos)


def test_a_text_answer_is_a_personalization_answer_without_a_photo(
    client: EtsyReceiptClient,
) -> None:
    [transaction] = _the_order(client).transactions

    [text] = [a for a in transaction.personalization_answers if a.photo_url is None]
    assert (text.question_id, text.formatted_name, text.formatted_value) == (
        1463201270403,
        "Name to add (optional)",
        "Biscuit",
    )
    assert [a.formatted_name for a in transaction.personalization_answers] == [
        "Main photo",
        "Extra angle",
        "Name to add (optional)",
    ]


def test_the_order_carries_the_full_address_and_no_buyer_email(
    client: EtsyReceiptClient,
) -> None:
    receipt = _the_order(client)

    assert receipt.buyer_email is None
    assert (receipt.name, receipt.first_line, receipt.second_line) == (
        "Test Buyer",
        "1 Example Street",
        "Apt 2",
    )
    assert (receipt.city, receipt.state, receipt.zip, receipt.country_iso) == (
        "Springfield",
        "NJ",
        "07000-0001",
        "US",
    )
    assert (receipt.status, receipt.is_paid, receipt.is_shipped) == ("Paid", True, False)
    [transaction] = receipt.transactions
    assert (transaction.listing_id, transaction.sku) == (4630158848, "SPIKE-S-Black")


def test_posting_tracking_completes_the_receipt(client: EtsyReceiptClient) -> None:
    receipt = client.create_receipt_shipment(SHOP_ID, RECEIPT_ID, SHIPMENT)

    assert (receipt.status, receipt.is_shipped) == ("Completed", True)
    assert [(s.carrier_name, s.tracking_code) for s in receipt.shipments] == [
        ("other", "SPIKE0000000001")
    ]


def test_tracking_for_a_receipt_outside_the_shop_is_not_found(
    client: EtsyReceiptClient,
) -> None:
    with pytest.raises(EtsyApiError) as refused:
        client.create_receipt_shipment(SHOP_ID, OUTSIDE_THE_SHOP, SHIPMENT)

    assert refused.value.status_code == 404
    assert "Could not find a Shop Receipt" in refused.value.error


def test_one_receipt_carries_the_address_the_printify_order_ships_to(
    client: EtsyReceiptClient,
) -> None:
    receipt = client.get_receipt(SHOP_ID, RECEIPT_ID)

    assert (receipt.name, receipt.zip, receipt.country_iso) == ("Test Buyer", "07000-0001", "US")
    assert receipt.shipments == ()


def test_one_receipt_outside_the_shop_is_not_found(client: EtsyReceiptClient) -> None:
    with pytest.raises(EtsyApiError) as refused:
        client.get_receipt(SHOP_ID, OUTSIDE_THE_SHOP)

    assert refused.value.status_code == 404
