from __future__ import annotations

from collections import Counter
from collections.abc import Container, Iterable, Mapping, Sequence
from dataclasses import dataclass
from operator import attrgetter
from pathlib import PurePosixPath
from typing import Any, Literal, get_args

from pydantic import BaseModel

from etsy_listings.core.batches.records import ImageFlag, SetupAnswer, SetupPart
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


class _Garment(BaseModel):
    garment_profile: str


class _Description(BaseModel):
    ref: str | None = None
    text: str | None = None


class _Pricing(BaseModel):
    pricing_plan: str | None = None
    prices: dict[str, Money] = {}
    price_overrides: dict[str, dict[str, Money]] = {}


_VALUES: dict[SetupPart, type[BaseModel]] = {
    "garment": _Garment,
    "description": _Description,
    "pricing": _Pricing,
}
"""What each part is made of. The lead is the listing's own, so it isn't in its description."""


def setup_fields(document: Mapping[str, Any], part: SetupPart) -> dict[str, Any]:
    """Those of ``part``'s fields that a listing's or a listing template's document sets, as it
    writes them."""
    holder = _description(document) if part == "description" else document
    return {name: holder[name] for name in _VALUES[part].model_fields if name in holder}


def with_setup_fields(
    document: Mapping[str, Any], part: SetupPart, fields: Mapping[str, Any]
) -> dict[str, Any]:
    """``fields`` in place of all of ``part``'s, so one that is left out has its default."""
    holder = _description(document) if part == "description" else document
    rest = {name: v for name, v in holder.items() if name not in _VALUES[part].model_fields}
    replaced = {**rest, **fields}
    if part != "description":
        return replaced
    return {**document, "etsy": {**as_mapping(document.get("etsy")), "description": replaced}}


def setup_values(
    source: Listing | ListingTemplate | Mapping[str, Any], part: SetupPart
) -> BaseModel:
    """What ``part`` is in a listing, a listing template or its :func:`setup_fields`: equal when
    they mean the same, however they are written."""
    if isinstance(source, Mapping):
        return _VALUES[part].model_validate(source)
    holder = source.etsy.description if part == "description" else source
    return _VALUES[part].model_validate(holder, from_attributes=True)


SetupState = Literal["same", "open", "kept"]


def setup_states(
    listing: Listing, template: ListingTemplate, answers: Mapping[SetupPart, SetupAnswer]
) -> dict[SetupPart, SetupState]:
    """Each part of ``listing``'s setup beside its batch's. A part the seller kept is ``open``
    again once it is changed."""

    def state(part: SetupPart) -> SetupState:
        now, answer = setup_values(listing, part), answers.get(part)
        if now == setup_values(template, part):
            return "same"
        if answer is None or answer.choice == "batch":
            return "open"
        return "kept" if now == setup_values(answer.had, part) else "open"

    return {part: state(part) for part in SETUP_PARTS}


def offers_batch(part: SetupPart, *, same_garment: bool) -> bool:
    """Whether the batch's choice can be put on a listing. Colours, mockups and prices all follow
    the garment, so that is changed in the editor, and its prices say nothing about another's."""
    return part == "description" or (part == "pricing" and same_garment)


def _description(document: Mapping[str, Any]) -> Mapping[str, Any]:
    return as_mapping(as_mapping(document.get("etsy")).get("description"))


def as_mapping(value: object) -> Mapping[str, Any]:
    """A document may leave a mapping out, or empty."""
    return value if isinstance(value, dict) else {}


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
    if description.text is None:
        return "Lead only"
    return "Own text" if isinstance(description, DescriptionConfig) else "Batch's text"


def pricing_name(source: Listing | ListingTemplate) -> str:
    """A plan is often saved as ``<plan>-<garment profile>``, whose end the garment says already."""
    if source.pricing_plan is None:
        return "Own prices" if isinstance(source, Listing) else "Batch's prices"
    stem = PurePosixPath(source.pricing_plan).stem
    return words(stem.removesuffix(f"-{source.garment_profile}"))


def name_apart(part: SetupPart, listing: Listing, template: ListingTemplate) -> str:
    """Another name for ``part`` of ``listing``, which isn't its batch's and reads like it: what
    the listing has of its own, or else its file."""
    if part == "garment":
        return listing.garment_profile
    if part == "pricing":
        return _pricing_apart(listing, template)
    description = listing.etsy.description
    return description.ref or description_name(description)


def _pricing_apart(listing: Listing, template: ListingTemplate) -> str:
    plan = listing.pricing_plan
    if plan is not None and plan != template.pricing_plan:
        whole = words(PurePosixPath(plan).stem)
        return plan if whole == pricing_name(template) else whole
    if not listing.price_overrides:
        return "Own prices" if listing.prices else "Plan prices only"
    return "Colour prices" if listing.prices == template.prices else "Own prices"


_SYMBOLS = {"USD": "$", "GBP": "\N{POUND SIGN}", "EUR": "\N{EURO SIGN}"}


def price_range(source: Listing | ListingTemplate, prices: Sequence[Money]) -> str | None:
    """*$24.99 to $30.99*, over ``prices`` and the source's own ones for single colours."""
    every = list(prices)
    every += [price for sizes in source.price_overrides.values() for price in sizes.values()]
    if not every:
        return None
    lowest, highest = (pick(every, key=attrgetter("amount")) for pick in (min, max))
    if lowest.amount == highest.amount:
        return price_text(lowest)
    if lowest.currency in _SYMBOLS:
        return f"{price_text(lowest)} to {price_text(highest)}"
    return f"{lowest.amount} to {price_text(highest)}"


def price_text(price: Money) -> str:
    symbol = _SYMBOLS.get(price.currency)
    return f"{price.amount} {price.currency}" if symbol is None else f"{symbol}{price.amount}"
