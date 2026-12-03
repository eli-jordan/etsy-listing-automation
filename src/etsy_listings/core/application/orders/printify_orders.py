"""Fulfilment step 4 and its undoing: an order's Printify order, created on hold, and
cancelled when the order is cancelled on Etsy (technical design, *Print files and
fulfilment*, *Idempotency*; design.md, *Fulfilment*, *Flow*; plan PR 17).

Nothing here sends an order to production: the seller approves it in Printify, as for every
other order. Order submission must stay Manual in the store's settings, since Printify's
auto-approval also sends API orders to production (spike 4).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from pydantic import JsonValue

from etsy_listings.core.clients.etsy.receipts import EtsyReceiptClient, Receipt
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.printify import (
    BEFORE_ON_HOLD,
    CatalogClient,
    OrderCreateUncertainError,
    OrderLineItemSpec,
    OrderSpec,
    PrintifyApiError,
    PrintifyClient,
    PrintifyOrderClient,
    ShippingAddress,
    resolve_blueprint,
    resolve_print_provider,
)
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.orders import Order, OrderStore, new_event, transitions
from etsy_listings.core.orders.events import AppNote, Warned
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

CANCELLABLE = frozenset({"on-hold", "payment-not-received"})
"""The states Printify's docs allow a cancel from."""
UNANSWERED = "Printify didn't answer the create; the app looks it up before retrying"
CREATE_GRACE: Final = timedelta(minutes=10)
"""How long a create that didn't answer is looked for before it is tried again: Printify
downloads the print file during the create, so a slow one can land well after the call."""
_HTTP_SERVER_ERROR = 500
_HTTP_TOO_MANY_REQUESTS = 429


@dataclass(frozen=True)
class PrintifyFulfilment:
    """What step 4 and a cancellation talk to: Printify's uploads, orders and catalog, and the
    Etsy receipt the order ships to."""

    uploads: PrintifyClient
    orders: PrintifyOrderClient
    catalog: CatalogClient
    receipts: EtsyReceiptClient


class _RefusedError(Exception):
    """Printify, Etsy or the workspace refused in a way that repeats until someone fixes it;
    the message is the blocked order's reason."""


def place_printify_order(
    workspace: Workspace, receipt: int, printify: PrintifyFulfilment, *, at: datetime
) -> Order:
    """Step 4, once per order (technical design, *Idempotency*): the order is created only
    while ``printify_order_id`` is empty, with ``external_id`` = receipt id, and a create that
    may have landed is looked up by that id before it is tried again. A refusal blocks the
    order with its reason; a timeout or a busy Printify raises, for the next run to retry."""
    store = OrderStore(workspace)
    order = store.require(receipt)
    if order.status != "finishing":
        raise TransitionRefusedError(receipt, "printify_status", order.status)
    shop_id = workspace.defaults.printify.shop_id
    if shop_id is None:
        return _blocked(store, receipt, "No Printify shop is set in shop.yaml.", at)
    step = _Step(store, printify.orders, shop_id, receipt, at)
    started = order.printify_create_started
    if started is not None:
        if (found := step.find()) is not None:
            return step.on_hold(found.id)
        if at - started < CREATE_GRACE:
            return order
    try:
        spec = _order_spec(workspace, order, printify)
    except _RefusedError as refused:
        return _blocked(store, receipt, str(refused), at)
    return step.create(spec)


@dataclass(frozen=True)
class _Step:
    store: OrderStore
    orders: PrintifyOrderClient
    shop_id: int
    receipt: int
    at: datetime

    def create(self, spec: OrderSpec) -> Order:
        """Marked started before the call, so a timeout or a crash leaves the next run looking
        before it creates."""
        self._started(self.at)
        try:
            order_id = self.orders.create_order(self.shop_id, spec)
        except OrderCreateUncertainError:
            found = self.find()
            if found is None:
                self.store.append(self.receipt, new_event(Warned(title=UNANSWERED), self.at))
                return self.store.require(self.receipt)
            order_id = found.id
        except PrintifyApiError as exc:
            if not _definite(exc.status_code):
                raise
            self._started(None)
            return _blocked(self.store, self.receipt, f"{exc}.", self.at)
        return self.on_hold(order_id)

    def find(self) -> PrintifyOrder | None:
        """The order a create that may have landed made: the first one Printify still has.
        More than one means a create ran twice, so the seller is told which to cancel."""
        found = self.orders.orders_by_external_id(self.shop_id, str(self.receipt))
        live = [o for o in found if o.status != "canceled"]
        if not live:
            return None
        *newer, oldest = live
        if newer:
            title = f"Printify has {len(live)} orders for this receipt: cancel the extra ones there"
            extra: list[JsonValue] = [o.app_order_id or o.id for o in newer]
            warning = new_event(Warned(title=title, orders=extra), self.at)
            self.store.append(self.receipt, warning)
        return oldest

    def on_hold(self, order_id: str) -> Order:
        """Records the Printify order, with its own number when Printify answers with it. An
        order cancelled on Etsy meanwhile keeps the id, so its cancellation cancels this one."""
        try:
            live = self.orders.get_order(self.shop_id, order_id)
        except PrintifyApiError:
            live = None
        label = live.app_order_id if live is not None else None
        try:
            order = transitions.printify_status(
                self.store,
                self.receipt,
                status="on_hold",
                printify_order_id=order_id,
                label=label,
                at=self.at,
            )
        except TransitionRefusedError:
            ids = {"printify_order_id": order_id, "printify_order_label": label}
            return self.store.update(self.receipt, lambda o: o.model_copy(update=ids))
        note = f"Uploaded the print file and created Printify order {label or order_id} on hold."
        self.store.append(self.receipt, new_event(AppNote(note=note), self.at))
        return order

    def _started(self, at: datetime | None) -> None:
        self.store.update(
            self.receipt, lambda o: o.model_copy(update={"printify_create_started": at})
        )


