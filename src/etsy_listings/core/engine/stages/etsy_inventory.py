"""The ``etsy_inventory`` stage: a custom listing's size × colour offerings,
written with ``updateListingInventory`` and read back (ADR-0064, which lifts
ADR-0029's ban for custom listings: no Printify product owns their variants).

Prices are the listing's own, resolved as for a stock listing (design.md,
*Custom listing*: price stays as it is), over the cells the Printify catalog
makes. The catalog carries no costs, so the below-cost refusal a stock
listing gets from its Printify product has nothing to check here."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.listings import (
    InventoryWrite,
    ProductWrite,
    PropertyChoice,
    ensure_processing_profile,
)
from etsy_listings.core.clients.etsy.models import Inventory
from etsy_listings.core.config.money import Money
from etsy_listings.core.engine.change import Change, Drift, FieldChange, PriceChange, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages import etsy_target
from etsy_listings.core.engine.stages.gates import (
    check_custom_garment,
    check_garment_profile_chosen,
)
from etsy_listings.core.engine.stages.printify_product import resolve_variant_pricing
from etsy_listings.core.engine.stages.product_document import money

NO_SHOP_CONSEQUENCE = "this custom listing's sizes and colours will not be set on Etsy"

SIZE_PROPERTY: Final = 62809790533
SIZE_SCALE: Final = 51
"""Etsy's size property on the T-shirts category with its unisex letter
scale, as spike 8 wrote and read them."""
COLOUR_PROPERTY: Final = 514
"""One of Etsy's two custom properties, so colour can hold the garment's own
names ("Blue Jean"), which Etsy's colour list lacks (spike 8)."""

QUANTITY: Final = 999
"""Per size and colour, as on the listings Printify creates: with no
``quantity_on_property`` Etsy reads one shared stock of 999 for the whole
listing (the first real custom deploy, 2026-12-03)."""
SKU_LENGTH: Final = 32
"""Etsy's limit on a SKU."""


