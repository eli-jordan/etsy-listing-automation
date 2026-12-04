"""The simulator's fake Etsy and Printify keep what happens in the simulator workspace, so a
restarted server still knows every fake receipt, shipment and Printify order."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.simulator.clients import (
    StoredPrintifyOrderClient,
    StoredReceiptClient,
    photo_fetch,
    upload_url,
)
from etsy_listings.core.application.simulator.state import SimulatorState
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.etsy.uploads import UploadUrlError
from etsy_listings.core.clients.printify.orders import (
    OrderLineItemSpec,
    OrderSpec,
    ShippingAddress,
)

SHOP = 1
BASE = "http://localhost:8100"


@pytest.fixture
def state(tmp_path: Path) -> SimulatorState:
    return SimulatorState(tmp_path)


def _receipt(state: SimulatorState, receipt_id: int, *, updated: int) -> None:
    receipt = Receipt(
        receipt_id=receipt_id,
        status="Paid",
        is_paid=True,
        created_timestamp=updated,
        updated_timestamp=updated,
    )
    state.apply(lambda records: records.receipts.append(receipt.model_dump(mode="json")))


def test_receipts_are_read_fresh_and_a_shipment_is_kept(state: SimulatorState) -> None:
    client = StoredReceiptClient(state, clock=lambda: 500.0)
    _receipt(state, 9_000_000_001, updated=100)
    _receipt(state, 9_000_000_002, updated=200)

    changed = client.receipts_changed_since(SHOP, 150)
    assert [r.receipt_id for r in changed] == [9_000_000_002]

    shipment = ShipmentRequest(tracking_code="1Z999", carrier_name="ups")
    client.create_receipt_shipment(SHOP, 9_000_000_001, shipment)

    again = StoredReceiptClient(state).get_receipt(SHOP, 9_000_000_001)
    assert again.is_shipped
    assert again.status == "Completed"
    assert again.updated_timestamp == 500
    assert [s.tracking_code for s in again.shipments] == ["1Z999"]


def test_an_unknown_receipt_is_etsys_404(state: SimulatorState) -> None:
    client = StoredReceiptClient(state)
    with pytest.raises(EtsyApiError):
        client.get_receipt(SHOP, 1)
    with pytest.raises(EtsyApiError):
        client.create_receipt_shipment(
            SHOP, 1, ShipmentRequest(tracking_code="x", carrier_name="ups")
        )


def _spec(receipt: str) -> OrderSpec:
    address = ShippingAddress(
        first_name="Maya", last_name="R", country="GB", address1="1 St", city="Leeds", zip="LS1"
    )
    item = OrderLineItemSpec(
        blueprint_id=6,
        print_provider_id=99,
        variant_id=12,
        print_areas={"front": "https://x/p.png"},
    )
    return OrderSpec(external_id=receipt, line_items=(item,), address_to=address)


def test_printify_orders_survive_a_restart(state: SimulatorState) -> None:
    first = StoredPrintifyOrderClient(state)
    placed = first.create_order(SHOP, _spec("9000000001"))
    first.cancel_order(SHOP, first.create_order(SHOP, _spec("9000000002")))

    restarted = StoredPrintifyOrderClient(state)
    found = restarted.get_order(SHOP, placed)
    assert found is not None
    assert found.status == "on-hold"
    assert [o.status for o in restarted.orders_by_external_id(SHOP, "9000000002")] == ["canceled"]
    assert restarted.create_order(SHOP, _spec("9000000003")) == "fake-order-3"


def test_photos_come_from_the_simulator_uploads_and_nowhere_else_but_etsy(
    state: SimulatorState,
) -> None:
    name = state.save_upload(b"jpeg bytes", ".jpg")
    fetch = photo_fetch(state, BASE)

    assert fetch(upload_url(BASE, name)) == b"jpeg bytes"
    with pytest.raises(FileNotFoundError):
        fetch(upload_url(BASE, "../state.json"))
    with pytest.raises(FileNotFoundError):
        fetch(upload_url(BASE, "99999.jpg"))
    with pytest.raises(UploadUrlError):
        fetch(f"http://example.com/simulator/uploads/{name}")
