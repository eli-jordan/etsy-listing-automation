"""In-memory Printify clients for the behaviour suite. No network, ever."""

from __future__ import annotations

import hashlib
from datetime import datetime
from typing import Literal, override

from etsy_listings.core.clients.printify.models import (
    Blueprint,
    PrintProvider,
    Product,
    ProductExternal,
    ProductSpec,
    ProductVariant,
    ShippingRates,
    Shop,
    Upload,
    UsdCents,
    VariantSet,
)
from etsy_listings.core.clients.printify.orders import (
    Order,
    OrderCreateUncertainError,
    OrderLineItem,
    OrderMetadata,
    OrderSpec,
    PrintifyOrderClient,
    Shipment,
    printify_time,
)
from etsy_listings.core.clients.printify.protocol import CatalogClient, PrintifyClient
from etsy_listings.core.clients.printify.transport import (
    HTTP_NOT_FOUND,
    PrintifyApiError,
    PrintifyAuthError,
)


class FakeCatalogClient(CatalogClient):
    def __init__(
        self,
        blueprints: list[Blueprint],
        providers_by_blueprint: dict[int, list[PrintProvider]],
        variants_by_key: dict[tuple[int, int], VariantSet],
        shipping_by_key: dict[tuple[int, int], ShippingRates] | None = None,
        *,
        all_providers: list[PrintProvider] | None = None,
    ) -> None:
        self._blueprints = blueprints
        self._all_providers = all_providers
        self._providers_by_blueprint = providers_by_blueprint
        self._variants_by_key = variants_by_key
        self._shipping_by_key = shipping_by_key or {}

    @override
    def blueprints(self) -> list[Blueprint]:
        return list(self._blueprints)

    @override
    def print_providers(self, blueprint_id: int) -> list[PrintProvider]:
        return list(self._providers_by_blueprint.get(blueprint_id, []))

    @override
    def all_print_providers(self) -> list[PrintProvider]:
        if self._all_providers is not None:
            return list(self._all_providers)
        seen: dict[int, PrintProvider] = {}
        for providers in self._providers_by_blueprint.values():
            for provider in providers:
                seen.setdefault(provider.id, provider)
        return list(seen.values())

    @override
    def variants(self, blueprint_id: int, provider_id: int) -> VariantSet:
        key = (blueprint_id, provider_id)
        if key not in self._variants_by_key:
            raise KeyError(
                f"no fixture variants for blueprint={blueprint_id} provider={provider_id}"
            )
        return self._variants_by_key[key]

    @override
    def shipping(self, blueprint_id: int, provider_id: int) -> ShippingRates:
        key = (blueprint_id, provider_id)
        if key not in self._shipping_by_key:
            raise KeyError(
                f"no fixture shipping for blueprint={blueprint_id} provider={provider_id}"
            )
        return self._shipping_by_key[key]


BLUEPRINT_MATRIX_PADDING = (900001, 900002, 900003)
"""Variant ids no test asks for, present on every product this fake creates.

The real API returns 238 variants for a product created with 6. Three is
enough to make the same mistakes fail: a comparison against the raw variant
list, or an update whose print areas cover only what changed.
"""


