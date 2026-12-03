"""A listing's cells, resolved once from the Printify catalog: each colour × size the garment
is made in, with its variant and price."""

from __future__ import annotations

from dataclasses import dataclass

from etsy_listings.core.clients.printify.models import VariantSet
from etsy_listings.core.clients.printify.protocol import CatalogClient
from etsy_listings.core.clients.printify.resolve import (
    resolve_blueprint,
    resolve_print_provider,
    resolve_variants,
)
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.garment_shape.facts import CellKey
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class ListingCell:
    variant_id: int
    colour_slug: str
    colour: str
    """Printify's name (``"Blue Jean"``), which Etsy shows."""
    size: str
    price: int
    """Minor units of the shop's currency."""

    @property
    def key(self) -> CellKey:
        return CellKey(colour=self.colour, size=self.size)


@dataclass(frozen=True)
class GarmentVariants:
    """The garment profile's blank at its print provider, as the catalog makes it."""

    blueprint_id: int
    print_provider_id: int
    provider_title: str
    variant_set: VariantSet

    def variant_id(self, key: CellKey) -> int | None:
        """The variant Printify makes ``key`` as, matched by Printify's own names, which is what
        a listing's offerings show and its receipts read back."""
        return next(
            (
                variant.id
                for variant in self.variant_set.variants
                if (variant.options.color, variant.options.size) == key
            ),
            None,
        )


def garment_variants(profile: GarmentProfile, catalog: CatalogClient) -> GarmentVariants:
    blueprint = resolve_blueprint(
        profile.blueprint.brand, profile.blueprint.model, catalog.blueprints()
    )
    provider = resolve_print_provider(profile.print_provider, catalog.print_providers(blueprint.id))
    return GarmentVariants(
        blueprint_id=blueprint.id,
        print_provider_id=provider.id,
        provider_title=provider.title,
        variant_set=catalog.variants(blueprint.id, provider.id),
    )


@dataclass(frozen=True)
class ListingCells:
    blueprint_id: int
    print_provider_id: int
    cells: tuple[ListingCell, ...]
    """Colours outer, in the listing's order, then the profile's sizes."""
    missing: tuple[tuple[str, str], ...]
    """``(colour_slug, size)`` cells the catalog does not make; reported, not fatal."""


def listing_cells(workspace: Workspace, catalog: CatalogClient, listing: str) -> ListingCells:
    """The listing's colours in its garment profile's sizes, each priced as the listing says."""
    config = workspace.load_listing(listing)
    profile = workspace.load_garment_profile(config.garment_profile)
    garment = garment_variants(profile, catalog)
    resolution = resolve_variants(
        garment.variant_set, config.colors, profile.sizes, workspace.load_exceptions()
    )
    plan_file = config.pricing_plan
    pricing_plan = (
        workspace.load_pricing_plan(
            workspace.resolve_ref(plan_file, listing_dir=workspace.listing_dir(listing))
        )
        if plan_file
        else None
    )
    cells = tuple(
        ListingCell(
            variant_id=variant.id,
            colour_slug=variant.colour_slug,
            colour=variant.colour,
            size=variant.size,
            price=config.resolved_price(
                variant.colour_slug, variant.size, pricing_plan=pricing_plan
            ).minor_units,
        )
        for variant in resolution.variants
    )
    return ListingCells(
        blueprint_id=garment.blueprint_id,
        print_provider_id=garment.print_provider_id,
        cells=cells,
        missing=resolution.missing,
    )
