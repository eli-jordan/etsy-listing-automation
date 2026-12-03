"""A garment's shape: a listing's cells written to Etsy as offerings, and a receipt for any of
them read back to the cell, and the Printify variant, it was written from."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import Inventory
from etsy_listings.core.clients.etsy.receipts import Transaction, TransactionVariation
from etsy_listings.core.config.garment_profile import BlueprintRef, EtsyAttribute, GarmentProfile
from etsy_listings.core.engine.stages.product_document import money
from etsy_listings.core.garment_shape.cells import (
    ListingCell,
    garment_variants,
    listing_cells,
)
from etsy_listings.core.garment_shape.facts import (
    T_SHIRT,
    CellKey,
    garment_shape,
    known_attributes,
)
from etsy_listings.core.garment_shape.offerings import (
    Offer,
    inventory_prices,
    inventory_write,
    receipt_cell,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.pipeline import COLOURS, SIZES, a_catalog

LISTING_ID = 4630158801
READINESS = 1402336022581
PRICES = {"S": 34900, "M": 34900, "L": 34900, "XL": 35900, "XXL": 36900, "XXXL": 37900}
"""The fixture listing's own prices, in minor units."""


def _cells(root: Path) -> tuple[ListingCell, ...]:
    return listing_cells(Workspace.discover(root_override=root), a_catalog(), LISTING).cells


def _offers(cells: tuple[ListingCell, ...]) -> tuple[Offer, ...]:
    return tuple(Offer(c.key, c.colour_slug, money(c.price, "NOK")) for c in cells)


def _written(cells: tuple[ListingCell, ...]) -> Inventory:
    etsy = FakeEtsyListingClient()
    etsy.seed_listing(LISTING_ID, state="draft")
    return etsy.write_inventory(LISTING_ID, inventory_write(T_SHIRT, _offers(cells), READINESS))


def _profile(root: Path) -> GarmentProfile:
    workspace = Workspace.discover(root_override=root)
    return workspace.load_garment_profile(workspace.load_listing(LISTING).garment_profile)


def test_the_listings_cells_are_its_colours_in_the_profiles_sizes(workspace_root: Path) -> None:
    cells = _cells(workspace_root)

    assert [c.key for c in cells] == [CellKey(c, s) for c in COLOURS for s in SIZES]
    assert {c.colour_slug for c in cells} == {"black", "blue-jean", "ivory", "moss"}
    assert {(c.size, c.price) for c in cells} == set(PRICES.items())


def test_a_receipt_reads_back_the_cell_and_variant_each_offering_was_written_from(
    workspace_root: Path,
) -> None:
    cells = _cells(workspace_root)
    garment = garment_variants(_profile(workspace_root), a_catalog())

    inventory = _written(cells)

    bought = [
        receipt_cell(Transaction(transaction_id=n, product_data=product.property_values))
        for n, product in enumerate(inventory.products)
    ]
    assert bought == [c.key for c in cells]
    assert [garment.variant_id(key) for key in bought] == [c.variant_id for c in cells]


def test_a_shipped_receipt_reads_its_cell_from_its_variations() -> None:
    shipped = Transaction(
        transaction_id=1,
        product_data=(),
        variations=(
            TransactionVariation(property_id=513, formatted_value="XL"),
            TransactionVariation(property_id=514, formatted_value="Blue Jean"),
        ),
    )

    assert receipt_cell(shipped) == CellKey("Blue Jean", "XL")


def test_the_written_prices_read_back_per_cell(workspace_root: Path) -> None:
    cells = _cells(workspace_root)

    assert inventory_prices(_written(cells)) == {o.key: o.price for o in _offers(cells)}


def test_each_offering_is_stocked_and_skud_per_size_and_colour(workspace_root: Path) -> None:
    write = inventory_write(T_SHIRT, _offers(_cells(workspace_root)), READINESS)

    assert {p.quantity for p in write.products} == {999}
    assert write.products[0].sku == "black-S"
    assert write.price_on_property == write.quantity_on_property == write.sku_on_property
    assert set(write.sku_on_property) == {513, 514}
    names = {c.property_id: c.property_name for p in write.products for c in p.choices}
    assert names == {513: "Clothing sizes", 514: "Color"}


def test_a_sku_is_cut_to_etsys_limit() -> None:
    assert T_SHIRT.sku("a" * 40, "XL") == "a" * 32


def _titled(root: Path, title: str) -> GarmentProfile:
    profile = _profile(root)
    blueprint = profile.blueprint.model_copy(update={"title": title})
    return profile.model_copy(update={"blueprint": blueprint})


@pytest.mark.parametrize("title", ["Unisex Garment-Dyed T-shirt", "Heavy Cotton Tee", "T Shirt"])
def test_a_t_shirt_has_the_t_shirt_shape(workspace_root: Path, title: str) -> None:
    assert garment_shape(_titled(workspace_root, title)) is T_SHIRT


@pytest.mark.parametrize("title", ["Unisex Heavy Blend Hooded Sweatshirt", "Mug 11oz", ""])
def test_any_other_garment_has_no_shape(workspace_root: Path, title: str) -> None:
    assert garment_shape(_titled(workspace_root, title)) is None


def test_a_profile_naming_no_attributes_gets_its_blanks_known_ones(workspace_root: Path) -> None:
    profile = _profile(workspace_root)

    assert profile.etsy_attributes is None
    assert [a.name for a in T_SHIRT.attributes(profile)] == [
        "Material multi",
        "Sleeve length",
        "Neckline",
    ]


def test_a_profiles_own_attributes_replace_the_known_ones(workspace_root: Path) -> None:
    neck = EtsyAttribute(
        property_id=325502675262, name="Neckline", value_ids=(2679,), values=("V",)
    )
    profile = _profile(workspace_root)

    assert T_SHIRT.attributes(profile.model_copy(update={"etsy_attributes": [neck]})) == (neck,)
    assert T_SHIRT.attributes(profile.model_copy(update={"etsy_attributes": []})) == ()


def test_a_new_profile_starts_with_its_blanks_known_attributes() -> None:
    assert len(known_attributes(BlueprintRef(brand="Comfort Colors", model="1717"))) == 3
    assert known_attributes(BlueprintRef(brand="Gildan", model="5000")) == ()
