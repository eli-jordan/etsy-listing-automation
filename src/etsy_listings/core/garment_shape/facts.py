"""What Etsy needs to know about each garment custom listings support, kept as data so another
product is a new entry rather than new code."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Final, NamedTuple

from etsy_listings.core.config.garment_profile import BlueprintRef, EtsyAttribute, GarmentProfile

SIZE_PROPERTY: Final = 513
COLOUR_PROPERTY: Final = 514
"""Etsy's two custom variation properties. Custom ones, so size can show plain "S" rather than
the standard size property's "S US letter" (listing 4626428931, read 2026-12-03) and colour can
hold the garment's own names ("Blue Jean"), which Etsy's colour list lacks (spike 8). A custom
property has no scale."""

SKU_LENGTH: Final = 32
"""Etsy's limit on a SKU."""


class CellKey(NamedTuple):
    """A listing cell as Etsy shows it and a receipt reads it back: the colour in Printify's
    name and the size."""

    colour: str
    size: str


@dataclass(frozen=True)
class GarmentShape:
    name: str
    recognised_by: re.Pattern[str]
    """Matched against the Printify blueprint's title, the only place a garment profile names
    what the blank is."""
    taxonomy_id: int
    size_name: str
    colour_name: str
    quantity: int
    """Per size and colour. Made to order, so never sold out."""
    known_attributes: Mapping[tuple[str, str], tuple[EtsyAttribute, ...]] = field(
        default_factory=dict
    )
    """What Printify's sync sets on this shop's listings of each blank, by brand and model."""

    def attributes(self, profile: GarmentProfile) -> tuple[EtsyAttribute, ...]:
        """The profile's own ``etsy_attributes``; absent, its blank's known ones."""
        if profile.etsy_attributes is not None:
            return tuple(profile.etsy_attributes)
        return self.known_attributes.get((profile.blueprint.brand, profile.blueprint.model), ())

    @staticmethod
    def sku(colour_slug: str, size: str) -> str:
        return f"{colour_slug}-{size}"[:SKU_LENGTH]


T_SHIRT: Final = GarmentShape(
    name="T-shirt",
    recognised_by=re.compile(r"\bt[- ]?shirts?\b|\btees?\b", re.IGNORECASE),
    taxonomy_id=482,
    size_name="Clothing sizes",
    colour_name="Color",
    quantity=999,
    known_attributes={
        ("Comfort Colors", "1717"): (
            EtsyAttribute(
                property_id=148789511893,
                name="Material multi",
                value_ids=(102,),
                values=("Cotton",),
            ),
            EtsyAttribute(
                property_id=325502675244,
                name="Sleeve length",
                value_ids=(2668,),
                values=("Short sleeve",),
            ),
            EtsyAttribute(
                property_id=325502675262, name="Neckline", value_ids=(2678,), values=("Crew",)
            ),
        ),
    },
)
"""Etsy's T-shirts category, which spike 8's draft was accepted in, with the size property
named as on the listings Printify creates in this shop. Its quantity is per size and colour, as
on those listings: with no ``quantity_on_property`` Etsy reads one shared stock of 999 for the
whole listing (the first real custom deploy, 2026-12-03). The Comfort Colors 1717 attributes
were read from listing 4626428931 on 2026-12-03."""

SHAPES: Final[tuple[GarmentShape, ...]] = (T_SHIRT,)


def garment_shape(profile: GarmentProfile) -> GarmentShape | None:
    """The shape of the profile's garment, or ``None`` for one custom listings don't support."""
    title = profile.blueprint.title
    return next((shape for shape in SHAPES if shape.recognised_by.search(title)), None)


def known_attributes(blueprint: BlueprintRef) -> tuple[EtsyAttribute, ...]:
    """What a new garment profile for this blank starts with."""
    key = (blueprint.brand, blueprint.model)
    return next((s.known_attributes[key] for s in SHAPES if key in s.known_attributes), ())
