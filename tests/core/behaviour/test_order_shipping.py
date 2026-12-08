"""The ``printify_orders`` job (technical design, *Print files and fulfilment*, *Timed work*;
design.md, *Etsy order lifecycle*; plan PR 17): it follows each Printify order to in production
and shipped, and pushes each distinct tracking number to Etsy once with
``createReceiptShipment`` and the carrier map. Printify reports one shipment per line item,
repeating the number (spike 3), and each push emails the buyer, so a repeat is never pushed."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.orders.shipping import follow_printify_orders
from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.clients.printify import OrderLineItem
from etsy_listings.core.clients.printify.fakes import FakePrintifyOrderClient
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_listing, set_etsy_shop_id, set_shop_id
from tests.support.etsy_cassettes import cassette
from tests.support.orders import assert_regular_order_untouched, seed_regular_order
from tests.support.print_files import AT, finishing_order, key_design

RECEIPT = 4271093384
SHOP_ID = 28877318
ETSY_SHOP_ID = 67961328
PRINTIFY_ORDER = "6b0dc50368f254a2f4022d14"
UPS_MI = "92748901234567890123456789"
"""A UPS Mail Innovations number, as the shop's real orders carry (spike 3)."""


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    set_shop_id(workspace_root, SHOP_ID)
    set_etsy_shop_id(workspace_root, ETSY_SHOP_ID)
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    finishing_order(store, RECEIPT, key_design())
    transitions.printify_status(
        store, RECEIPT, status="on_hold", printify_order_id=PRINTIFY_ORDER, at=AT
    )
    return store


@pytest.fixture
def printify() -> FakePrintifyOrderClient:
    """Spike 3's two-item order shape: one shipment entry per line item when it ships."""
    printify = FakePrintifyOrderClient()
    items = tuple(
        OrderLineItem(
            id=f"6b0dc50268f254a2f4022d1{n}",
            blueprint_id=706,
            print_provider_id=29,
            variant_id=1021,
            status="on-hold",
        )
        for n in (2, 3)
    )
    order = PrintifyOrder(
        id=PRINTIFY_ORDER, app_order_id="28877318.5", status="on-hold", line_items=items
    )
    printify.seed_order(SHOP_ID, order)
    return printify


@pytest.fixture
def etsy() -> FakeEtsyReceiptClient:
    etsy = FakeEtsyReceiptClient(clock=AT.timestamp)
    receipt = {**cassette("receipt-paid.json"), "receipt_id": RECEIPT}
    etsy.seed_receipt(ETSY_SHOP_ID, Receipt.model_validate(receipt))
    return etsy