class FakePrintifyClient(PrintifyClient):
    def __init__(
        self,
        shops: list[Shop] | None = None,
        *,
        auth_fails: bool = False,
    ) -> None:
        self._shops = list(shops or [])
        self.auth_fails = auth_fails
        self.products: dict[str, Product] = {}
        self.uploads: dict[str, bytes] = {}
        self.shops_calls = 0
        self.created: list[ProductSpec] = []
        self.updated: list[ProductSpec] = []
        self.deleted: list[str] = []
        self.published: list[tuple[str, dict[str, bool]]] = []
        self.visible_at_publish: list[bool] = []
        """The product's ``visible`` flag at each `publish` call, in order --
        what the real Printify copies onto the Etsy listing's state."""
        self.visibility_writes: list[tuple[str, bool]] = []
        self.publishing_failed_calls: list[str] = []
        self._next_product = 0
        self.publish_external: dict[str, ProductExternal] = {}
        """What `publish` should attach to a product's `external`, keyed by
        product id -- the fake's stand-in for Printify's asynchronous publish
        completing. Unset means `publish` does not (yet) unlock the product,
        which is what a stuck-lock/timeout test seeds."""

    @override
    def shops(self) -> list[Shop]:
        self.shops_calls += 1
        if self.auth_fails:
            raise PrintifyAuthError(401)
        return list(self._shops)

    @override
    def upload_image(self, file_name: str, contents: bytes) -> Upload:
        """Content-addressed like the real one, so a needless re-upload shows."""
        upload_id = hashlib.sha256(contents).hexdigest()[:24]
        self.uploads[upload_id] = contents
        return Upload(
            id=upload_id,
            file_name=file_name,
            width=4200,
            height=4800,
            preview_url=f"https://images.printify.test/{upload_id}.png",
        )

    @override
    def get_product(self, shop_id: int, product_id: str) -> Product | None:
        return self.products.get(product_id)

    @override
    def create_product(self, shop_id: int, spec: ProductSpec) -> Product:
        self._next_product += 1
        product_id = f"fake-product-{self._next_product}"
        product = Product(
            id=product_id,
            title=spec.title,
            description=spec.description,
            blueprint_id=spec.blueprint_id,
            print_provider_id=spec.print_provider_id,
            variants=self._matrix(spec.variants),
            print_areas=spec.print_areas,
            visible=False,
        )
        self.products[product_id] = product
        self.created.append(spec)
        return product

    @override
    def update_product(
        self, shop_id: int, product_id: str, spec: ProductSpec, *, live: Product
    ) -> Product:
        """Merges variants by id as measured: one absent from the spec keeps
        its state."""
        merged = {variant.id: (variant.price, variant.is_enabled) for variant in live.variants}
        for variant_id, price in spec.variants.items():
            merged[variant_id] = (price, True)
        for variant in live.variants:
            if variant.is_enabled and variant.id not in spec.variants:
                merged[variant.id] = (merged[variant.id][0], False)

        product = live.model_copy(
            update={
                "title": spec.title,
                "description": spec.description,
                "variants": tuple(
                    ProductVariant(id=vid, price=price, is_enabled=enabled)
                    for vid, (price, enabled) in merged.items()
                ),
                "print_areas": spec.print_areas,
            }
        )
        self.products[product_id] = product
        self.updated.append(spec)
        return product

    @override
    def delete_product(self, shop_id: int, product_id: str) -> None:
        self.products.pop(product_id, None)
        self.deleted.append(product_id)

    @override
    def set_visible(self, shop_id: int, product_id: str, *, visible: bool) -> None:
        self.visibility_writes.append((product_id, visible))
        product = self.products.get(product_id)
        if product is not None:
            self.products[product_id] = product.model_copy(update={"visible": visible})

    @override
    def publish(self, shop_id: int, product_id: str, sync_flags: dict[str, bool]) -> None:
        """Lands at once with ``publish_external[product_id]``; without one the
        product stays ``is_locked`` forever (the timeout path)."""
        self.published.append((product_id, dict(sync_flags)))
        product = self.products.get(product_id)
        if product is None:
            return
        self.visible_at_publish.append(product.visible)
        external = self.publish_external.get(product_id)
        self.products[product_id] = product.model_copy(
            update={"is_locked": external is None, "external": external}
        )

    @override
    def publishing_failed(self, shop_id: int, product_id: str, *, reason: str) -> None:
        self.publishing_failed_calls.append(product_id)
        product = self.products.get(product_id)
        if product is not None:
            self.products[product_id] = product.model_copy(update={"is_locked": False})

    @override
    def find_product_by_copy(self, shop_id: int, *, title: str, description: str) -> str | None:
        for product in self.products.values():
            if (
                not product.is_deleted
                and product.title == title
                and product.description == description
            ):
                return product.id
        return None

    @staticmethod
    def _matrix(wanted: dict[int, int]) -> tuple[ProductVariant, ...]:
        enabled = [
            ProductVariant(id=vid, price=price, is_enabled=True, cost=UsdCents(1304))
            for vid, price in wanted.items()
        ]
        padding = [
            ProductVariant(id=vid, price=1304, is_enabled=False, cost=UsdCents(1304))
            for vid in BLUEPRINT_MATRIX_PADDING
            if vid not in wanted
        ]
        return tuple(enabled + padding)


CANCELLABLE = frozenset({"on-hold", "payment-not-received"})
"""The states Printify's docs allow a cancel from."""

SPIKE_LINE_ITEM_COST = 1304
SPIKE_LINE_ITEM_SHIPPING = 495
SPIKE_ORDER_SHIPPING = 535
"""Spike 3's order, S / White on blueprint 706 to the US. The order's shipping
is not the line items' sum, so a caller that adds those up shows."""