def _order_spec(workspace: Workspace, order: Order, printify: PrintifyFulfilment) -> OrderSpec:
    """The garment profile's blueprint and provider, named explicitly because Printify Choice
    may otherwise reroute the order (design.md, *Fulfilment*; spike report, *Decisions for the
    seller* 2), the ordered variant, the uploaded print file and the receipt's address.
    Uploading first matters: Printify fetches the print area's URL during the create call and
    refuses the order if it cannot (spike 3)."""
    try:
        listing = workspace.load_listing(order.listing)
        profile = workspace.load_garment_profile(listing.garment_profile)
        catalog = printify.catalog
        blueprint = resolve_blueprint(
            profile.blueprint.brand, profile.blueprint.model, catalog.blueprints()
        )
        provider = resolve_print_provider(
            profile.print_provider, catalog.print_providers(blueprint.id)
        )
        variants = catalog.variants(blueprint.id, provider.id).variants
        address = _address(_receipt(workspace, order.receipt, printify.receipts))
        folder = workspace.order_dir(order.receipt) / layout.ORDER_PRINT_DIR
        printed = (folder / layout.ORDER_PRINT_FILE).read_bytes()
        upload = printify.uploads.upload_image(f"{order.receipt}-print.png", printed)
    except (PrintifyApiError, EtsyApiError) as exc:
        if not _definite(exc.status_code):
            raise
        raise _RefusedError(f"{exc}.") from exc
    except (UserFacingError, OSError) as exc:
        raise _RefusedError(f"{exc}.") from exc
    wanted = (order.variant.colour, order.variant.size)
    variant = next((v for v in variants if (v.options.color, v.options.size) == wanted), None)
    if variant is None:
        raise _RefusedError(
            f"{provider.title} doesn't make {profile.blueprint} in "
            f"{order.variant.colour} / {order.variant.size}."
        )
    if upload.preview_url is None:
        raise _RefusedError("Printify's upload gave no URL to print the file from.")
    item = OrderLineItemSpec(
        blueprint_id=blueprint.id,
        print_provider_id=provider.id,
        variant_id=variant.id,
        print_areas={profile.placeholder: upload.preview_url},
        quantity=order.quantity,
    )
    return OrderSpec(external_id=str(order.receipt), line_items=(item,), address_to=address)


def _receipt(workspace: Workspace, receipt: int, receipts: EtsyReceiptClient) -> Receipt:
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        raise _RefusedError("No Etsy shop is set in shop.yaml, so the address can't be read.")
    return receipts.get_receipt(shop_id, receipt)


def _address(receipt: Receipt) -> ShippingAddress:
    """The receipt's address (spike 1). Etsy gives no buyer email, and the buyer hears about
    shipping from Etsy, so none is sent."""
    first, _, last = receipt.name.strip().partition(" ")
    return ShippingAddress(
        first_name=first,
        last_name=last.strip(),
        country=receipt.country_iso,
        region=receipt.state or None,
        address1=receipt.first_line,
        address2=receipt.second_line or None,
        city=receipt.city,
        zip=receipt.zip,
    )


def cancel_printify_order(
    workspace: Workspace, receipt: int, printify: PrintifyFulfilment, *, at: datetime
) -> Order:
    """design.md, *Flow*: a cancellation cancels an on-hold Printify order through the API, and
    one Printify already makes is flagged to the seller. One not yet on hold (``pending``,
    ``cost-calculation``) is left for the next run, since Printify cancels only from on hold."""
    store = OrderStore(workspace)
    order = store.require(receipt)
    shop_id = workspace.defaults.printify.shop_id
    if not order.printify_cancel_needed or shop_id is None:
        return order
    held = _held(order, printify.orders, shop_id)
    if any(o.status in BEFORE_ON_HOLD for o in held):
        return order
    for live in held:
        name = live.app_order_id or live.id
        if live.status in CANCELLABLE:
            printify.orders.cancel_order(shop_id, live.id)
            store.append(
                receipt, new_event(AppNote(note=f"Cancelled Printify order {name} too."), at)
            )
        elif live.status != "canceled":
            title = (
                f"Printify order {name} is already {live.status}: cancel it in Printify yourself"
            )
            store.append(receipt, new_event(Warned(title=title), at))
    return store.update(receipt, lambda o: o.model_copy(update={"printify_cancel_needed": False}))


def _held(order: Order, orders: PrintifyOrderClient, shop_id: int) -> list[PrintifyOrder]:
    """The Printify orders a cancelled order may have: its recorded one, or what a create that
    never resolved may have made."""
    if order.printify_order_id is not None:
        live = orders.get_order(shop_id, order.printify_order_id)
        return [] if live is None else [live]
    if order.printify_create_started is not None:
        return orders.orders_by_external_id(shop_id, str(order.receipt))
    return []


def _blocked(store: OrderStore, receipt: int, detail: str, at: datetime) -> Order:
    return transitions.blocked(store, receipt, cause="printify", detail=detail, at=at)


def _definite(status_code: int) -> bool:
    """A refusal that repeats until someone fixes it; a 5xx or a rate limit may pass."""
    return status_code < _HTTP_SERVER_ERROR and status_code != _HTTP_TOO_MANY_REQUESTS
