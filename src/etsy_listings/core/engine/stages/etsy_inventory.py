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

from etsy_listings.core.clients.etsy.models import Inventory
from etsy_listings.core.config.money import Money
from etsy_listings.core.engine.change import Change, Drift, FieldChange, PriceChange
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages import etsy_target
from etsy_listings.core.engine.stages.etsy_settings import EtsySettings
from etsy_listings.core.engine.stages.etsy_write import EtsyWriteStage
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


class EtsyInventoryStage(EtsyWriteStage[EtsyInventoryDesired, AppliedEtsyInventory, Inventory]):
    name = "etsy_inventory"
    applied_model = AppliedEtsyInventory
    writing = "writing the custom listing's sizes, colours and prices"
    changed = "the custom listing's prices changed"
    drifted = "Etsy's offerings differ from what was written"
    to = "write the custom listing's inventory"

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
    def read(self, ctx: RunContext, listing_id: int) -> Inventory:
        return ctx.require_etsy().get_listing_inventory(listing_id)

    @override
    def to_apply(self, desired: EtsyInventoryDesired) -> AppliedEtsyInventory:
        return desired.inventory

    @override
    def changes(
        self, wanted: AppliedEtsyInventory, was: AppliedEtsyInventory
    ) -> tuple[Change, ...]:
        after, before = _prices(wanted), _prices(was)
        if set(after) != set(before):
            return (FieldChange(path="offerings", before=_cells(before), after=_cells(after)),)
        return tuple(
            PriceChange(size=cell.size, before=before[cell], after=price, color=cell.colour)
            for cell, price in after.items()
            if price != before[cell]
        )

    @override
    def drift(self, was: AppliedEtsyInventory, live: Inventory | None) -> tuple[Drift, ...]:
        if live is None or inventory_prices(live) == _prices(was):
            return ()
        return (
            Drift(
                path="inventory",
                last_applied=f"{len(was.offers)} offerings as written",
                live="the offerings on Etsy differ",
            ),
        )

    @override
    def write(self, ctx: RunContext, desired: EtsyInventoryDesired, listing_id: int) -> None:
        client = ctx.require_etsy()
        readiness = EtsySettings.of(ctx).ensure_processing_profile(client.get_listing(listing_id))
        ctx.emit(f"writing {len(desired.inventory.offers)} offerings to Etsy listing {listing_id}")
        client.write_inventory(
            listing_id, inventory_write(desired.shape, desired.offers, readiness)
        )


def _prices(inventory: AppliedEtsyInventory) -> dict[CellKey, Money]:
    return {
        CellKey(offer.colour, offer.size): money(offer.price, inventory.currency)
        for offer in inventory.offers
    }


def _cells(prices: dict[CellKey, Money]) -> list[str]:
    return sorted(f"{colour} {size}" for colour, size in prices)
