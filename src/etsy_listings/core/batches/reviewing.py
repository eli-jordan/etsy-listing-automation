from __future__ import annotations

from collections import Counter
from collections.abc import Container, Iterable, Mapping, Sequence
from dataclasses import dataclass
from operator import attrgetter
from pathlib import PurePosixPath
from typing import Any, Literal, get_args

from etsy_listings.core.batches.records import ImageFlag, SetupPart
from etsy_listings.core.config.description import DescriptionConfig
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_template import ListingTemplate, TemplateDescriptionConfig
from etsy_listings.core.config.media import MediaEntry, TemplateMediaEntry, media_kind
from etsy_listings.core.config.money import Money

SETUP_PARTS: tuple[SetupPart, ...] = get_args(SetupPart)

ImageKind = Literal["photo", "video", "colour", "shared"]

FEWEST_COLOUR_TILES = 3
"""How many images one template must have to be the gallery's row of colours, in a listing that
names no template for Etsy's colour pictures."""


def setup_values(source: Listing | ListingTemplate, part: SetupPart) -> dict[str, Any]:
    """What ``part`` is made of. A listing is as its batch made it while these are equal."""
    match part:
        case "garment":
            return {"garment_profile": source.garment_profile}
        case "description":
            description = source.etsy.description
            return {"ref": description.ref, "text": description.text}
        case "pricing":
            return {
                "pricing_plan": source.pricing_plan,
                "prices": source.prices,
                "price_overrides": source.price_overrides,
            }


def image_kinds(
    listing: Listing, *, shared: Container[str], matrices: Container[str]
) -> list[ImageKind]:
    """Each gallery image's, in order. ``shared`` holds the refs of the files the batch gave every
    listing, ``matrices`` the mockup templates with a photo for each colour."""
    tiles = listing.etsy.variation_images or _colour_template(listing, matrices)
    return [_kind(entry, shared, tiles) for entry in listing.media]


@dataclass(frozen=True)
class FlaggedImage:
    image: str
    changed: bool
    """Its picture is another than the one flagged, so the flag holds nothing back."""


def flagged_images(
    flags: Iterable[ImageFlag], versions: Mapping[str, str | None]
) -> list[FlaggedImage]:
    """``versions``: the pictures of the images still in the gallery."""
    return [
        FlaggedImage(flag.image, changed=versions[flag.image] != flag.version)
        for flag in flags
        if flag.image in versions
    ]


def _colour_template(listing: Listing, matrices: Container[str]) -> str | None:
    used = Counter(
        entry.template
        for entry in listing.media
        if isinstance(entry, TemplateMediaEntry) and entry.template in matrices
    )
    for template, images in used.most_common(1):
        if images >= FEWEST_COLOUR_TILES:
            return template
    return None


def _kind(entry: MediaEntry, shared: Container[str], tiles: str | None) -> ImageKind:
    if isinstance(entry, str):
        if entry in shared:
            return "shared"
        return "video" if media_kind(entry) == "video" else "photo"
    if isinstance(entry, TemplateMediaEntry) and entry.template == tiles:
        return "colour"
    return "photo"


def words(name: str) -> str:
    """A file's or a template's name as the page writes it: ``size-guide`` is *Size guide*."""
    spaced = name.replace("-", " ").replace("_", " ").strip()
    return spaced[:1].upper() + spaced[1:]


def description_name(description: DescriptionConfig | TemplateDescriptionConfig) -> str:
    if description.ref is not None:
        return words(PurePosixPath(description.ref).stem)
    return "Lead only" if description.text is None else "Own text"


def pricing_name(source: Listing | ListingTemplate) -> str:
    """A plan is often saved as ``<plan>-<garment profile>``, whose end the garment says already."""
    if source.pricing_plan is None:
        return "Own prices"
    stem = PurePosixPath(source.pricing_plan).stem
    return words(stem.removesuffix(f"-{source.garment_profile}"))


_SYMBOLS = {"USD": "$", "GBP": "\N{POUND SIGN}", "EUR": "\N{EURO SIGN}"}


def price_range(source: Listing | ListingTemplate, prices: Sequence[Money]) -> str | None:
    """*$24.99 to $30.99*, over ``prices`` and the source's own ones for single colours."""
    every = list(prices)
    every += [price for sizes in source.price_overrides.values() for price in sizes.values()]
    if not every:
        return None
    lowest, highest = (pick(every, key=attrgetter("amount")) for pick in (min, max))
    ends = dict.fromkeys([lowest.amount, highest.amount])
    symbol = _SYMBOLS.get(lowest.currency)
    if symbol is None:
        return f"{' to '.join(map(str, ends))} {lowest.currency}"
    return " to ".join(f"{symbol}{amount}" for amount in ends)
