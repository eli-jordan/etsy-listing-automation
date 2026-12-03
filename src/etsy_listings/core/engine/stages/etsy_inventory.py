"""The ``etsy_inventory`` stage: a custom listing's size × colour offerings,
written with ``updateListingInventory`` and read back (ADR-0064, which lifts
ADR-0029's ban for custom listings: no Printify product owns their variants).

Prices are the listing's own, resolved as for a stock listing (design.md,
*Custom listing*: price stays as it is), over the cells the Printify catalog
makes. The catalog carries no costs, so the below-cost refusal a stock
listing gets from its Printify product has nothing to check here."""

from __future__ import annotations

from dataclasses import dataclass
from typing import override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.listings import ensure_processing_profile
from etsy_listings.core.clients.etsy.models import Inventory
from etsy_listings.core.config.money import Money
from etsy_listings.core.engine.change import Change, Drift, FieldChange, PriceChange, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages import etsy_target
from etsy_listings.core.engine.stages.product_document import money
from etsy_listings.core.garment_shape.cells import listing_cells
from etsy_listings.core.garment_shape.facts import CellKey, GarmentShape
from etsy_listings.core.garment_shape.offerings import Offer, inventory_prices, inventory_write

NO_SHOP_CONSEQUENCE = "this custom listing's sizes and colours will not be set on Etsy"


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
    shape: GarmentShape
    offers: tuple[Offer, ...]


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
        garment = etsy_target.custom_garment(ctx, listing, consequence=NO_SHOP_CONSEQUENCE)
        if isinstance(garment, Blocked):
            return garment
        currency = ctx.workspace.defaults.etsy.currency
        cells = listing_cells(ctx.workspace, ctx.catalog, listing).cells
        return EtsyInventoryDesired(
            inventory=AppliedEtsyInventory(
                currency=currency,
                offers=tuple(
                    AppliedOffer(size=cell.size, colour=cell.colour, price=cell.price)
                    for cell in cells
                ),
            ),
            shape=garment.shape,
            offers=tuple(
                Offer(cell.key, cell.colour_slug, money(cell.price, currency)) for cell in cells
            ),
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
        client.write_inventory(
            listing_id, inventory_write(desired.shape, desired.offers, readiness)
        )
        return StageApplyResult(applied=desired.inventory.model_dump(mode="json"))


def _prices(inventory: AppliedEtsyInventory) -> dict[CellKey, Money]:
    return {
        CellKey(offer.colour, offer.size): money(offer.price, inventory.currency)
        for offer in inventory.offers
    }


def _changes(wanted: AppliedEtsyInventory, was: AppliedEtsyInventory) -> tuple[Change, ...]:
    after, before = _prices(wanted), _prices(was)
    if set(after) != set(before):
        return (FieldChange(path="offerings", before=_cells(before), after=_cells(after)),)
    return tuple(
        PriceChange(size=cell.size, before=before[cell], after=price, color=cell.colour)
        for cell, price in after.items()
        if price != before[cell]
    )


def _cells(prices: dict[CellKey, Money]) -> list[str]:
    return sorted(f"{colour} {size}" for colour, size in prices)


def _drift(was: AppliedEtsyInventory, live: Inventory | None) -> tuple[Drift, ...]:
    if live is None or inventory_prices(live) == _prices(was):
        return ()
    return (
        Drift(
            path="inventory",
            last_applied=f"{len(was.offers)} offerings as written",
            live="the offerings on Etsy differ",
        ),
    )
