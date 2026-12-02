"""What `FakeEtsyReceiptClient` adds over the replayed cassettes: the
``min_last_modified`` filter intake's watermark depends on, and a shipment
that changes the receipt the next read returns."""

from __future__ import annotations

from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest

from tests.support.etsy_cassettes import cassette

SHOP_ID = 67961328
PAID = Receipt.model_validate(cassette("receipt-paid.json"))
"""Updated at 1796217755."""


def _fake() -> FakeEtsyReceiptClient:
    fake = FakeEtsyReceiptClient(clock=lambda: 1796217900)
    fake.seed_receipt(SHOP_ID, PAID)
    return fake


def test_a_receipt_last_changed_before_the_time_is_not_listed() -> None:
    fake = _fake()

    assert fake.receipts_changed_since(SHOP_ID, 1796217756) == []
    assert [r.receipt_id for r in fake.receipts_changed_since(SHOP_ID, 1796217755)] == [
        PAID.receipt_id
    ]


def test_another_shops_receipts_are_not_listed() -> None:
    assert _fake().receipts_changed_since(67961329, 0) == []


def test_posting_tracking_changes_the_receipt_so_the_next_read_sees_it() -> None:
    fake = _fake()

    fake.create_receipt_shipment(
        SHOP_ID, PAID.receipt_id, ShipmentRequest(tracking_code="1Z999", carrier_name="ups")
    )

    [receipt] = fake.receipts_changed_since(SHOP_ID, 1796217900)
    assert (receipt.status, receipt.is_shipped) == ("Completed", True)
    assert [s.tracking_code for s in receipt.shipments] == ["1Z999"]
    assert [receipt_id for receipt_id, _ in fake.shipments_sent] == [PAID.receipt_id]