class FakePrintifyOrderClient(PrintifyOrderClient):
    """Printify's orders as spikes 3 and 4 saw them, held in memory (plan P4).

    A created order reads ``on-hold`` at once (the real one is ``pending`` for
    up to 90 seconds first), is numbered ``<shop id>.<n>`` as Printify numbers
    them, and adds a product to ``products`` when given one,
    titled as Printify titles it. Nothing moves an order to production but
    :meth:`submit`, the seller's click in Printify.
    """

    def __init__(self, *, products: FakePrintifyClient | None = None) -> None:
        self._orders: dict[tuple[int, str], Order] = {}
        self._products = products
        self._next = 0
        self.created: list[OrderSpec] = []
        self.cancelled: list[str] = []
        self.create_times_out: Literal["landed", "lost"] | None = None
        """Fail the next create with :class:`OrderCreateUncertainError`, once:
        ``landed`` after making the order, ``lost`` before."""

    def seed_order(self, shop_id: int, order: Order) -> None:
        self._orders[(shop_id, order.id)] = order

    @override
    def create_order(self, shop_id: int, spec: OrderSpec) -> str:
        outcome, self.create_times_out = self.create_times_out, None
        if outcome == "lost":
            raise OrderCreateUncertainError(spec.external_id)
        self._next += 1
        order = Order(
            id=f"fake-order-{self._next}",
            app_order_id=f"{shop_id}.{self._next}",
            status="on-hold",
            line_items=tuple(self._line_item(spec, index) for index in range(len(spec.line_items))),
            metadata=OrderMetadata(order_type="api", shop_order_id=spec.external_id),
            address_to=spec.address_to,
            total_price=SPIKE_LINE_ITEM_COST * sum(i.quantity for i in spec.line_items),
            total_shipping=SPIKE_ORDER_SHIPPING,
            sales_channel_type_id=2,
        )
        self._orders[(shop_id, order.id)] = order
        self.created.append(spec)
        if outcome == "landed":
            raise OrderCreateUncertainError(spec.external_id)
        return order.id

    def _line_item(self, spec: OrderSpec, index: int) -> OrderLineItem:
        item = spec.line_items[index]
        product_id = f"fake-order-product-{self._next}-{index + 1}"
        if self._products is not None:
            name = f"{spec.address_to.first_name} {spec.address_to.last_name}"
            self._products.products[product_id] = Product(
                id=product_id,
                title=f"API {spec.external_id} - {name}",
                blueprint_id=item.blueprint_id,
                print_provider_id=item.print_provider_id,
            )
        return OrderLineItem(
            id=f"fake-line-item-{self._next}-{index + 1}",
            product_id=product_id,
            blueprint_id=item.blueprint_id,
            print_provider_id=item.print_provider_id,
            variant_id=item.variant_id,
            quantity=item.quantity,
            status="on-hold",
            cost=SPIKE_LINE_ITEM_COST,
            shipping_cost=SPIKE_LINE_ITEM_SHIPPING,
        )

    @override
    def get_order(self, shop_id: int, order_id: str) -> Order | None:
        return self._orders.get((shop_id, order_id))

    @override
    def orders_by_external_id(self, shop_id: int, external_id: str) -> list[Order]:
        """Newest first, as Printify lists them."""
        return [
            order
            for (shop, _), order in reversed(self._orders.items())
            if shop == shop_id and order.external_id == external_id
        ]

    @override
    def orders_since(self, shop_id: int, since: datetime) -> list[Order]:
        """Newest first, as Printify lists them; an order with no ``created_at`` counts as
        new."""
        found = [
            order
            for (shop, _), order in self._orders.items()
            if shop == shop_id and not _created_before(order, since)
        ]
        return sorted(found, key=lambda o: o.created_at or "", reverse=True)

    @override
    def cancel_order(self, shop_id: int, order_id: str) -> Order:
        order = self._order(shop_id, order_id)
        if order.status not in CANCELLABLE:
            raise PrintifyApiError(
                400, code=None, reason=f"An order in {order.status!r} cannot be canceled"
            )
        self.cancelled.append(order_id)
        return self._set_status(shop_id, order, "canceled")

    def submit(self, shop_id: int, order_id: str) -> Order:
        """The seller approves the order in Printify."""
        order = self._order(shop_id, order_id)
        return self._set_status(
            shop_id, order, "in-production", sent_to_production_at="2026-12-03 10:00:00+00:00"
        )

    def ship(self, shop_id: int, order_id: str, *, carrier: str, number: str) -> Order:
        """Printify reaches Ready to ship: one shipment entry per line item,
        repeating the tracking number, as on the shop's real orders."""
        order = self._order(shop_id, order_id)
        shipments = order.shipments + tuple(
            Shipment(
                carrier=carrier,
                number=number,
                url=f"https://easyordertracking.aftership.com/{number}",
                line_item_ids=(item.id,),
            )
            for item in order.line_items
        )
        shipped = order.model_copy(update={"shipments": shipments})
        return self._set_status(shop_id, shipped, "fulfilled")

    def _order(self, shop_id: int, order_id: str) -> Order:
        order = self._orders.get((shop_id, order_id))
        if order is None:
            raise PrintifyApiError(HTTP_NOT_FOUND, code=None, reason="Not found")
        return order

    def _set_status(self, shop_id: int, order: Order, status: str, **fields: str) -> Order:
        items = tuple(item.model_copy(update={"status": status}) for item in order.line_items)
        updated = order.model_copy(update={"status": status, "line_items": items, **fields})
        self._orders[(shop_id, order.id)] = updated
        return updated


def _created_before(order: Order, since: datetime) -> bool:
    created = printify_time(order.created_at)
    return created is not None and created < since
