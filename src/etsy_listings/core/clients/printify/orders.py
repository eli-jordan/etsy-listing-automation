"""A Printify shop's orders: the API orders custom listings place, held for the
seller's approval, and the shipments Printify reports on them.

Shapes are spikes 3 and 4's (spike report, *Spikes 3 and 4*): an API order
reads ``pending`` and then ``on-hold`` within 90 seconds, its external id comes
back as ``metadata.shop_order_id``, every order creates a product named on its
line item, and shipments come one per line item, repeating the tracking number.

Nothing here sends an order to production: that is the seller's click in
Printify (design.md, *Fulfilment*).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from itertools import takewhile
from typing import Any, Final, Protocol

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from etsy_listings.core.clients.printify.carriers import etsy_carrier_name
from etsy_listings.core.clients.printify.transport import (
    HTTP_NOT_FOUND,
    PrintifyApiError,
    Transport,
)

HTTP_SERVER_ERROR = 500

ORDERS_PAGE_SIZE = 10
"""What the spike's unbounded read returned per page. Printify lists newest
first, so a just-created order is on the first page."""
RECENT_ORDERS_PAGE_SIZE = 50
"""Printify's ceiling on ``limit`` for the orders list."""


class ShippingAddress(BaseModel):
    """Where the order goes. ``country`` is an ISO code when sent and comes
    back as the country's name."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    first_name: str
    last_name: str
    email: str | None = None
    phone: str | None = None
    country: str
    region: str | None = None
    address1: str
    address2: str | None = None
    city: str
    zip: str
    company: str | None = None


class OrderLineItem(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    id: str
    product_id: str | None = None
    """The product Printify created for this order, unpublished in the shop
    (spike 3). The app deletes it once the return window has passed."""
    blueprint_id: int
    print_provider_id: int
    variant_id: int
    quantity: int = 1
    status: str = ""
    cost: int = 0
    shipping_cost: int = 0
    """Not what the order charges for shipping: see :attr:`Order.total_shipping`."""
    estimated_ship_at: str | None = None
    """When Printify expects to ship it. Only a single order's read has it, never the list."""
    fulfilled_at: str | None = None


class Shipment(BaseModel):
    """A package Printify reports. ``carrier`` is Printify's code, not
    normalised (``UPS_MAIL_INNOVATIONS`` on real orders, ``usps`` in the
    docs)."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    carrier: str
    number: str
    url: str | None = None
    """Printify's AfterShip tracking page."""
    delivered_at: str | None = None
    line_item_ids: tuple[str, ...] = ()

    @property
    def etsy_carrier_name(self) -> str:
        return etsy_carrier_name(self.carrier)