class AppliedOffer(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    size: str
    colour: str
    """Printify's name, as Etsy shows it."""
    price: int
    """Minor units of the shop's currency."""


class AppliedEtsyInventory(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    currency: str
    offers: tuple[AppliedOffer, ...]


@dataclass(frozen=True)
class EtsyInventoryDesired:
    inventory: AppliedEtsyInventory
    colour_slugs: dict[str, str]
    """The listing's slug per colour name, for each product's SKU."""


class EtsyInventoryStage(Stage[EtsyInventoryDesired, AppliedEtsyInventory, Inventory]):
    name = "etsy_inventory"
    local = False
    group: str | None = None
    applied_model = AppliedEtsyInventory

    @override
    def desired(
        self, ctx: RunContext, listing: str, applied: AppliedEtsyInventory | None
    ) -> EtsyInventoryDesired | Blocked:
        del applied
        blocked = etsy_target.check_etsy_shop(ctx, consequence=NO_SHOP_CONSEQUENCE)
        if blocked is not None:
            return blocked
        config = ctx.workspace.load_listing(listing)
        blocked = check_garment_profile_chosen(config.garment_profile) or check_custom_garment(
            config, ctx.workspace.load_garment_profile(config.garment_profile)
        )
        if blocked is not None:
            return blocked
        pricing = resolve_variant_pricing(ctx, listing)
        offers = tuple(
            AppliedOffer(
                size=variant.size,
                colour=pricing.colour_names[variant.colour_slug],
                price=variant.price,
            )
            for variant in pricing.variants
        )
        return EtsyInventoryDesired(
            inventory=AppliedEtsyInventory(
                currency=ctx.workspace.defaults.etsy.currency, offers=offers
            ),
            colour_slugs={name: slug for slug, name in pricing.colour_names.items()},
        )

    @override
    def read_live(
        self, ctx: RunContext, listing: str, lock: Lockfile, applied: AppliedEtsyInventory | None
    ) -> Inventory | None:
        del listing, applied
        listing_id = etsy_target.etsy_listing_id(lock)
        if listing_id is None:
            return None
        return ctx.require_etsy().get_listing_inventory(listing_id)

    @override
    def plan(
        self,
        desired: EtsyInventoryDesired,
        applied: AppliedEtsyInventory | None,
        live: Inventory | None,
    ) -> Verdict:
        if applied is None:
            return Verdict.work("writing the custom listing's sizes, colours and prices")
        changes = _changes(desired.inventory, applied)
        if changes:
            return Verdict.work("the custom listing's prices changed", changes=changes)
        found = _drift(applied, live)
        if found:
            return Verdict.work("Etsy's offerings differ from what was written", drift=found)
        return Verdict.no_work()

    @override
    def apply(
        self,
        ctx: RunContext,
        desired: EtsyInventoryDesired,
        applied: AppliedEtsyInventory | None,
        live: Inventory | None,
        lock: Lockfile,
    ) -> StageApplyResult:
        del applied, live
        client = ctx.require_etsy()
        listing_id = etsy_target.require_etsy_listing_id(
            lock, to="write the custom listing's inventory"
        )
        listing = client.get_listing(listing_id)
        readiness = ctx.workspace.capture_settings().custom_designs.processing_profile_id
        if readiness is None and listing is not None:
            readiness = listing.readiness_state_id
        if readiness is None:
            shop_id = ctx.workspace.defaults.etsy.require_shop_id()
            readiness = ensure_processing_profile(client, shop_id).readiness_state_id
        ctx.emit(f"writing {len(desired.inventory.offers)} offerings to Etsy listing {listing_id}")
        client.write_inventory(listing_id, _write(desired, readiness))
        return StageApplyResult(applied=desired.inventory.model_dump(mode="json"))


def _write(desired: EtsyInventoryDesired, readiness_state_id: int) -> InventoryWrite:
    currency = desired.inventory.currency
    products = tuple(
        ProductWrite(
            sku=f"{desired.colour_slugs[offer.colour]}-{offer.size}"[:SKU_LENGTH],
            choices=(
                PropertyChoice(SIZE_PROPERTY, "Size", offer.size, scale_id=SIZE_SCALE),
                PropertyChoice(COLOUR_PROPERTY, "Color", offer.colour),
            ),
            price=money(offer.price, currency),
            quantity=QUANTITY,
            readiness_state_id=readiness_state_id,
        )
        for offer in desired.inventory.offers
    )
    both = (SIZE_PROPERTY, COLOUR_PROPERTY)
    return InventoryWrite(
        products=products, price_on_property=both, quantity_on_property=both, sku_on_property=both
    )


def _prices(inventory: AppliedEtsyInventory) -> dict[tuple[str, str], Money]:
    return {
        (offer.colour, offer.size): money(offer.price, inventory.currency)
        for offer in inventory.offers
    }


def _changes(wanted: AppliedEtsyInventory, was: AppliedEtsyInventory) -> tuple[Change, ...]:
    after, before = _prices(wanted), _prices(was)
    if set(after) != set(before):
        return (FieldChange(path="offerings", before=_cells(before), after=_cells(after)),)
    return tuple(
        PriceChange(size=size, before=before[(colour, size)], after=price, color=colour)
        for (colour, size), price in after.items()
        if price != before[(colour, size)]
    )


def _cells(prices: dict[tuple[str, str], Money]) -> list[str]:
    return sorted(f"{colour} {size}" for colour, size in prices)


def _live_prices(live: Inventory) -> dict[tuple[str, str], Money]:
    prices: dict[tuple[str, str], Money] = {}
    for product in live.products:
        offering = next((o for o in product.offerings if not o.is_deleted), None)
        if product.is_deleted or offering is None or offering.price is None:
            continue
        values = {value.property_id: ",".join(value.values) for value in product.property_values}
        cell = (values.get(COLOUR_PROPERTY, ""), values.get(SIZE_PROPERTY, ""))
        prices[cell] = offering.price.to_money()
    return prices


def _drift(was: AppliedEtsyInventory, live: Inventory | None) -> tuple[Drift, ...]:
    if live is None or _live_prices(live) == _prices(was):
        return ()
    return (
        Drift(
            path="inventory",
            last_applied=f"{len(was.offers)} offerings as written",
            live="the offerings on Etsy differ",
        ),
    )