def _follow(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    follow_printify_orders(store.workspace, printify, etsy, now=AT)


def _statuses(store: OrderStore) -> list[tuple[object, object]]:
    events = store.events(RECEIPT)
    return [(e.payload["from"], e.payload["to"]) for e in events if e.kind == "status"]


def test_an_order_the_seller_approved_in_printify_moves_to_in_production(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    _follow(store, printify, etsy)
    assert store.require(RECEIPT).status == "on_hold_in_printify"

    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    _follow(store, printify, etsy)
    _follow(store, printify, etsy)

    order = store.require(RECEIPT)
    assert (order.status, order.printify_order_label) == ("in_production", "28877318.5")
    assert _statuses(store)[-1] == ("on_hold_in_printify", "in_production")
    assert etsy.shipments_sent == []


def test_an_order_printify_is_still_costing_stays_on_hold(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    """``cost-calculation`` comes before ``on-hold`` on a real API order (2026-12-03); it is
    not the seller's approval."""
    live = printify.get_order(SHOP_ID, PRINTIFY_ORDER)
    assert live is not None
    printify.seed_order(SHOP_ID, live.model_copy(update={"status": "cost-calculation"}))

    _follow(store, printify, etsy)

    assert store.require(RECEIPT).status == "on_hold_in_printify"


def test_tracking_is_pushed_once_per_distinct_number_when_printify_repeats_it(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    shipped = printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI)
    assert [s.number for s in shipped.shipments] == [UPS_MI, UPS_MI]

    _follow(store, printify, etsy)
    _follow(store, printify, etsy)

    assert etsy.shipments_sent == [
        (RECEIPT, ShipmentRequest(tracking_code=UPS_MI, carrier_name="UPS"))
    ]
    order = store.require(RECEIPT)
    assert order.status == "shipped"
    assert [(t.number, t.carrier) for t in order.tracking] == [(UPS_MI, "UPS")]
    assert _statuses(store)[-2:] == [
        ("on_hold_in_printify", "in_production"),
        ("in_production", "shipped"),
    ]
    notes = [e.payload.get("note") for e in store.events(RECEIPT) if e.kind == "app"]
    assert notes[-1] == f"Sent tracking {UPS_MI} (UPS) to Etsy, which emailed the buyer."


def test_tracking_etsy_refuses_is_flagged_to_the_seller_once(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    def refuse(*_: object) -> None:
        raise EtsyApiError(400, error="carrier_name is not a known carrier")

    etsy.create_receipt_shipment = refuse  # type: ignore[method-assign]  # -- Etsy refusing
    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI)

    _follow(store, printify, etsy)
    _follow(store, printify, etsy)

    warnings = [e.payload["title"] for e in store.events(RECEIPT) if e.kind == "warning"]
    assert len(warnings) == 1
    assert UPS_MI in str(warnings[0])
    assert store.require(RECEIPT).tracking == []


def test_a_second_package_is_pushed_once_as_well(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI)
    _follow(store, printify, etsy)

    printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="DHL_GLOBAL_MAIL", number="GM6045")
    _follow(store, printify, etsy)
    _follow(store, printify, etsy)

    assert [(s.tracking_code, s.carrier_name) for _, s in etsy.shipments_sent] == [
        (UPS_MI, "UPS"),
        ("GM6045", "DHL"),
    ]
    assert [t.number for t in store.require(RECEIPT).tracking] == [UPS_MI, "GM6045"]


def test_tracking_etsy_already_has_is_recorded_not_pushed_again(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    """The app stopped between Etsy's answer and recording it: the receipt shows the number."""
    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI)
    earlier = ShipmentRequest(tracking_code=UPS_MI, carrier_name="UPS")
    etsy.create_receipt_shipment(ETSY_SHOP_ID, RECEIPT, earlier)

    _follow(store, printify, etsy)

    assert etsy.shipments_sent == [(RECEIPT, earlier)]
    assert [(t.number, t.carrier) for t in store.require(RECEIPT).tracking] == [(UPS_MI, "UPS")]


def test_an_order_is_closed_once_printify_reports_every_package_delivered(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    """design.md, *Flow*: Etsy completes the order on delivery; following stops there."""
    printify.submit(SHOP_ID, PRINTIFY_ORDER)
    shipped = printify.ship(SHOP_ID, PRINTIFY_ORDER, carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI)
    _follow(store, printify, etsy)
    delivered = tuple(
        s.model_copy(update={"delivered_at": "2026-12-09 15:02:11+00:00"})
        for s in shipped.shipments
    )
    printify.seed_order(SHOP_ID, shipped.model_copy(update={"shipments": delivered}))

    _follow(store, printify, etsy)

    assert store.require(RECEIPT).status == "closed"


def test_an_order_cancelled_in_printify_is_flagged_to_the_seller_once(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    printify.cancel_order(SHOP_ID, PRINTIFY_ORDER)

    _follow(store, printify, etsy)
    _follow(store, printify, etsy)

    assert store.require(RECEIPT).status == "on_hold_in_printify"
    warnings = [e.payload["title"] for e in store.events(RECEIPT) if e.kind == "warning"]
    assert warnings == ["Printify order 28877318.5 was cancelled in Printify"]


def test_a_regular_order_beside_a_custom_one_is_never_followed(
    store: OrderStore, printify: FakePrintifyOrderClient, etsy: FakeEtsyReceiptClient
) -> None:
    before = seed_regular_order(store.workspace, at=AT)

    _follow(store, printify, etsy)

    assert_regular_order_untouched(store.workspace, before)
