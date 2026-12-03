"""Listing cells to Etsy offerings and back: an inventory written from cells, its prices read
from Etsy, and a receipt's chosen variation read as the cell it was written from.

Etsy shows each offering's colour as Printify's colour name, so a receipt reads back the name
the Printify catalog matches its variant by."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from etsy_listings.core.clients.etsy.listings import InventoryWrite, ProductWrite, PropertyChoice
from etsy_listings.core.clients.etsy.models import Inventory, InventoryPropertyValue
from etsy_listings.core.clients.etsy.receipts import Transaction
from etsy_listings.core.config.money import Money
from etsy_listings.core.garment_shape.facts import (
    COLOUR_PROPERTY,
    SIZE_PROPERTY,
    CellKey,
    GarmentShape,
)


@dataclass(frozen=True)
class Offer:
    """One cell as sold on Etsy: its key, the listing's colour slug for the SKU, and its price."""

    key: CellKey
    colour_slug: str
    price: Money


def inventory_write(
    shape: GarmentShape, offers: Sequence[Offer], readiness_state_id: int
) -> InventoryWrite:
    """Every offer priced, stocked and SKU'd per size and colour."""
    products = tuple(
        ProductWrite(
            sku=shape.sku(offer.colour_slug, offer.key.size),
            choices=(
                PropertyChoice(SIZE_PROPERTY, shape.size_name, offer.key.size),
                PropertyChoice(COLOUR_PROPERTY, shape.colour_name, offer.key.colour),
            ),
            price=offer.price,
            quantity=shape.quantity,
            readiness_state_id=readiness_state_id,
        )
        for offer in offers
    )
    both = (SIZE_PROPERTY, COLOUR_PROPERTY)
    return InventoryWrite(
        products=products, price_on_property=both, quantity_on_property=both, sku_on_property=both
    )


def inventory_prices(inventory: Inventory) -> dict[CellKey, Money]:
    """The price of each cell Etsy still offers."""
    prices: dict[CellKey, Money] = {}
    for product in inventory.products:
        offering = next((o for o in product.offerings if not o.is_deleted), None)
        if product.is_deleted or offering is None or offering.price is None:
            continue
        prices[_cell(product.property_values, ())] = offering.price.to_money()
    return prices


def receipt_cell(transaction: Transaction) -> CellKey:
    """The cell a buyer bought: the product's values, else its variations, which are all a
    shipped receipt still has."""
    variations = ((v.property_id, v.formatted_value) for v in transaction.variations)
    return _cell(transaction.product_data, variations)


def _cell(values: Iterable[InventoryPropertyValue], fallback: Iterable[tuple[int, str]]) -> CellKey:
    chosen = {value.property_id: ",".join(value.values) for value in values}
    for property_id, value in fallback:
        chosen.setdefault(property_id, value)
    return CellKey(colour=chosen.get(COLOUR_PROPERTY, ""), size=chosen.get(SIZE_PROPERTY, ""))
