"""Fulfilment step 4 and cancellations (technical design, *Print files and fulfilment*,
*Idempotency*; design.md, *Fulfilment*; plan PR 17): the print file is uploaded and the
Printify order created on hold, once, with the receipt id as its external id, the garment
profile's blueprint and provider, and the receipt's address. Nothing sends it to production.
Shapes are spike 1's receipt and spike 3's order, through the Printify and Etsy fakes (P4)."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.orders.printify_orders import (
    PrintifyFulfilment,
    cancel_printify_order,
    place_printify_order,
)
from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.clients.printify import (
    OrderLineItemSpec,
    OrderSpec,
    PrintifyApiError,
    PrintProvider,
    ShippingAddress,
)
from etsy_listings.core.clients.printify.fakes import (
    FakeCatalogClient,
    FakePrintifyClient,
    FakePrintifyOrderClient,
)
from etsy_listings.core.orders import CustomPart, OrderStore, transitions
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_garment_profile, edit_listing, set_etsy_shop_id, set_shop_id
from tests.support.etsy_cassettes import cassette
from tests.support.pipeline import GARMENT_PROFILE, a_catalog, variants
from tests.support.print_files import AT, finishing_order, key_design

RECEIPT = 4271093384
SHOP_ID = 28877318
ETSY_SHOP_ID = 67961328
IVORY_M = 1000 + 2 * 10 + 1
"""``tests.support.pipeline.variants``' id for the order's Ivory / M."""


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    set_shop_id(workspace_root, SHOP_ID)
    set_etsy_shop_id(workspace_root, ETSY_SHOP_ID)
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


class Printify:
    """The clients step 4 talks to, as fakes: spike 1's receipt is the order's."""

    def __init__(self, catalog: FakeCatalogClient | None = None) -> None:
        self.uploads = FakePrintifyClient()
        self.orders = FakePrintifyOrderClient(products=self.uploads)
        self.etsy = FakeEtsyReceiptClient()
        receipt = {**cassette("receipt-paid.json"), "receipt_id": RECEIPT}
        self.etsy.seed_receipt(ETSY_SHOP_ID, Receipt.model_validate(receipt))
        self.fulfilment = PrintifyFulfilment(
            uploads=self.uploads,
            orders=self.orders,
            catalog=catalog or a_catalog(),
            receipts=self.etsy,
        )


@pytest.fixture
def printify() -> Printify:
    return Printify()


MINUTE = timedelta(minutes=1)
GRACE = timedelta(minutes=10)


def _place(store: OrderStore, printify: Printify) -> CustomPart:
    return place_printify_order(store.workspace, RECEIPT, printify.fulfilment, at=AT)


def test_a_finishing_order_is_created_on_hold_with_the_receipt_s_address(
    store: OrderStore, printify: Printify
) -> None:
    printed = finishing_order(store, RECEIPT, key_design())

    order = _place(store, printify)

    [(upload_id, contents)] = printify.uploads.uploads.items()
    assert contents == printed
    assert printify.orders.created == [
        OrderSpec(
            external_id=str(RECEIPT),
            line_items=(
                OrderLineItemSpec(
                    blueprint_id=706,
                    print_provider_id=29,
                    variant_id=IVORY_M,
                    print_areas={"front": f"https://images.printify.test/{upload_id}.png"},
                ),
            ),
            address_to=ShippingAddress(
                first_name="Test",
                last_name="Buyer",
                country="US",
                region="NJ",
                address1="1 Example Street",
                address2="Apt 2",
                city="Springfield",
                zip="07000-0001",
            ),
        )
    ]
    assert order.status == "on_hold_in_printify"
    assert store.require(order.receipt).printify_order_id == "fake-order-1"
    live = printify.orders.get_order(SHOP_ID, "fake-order-1")
    assert live is not None
    assert live.status == "on-hold"


def test_the_order_prints_as_many_shirts_as_the_buyer_paid_for(
    store: OrderStore, printify: Printify
) -> None:
    finishing_order(store, RECEIPT, key_design())
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"quantity": 2}))

    _place(store, printify)

    [spec] = printify.orders.created
    assert [item.quantity for item in spec.line_items] == [2]


def test_an_order_on_hold_is_never_created_again(store: OrderStore, printify: Printify) -> None:
    finishing_order(store, RECEIPT, key_design())
    _place(store, printify)

    with pytest.raises(transitions.TransitionRefusedError):
        _place(store, printify)

    assert len(printify.orders.created) == 1


def test_a_create_that_timed_out_after_landing_is_found_by_external_id(
    store: OrderStore, printify: Printify
) -> None:
    """technical design, *Idempotency*: a create that times out is resolved by looking the
    order up by ``external_id`` before retrying."""
    finishing_order(store, RECEIPT, key_design())
    printify.orders.create_times_out = "landed"

    order = _place(store, printify)

    assert order.status == "on_hold_in_printify"
    assert store.require(order.receipt).printify_order_id == "fake-order-1"
    assert len(printify.orders.created) == 1


def test_a_create_that_timed_out_before_landing_is_looked_up_then_made_on_the_next_run(
    store: OrderStore, printify: Printify
) -> None:
    finishing_order(store, RECEIPT, key_design())
    printify.orders.create_times_out = "lost"

    waiting = _place(store, printify)
    soon = place_printify_order(store.workspace, RECEIPT, printify.fulfilment, at=AT + MINUTE)
    order = place_printify_order(store.workspace, RECEIPT, printify.fulfilment, at=AT + GRACE)

    assert waiting.status == "finishing"
    assert waiting.printify_create_started == AT
    # A slow create can still land: it is only looked for until the grace period ends.
    assert soon.status == "finishing"
    warnings = [e.payload["title"] for e in store.events(RECEIPT) if e.kind == "warning"]
    assert warnings == ["Printify didn't answer the create; the app looks it up before retrying"]
    assert order.status == "on_hold_in_printify"
    assert store.require(order.receipt).printify_order_id == "fake-order-1"
    assert len(printify.orders.created) == 1


def test_a_create_that_landed_before_a_crash_is_adopted_not_made_again(
    store: OrderStore, printify: Printify
) -> None:
    """The app stopped between Printify's answer and recording it: the create was marked
    started first, so the next run looks before it creates."""
    finishing_order(store, RECEIPT, key_design())
    printify.orders.create_order(SHOP_ID, _spec())
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"printify_create_started": AT}))

    order = _place(store, printify)

    assert order.status == "on_hold_in_printify"
    assert store.require(order.receipt).printify_order_id == "fake-order-1"
    assert len(printify.orders.created) == 1


def _spec() -> OrderSpec:
    address = ShippingAddress(
        first_name="T", last_name="B", country="US", address1="1", city="c", zip="z"
    )
    item = OrderLineItemSpec(706, 29, IVORY_M, {"front": "https://images.printify.test/x.png"})
    return OrderSpec(external_id=str(RECEIPT), line_items=(item,), address_to=address)


def test_the_order_names_the_garment_profile_s_provider_not_the_shop_s_preferred(
    workspace: Workspace, store: OrderStore
) -> None:
    """design.md, *Fulfilment*: Printify Choice may reroute an order, so it names the garment
    profile's provider; the shop's preferred provider is only a default for new listings."""
    edit_garment_profile(workspace.root, GARMENT_PROFILE, print_provider="SwiftPOD")
    catalog = a_catalog()
    catalog_providers = [
        PrintProvider(id=29, title="Monster Digital"),
        PrintProvider(id=39, title="SwiftPOD"),
    ]
    printify = Printify(
        FakeCatalogClient(
            catalog.blueprints(),
            {706: catalog_providers},
            {(706, 29): variants(), (706, 39): variants()},
        )
    )
    finishing_order(store, RECEIPT, key_design())

    _place(store, printify)

    [spec] = printify.orders.created
    assert spec.line_items[0].print_provider_id == 39


class RefusingOrders(FakePrintifyOrderClient):
    def create_order(self, shop_id: int, spec: OrderSpec) -> str:
        raise PrintifyApiError(400, code=8201, reason="Validation failed")


def test_a_refused_create_blocks_the_order_and_retry_tries_again(
    store: OrderStore, printify: Printify
) -> None:
    finishing_order(store, RECEIPT, key_design())
    refusing = Printify()
    refusing.fulfilment = PrintifyFulfilment(
        uploads=refusing.uploads,
        orders=RefusingOrders(),
        catalog=a_catalog(),
        receipts=refusing.etsy,
    )

    order = _place(store, refusing)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert (order.blocked_reason.cause, order.blocked_reason.resume) == ("printify", "finishing")
    assert "Validation failed" in order.blocked_reason.detail
    assert order.printify_create_started is None
    transitions.retried(store, RECEIPT, at=AT)
    assert _place(store, printify).status == "on_hold_in_printify"


def test_a_colour_the_provider_does_not_make_blocks_the_order(
    store: OrderStore, printify: Printify
) -> None:
    finishing_order(store, RECEIPT, key_design())
    store.update_custom(
        RECEIPT,
        lambda o: o.model_copy(update={"variant": o.variant.model_copy(update={"colour": "Pink"})}),
    )

    order = _place(store, printify)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert "Pink / M" in order.blocked_reason.detail
    assert printify.orders.created == []


def _cancel(store: OrderStore, printify: Printify) -> CustomPart:
    return cancel_printify_order(store.workspace, RECEIPT, printify.fulfilment, at=AT)


def test_a_cancellation_cancels_the_on_hold_printify_order(
    store: OrderStore, printify: Printify
) -> None:
    """design.md, *Flow*: an on-hold Printify order is cancelled through the API."""
    finishing_order(store, RECEIPT, key_design())
    _place(store, printify)
    transitions.cancelled(store, RECEIPT, at=AT + timedelta(hours=1))

    order = _cancel(store, printify)

    assert printify.orders.cancelled == ["fake-order-1"]
    assert order.printify_cancel_needed is False
    notes = [e.payload.get("note") for e in store.events(RECEIPT) if e.kind == "app"]
    assert "Cancelled Printify order 28877318.1 too." in notes


def test_a_cancellation_during_an_unresolved_create_cancels_what_the_lookup_finds(
    store: OrderStore, printify: Printify
) -> None:
    finishing_order(store, RECEIPT, key_design())
    printify.orders.create_order(SHOP_ID, _spec())
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"printify_create_started": AT}))
    transitions.cancelled(store, RECEIPT, at=AT)

    _cancel(store, printify)

    assert printify.orders.cancelled == ["fake-order-1"]


def test_a_cancellation_waits_while_printify_is_still_costing_the_order(
    store: OrderStore, printify: Printify
) -> None:
    """A real API order reads ``cost-calculation`` after ``pending`` (2026-12-03): not yet
    cancellable, and not yet made, so the next run cancels it."""
    finishing_order(store, RECEIPT, key_design())
    _place(store, printify)
    live = printify.orders.get_order(SHOP_ID, "fake-order-1")
    assert live is not None
    printify.orders.seed_order(SHOP_ID, live.model_copy(update={"status": "cost-calculation"}))
    transitions.cancelled(store, RECEIPT, at=AT)

    order = _cancel(store, printify)

    assert printify.orders.cancelled == []
    assert order.printify_cancel_needed is True
    assert [e for e in store.events(RECEIPT) if e.kind == "warning"] == []


def test_an_order_printify_already_makes_is_flagged_to_the_seller_not_cancelled(
    store: OrderStore, printify: Printify
) -> None:
    """The seller approved it in Printify before the hourly check saw it."""
    finishing_order(store, RECEIPT, key_design())
    _place(store, printify)
    printify.orders.submit(SHOP_ID, "fake-order-1")
    transitions.cancelled(store, RECEIPT, at=AT)

    order = _cancel(store, printify)

    assert printify.orders.cancelled == []
    assert order.printify_cancel_needed is False
    [warning] = [e.payload for e in store.events(RECEIPT) if e.kind == "warning"]
    assert warning["title"] == (
        "Printify order 28877318.1 is already in-production: cancel it in Printify yourself"
    )