class OrderMetadata(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    order_type: str | None = None
    """``api`` on synced Etsy orders too, so it tells nothing apart (spike 3)."""
    shop_order_id: str | None = None


class Order(BaseModel):
    """A Printify order. ``status`` is Printify's: ``pending``, ``on-hold``,
    ``in-production``, ``fulfilled``, ``canceled`` and others. Money is in the
    shop's currency's cents."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    id: str
    app_order_id: str | None = None
    status: str
    line_items: tuple[OrderLineItem, ...] = ()
    metadata: OrderMetadata = OrderMetadata()
    address_to: ShippingAddress | None = None
    total_price: int = 0
    total_shipping: int = 0
    """What the order charges for shipping; the line items' ``shipping_cost``
    does not add up to it (spike 3: 535 against 495)."""
    created_at: str | None = None
    sent_to_production_at: str | None = None
    fulfilled_at: str | None = None
    sales_channel_type_id: int | None = None
    shipments: tuple[Shipment, ...] = ()
    """One entry per line item, repeating the tracking number when the items
    share a package (spike 3)."""

    @property
    def distinct_shipments(self) -> tuple[Shipment, ...]:
        """One shipment per tracking number, in the order first reported,
        naming every line item in it: what to post to Etsy, once each."""
        packages: dict[str, Shipment] = {}
        for shipment in self.shipments:
            seen = packages.get(shipment.number)
            if seen is None:
                packages[shipment.number] = shipment
                continue
            merged = seen.line_item_ids + tuple(
                i for i in shipment.line_item_ids if i not in seen.line_item_ids
            )
            packages[shipment.number] = seen.model_copy(update={"line_item_ids": merged})
        return tuple(packages.values())

    @property
    def external_id(self) -> str | None:
        """The ``external_id`` the order was created with; an Etsy receipt id on orders
        Printify synced from Etsy."""
        return self.metadata.shop_order_id

    @property
    def delivered_at(self) -> datetime | None:
        """When the last package arrived, once the carrier reported every one delivered."""
        stamps = [printify_time(s.delivered_at) for s in self.shipments]
        if not stamps or any(stamp is None for stamp in stamps):
            return None
        return max(stamp for stamp in stamps if stamp is not None)


def printify_time(text: str | None) -> datetime | None:
    """Printify's ``2026-12-01 10:00:00+00:00``; ``None`` for no time or one that doesn't read."""
    if not text:
        return None
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


BEFORE_ON_HOLD: Final = frozenset({"pending", "cost-calculation"})
"""A new API order's statuses before ``on-hold``: ``pending`` for up to 90 seconds (spike 3),
then ``cost-calculation``, as the first real order from the app read (2026-12-03). Printify
cancels from neither, and neither is the seller's approval."""

STANDARD_SHIPPING = 1
"""Printify's ``shipping_method`` for standard shipping, as the spike sent."""


@dataclass(frozen=True)
class OrderLineItemSpec:
    """One garment: the catalog blueprint, the provider that prints it (the
    garment profile's, named explicitly because Printify Choice may otherwise
    reroute it, design.md *Fulfilment*), and the variant."""

    blueprint_id: int
    print_provider_id: int
    variant_id: int
    print_areas: Mapping[str, str]
    """Position (``front``) to the print file's URL. Printify downloads it
    during the create call and refuses the order if it cannot (spike 3)."""
    quantity: int = 1

    def body(self) -> dict[str, Any]:
        return {
            "blueprint_id": self.blueprint_id,
            "print_provider_id": self.print_provider_id,
            "variant_id": self.variant_id,
            "quantity": self.quantity,
            "print_areas": dict(self.print_areas),
        }


@dataclass(frozen=True)
class OrderSpec:
    external_id: str
    """The Etsy receipt id: how a create that timed out is found again, and
    what the seller reads in Printify's order list beside synced orders."""
    line_items: tuple[OrderLineItemSpec, ...]
    address_to: ShippingAddress
    shipping_method: int = STANDARD_SHIPPING
    label: str | None = None
    """Shown in Printify's order list; the external id when unset."""

    def body(self) -> dict[str, Any]:
        return {
            "external_id": self.external_id,
            "label": self.label or self.external_id,
            "line_items": [item.body() for item in self.line_items],
            "shipping_method": self.shipping_method,
            "is_printify_express": False,
            "is_economy_shipping": False,
            # The buyer hears about shipping from Etsy when the app posts the
            # tracking; a second email from Printify would be noise.
            "send_shipping_notification": False,
            "address_to": self.address_to.model_dump(exclude_none=True),
        }


class OrderCreateUncertainError(RuntimeError):
    """The create call timed out or failed on Printify's side, so the order
    may exist. Look it up by external id before creating it again (technical
    design, *Idempotency*): ``POST`` has no idempotency key and is never
    retried."""

    def __init__(self, external_id: str) -> None:
        self.external_id = external_id
        super().__init__(
            f"Printify may or may not have created the order for {external_id}; "
            "look it up by external id before trying again"
        )


class PrintifyOrderClient(Protocol):
    """Orders in one Printify shop. There is no way to send an order to
    production: the seller approves each one in Printify."""

    def create_order(self, shop_id: int, spec: OrderSpec) -> str:
        """Create the order on hold and return its id. Raises
        :class:`OrderCreateUncertainError` when the outcome is unknown."""
        ...

    def get_order(self, shop_id: int, order_id: str) -> Order | None: ...

    def orders_by_external_id(self, shop_id: int, external_id: str) -> list[Order]:
        """Every order created with ``external_id``, newest first: none, one,
        or the duplicates a lookup exists to prevent."""
        ...

    def orders_since(self, shop_id: int, since: datetime) -> list[Order]:
        """Every order created at or after ``since``, synced Etsy orders included, newest
        first."""
        ...

    def cancel_order(self, shop_id: int, order_id: str) -> Order:
        """Cancel an order Printify still holds. Printify's docs accept only
        ``on-hold`` and ``payment-not-received``; any other state is a
        ``PrintifyApiError``."""
        ...


class HttpPrintifyOrderClient(PrintifyOrderClient):
    def __init__(self, transport: Transport) -> None:
        self._transport = transport

    def create_order(self, shop_id: int, spec: OrderSpec) -> str:
        try:
            response = self._transport.request(
                "POST", f"/v1/shops/{shop_id}/orders.json", json=spec.body()
            )
        except httpx.TransportError as exc:
            raise OrderCreateUncertainError(spec.external_id) from exc
        except PrintifyApiError as exc:
            if exc.status_code >= HTTP_SERVER_ERROR:
                raise OrderCreateUncertainError(spec.external_id) from exc
            raise
        return str(response.json()["id"])

    def get_order(self, shop_id: int, order_id: str) -> Order | None:
        """The order, or ``None`` if the shop has no order with that id."""
        try:
            response = self._transport.get(f"/v1/shops/{shop_id}/orders/{order_id}.json")
        except PrintifyApiError as exc:
            if exc.status_code == HTTP_NOT_FOUND:
                return None
            raise
        return Order.model_validate(response.json())

    def orders_by_external_id(self, shop_id: int, external_id: str) -> list[Order]:
        """Printify has no filter on external id, so this reads every page of
        the shop's orders, synced Etsy orders included."""
        found: list[Order] = []
        page = 1
        while True:
            body: Any = self._transport.get(
                f"/v1/shops/{shop_id}/orders.json",
                params={"page": page, "limit": ORDERS_PAGE_SIZE},
            ).json()
            rows = body.get("data", [])
            found.extend(_matching(rows, external_id))
            if not rows or page >= int(body.get("last_page", page)):
                return found
            page += 1

    def orders_since(self, shop_id: int, since: datetime) -> list[Order]:
        """Printify lists newest first, so the pages stop at the first order older than
        ``since``."""
        found: list[Order] = []
        page = 1
        while True:
            body: Any = self._transport.get(
                f"/v1/shops/{shop_id}/orders.json",
                params={"page": page, "limit": RECENT_ORDERS_PAGE_SIZE},
            ).json()
            rows = body.get("data", [])
            recent = list(takewhile(lambda row: not _created_before(row, since), rows))
            found.extend(order for row in recent if (order := _parsed(row)) is not None)
            if len(recent) < len(rows) or not rows or page >= int(body.get("last_page", page)):
                return found
            page += 1

    def cancel_order(self, shop_id: int, order_id: str) -> Order:
        response = self._transport.request(
            "POST", f"/v1/shops/{shop_id}/orders/{order_id}/cancel.json"
        )
        return Order.model_validate(response.json())


def _created_before(row: Any, since: datetime) -> bool:
    created = printify_time(row.get("created_at") if isinstance(row, dict) else None)
    return created is not None and created < since


def _parsed(row: Any) -> Order | None:
    """``None`` for a row that doesn't parse: an old synced order with a null zip or name."""
    try:
        return Order.model_validate(row)
    except ValidationError:
        return None


def _matching(rows: list[Any], external_id: str) -> list[Order]:
    """Only rows with this external id are parsed: one old synced order Printify answers with
    a null zip or name mustn't make every lookup fail."""
    return [Order.model_validate(row) for row in rows if _external_id(row) == external_id]


def _external_id(row: Any) -> str | None:
    metadata = row.get("metadata") if isinstance(row, dict) else None
    found = metadata.get("shop_order_id") if isinstance(metadata, dict) else None
    return None if found is None else str(found)
