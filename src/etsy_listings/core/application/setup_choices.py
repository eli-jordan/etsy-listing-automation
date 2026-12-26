"""What the batch review says about a garment, a description and a price: which file each is, and
enough of what is in it to know that it is the right one."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from itertools import groupby

from etsy_listings.core.application.listing_reads import PricedSize
from etsy_listings.core.batches import SetupPart
from etsy_listings.core.batches.reviewing import (
    description_name,
    price_range,
    price_text,
    pricing_name,
    words,
)
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.workspace.common_copy import CommonCopyError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace

START_LINES = 3
START_LONGEST = 180
"""How much of a description's text is shown: enough to tell one from another."""


@dataclass(frozen=True)
class Fact:
    label: str
    value: str


@dataclass(frozen=True)
class Choice:
    name: str
    about: str | None = None
    file: str | None = None
    """Its path in the workspace. ``None`` for what a listing has of its own."""
    facts: tuple[Fact, ...] = ()


class SetupChoices:
    """Reads each file once, for all of a batch's listings."""

    def __init__(self, workspace: Workspace, facts: WorkspaceFacts) -> None:
        self._workspace = workspace
        self._facts = facts
        self._descriptions: dict[str, tuple[Fact, ...]] = {}

    def of(
        self, source: Listing | ListingTemplate, prices: Sequence[PricedSize]
    ) -> dict[SetupPart, Choice]:
        return {
            "garment": self._garment(source),
            "description": self._description(source),
            "pricing": Choice(
                name=pricing_name(source),
                about=price_range(source, [priced.amount for priced in prices]),
                file=source.pricing_plan,
                facts=_price_facts(source, prices),
            ),
        }

    def _garment(self, source: Listing | ListingTemplate) -> Choice:
        name = source.garment_profile
        profile = self._facts.garment_profile(name)
        if profile is None:
            return Choice(name)
        file = self._workspace.relative_path(self._workspace.garment_profile_file(name))
        return Choice(str(profile.blueprint), file=file, facts=_garment_facts(profile, source))

    def _description(self, source: Listing | ListingTemplate) -> Choice:
        description = source.etsy.description
        name, ref = description_name(description), description.ref
        if ref is None:
            return Choice(name, facts=_text_facts(None, description.text or ""))
        if ref not in self._descriptions:
            self._descriptions[ref] = self._file_facts(ref)
        return Choice(name, file=ref, facts=self._descriptions[ref])

    def _file_facts(self, ref: str) -> tuple[Fact, ...]:
        try:
            document = self._workspace.load_common_copy(ref)
        except (CommonCopyError, UserFacingError, OSError, UnicodeDecodeError):
            return ()  # what is wrong with it is among what blocks the listing
        return _text_facts(document.summary, document.body)


def _text_facts(summary: str | None, text: str) -> tuple[Fact, ...]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    start = "\n".join(lines[:START_LINES])
    if len(start) > START_LONGEST:
        start = f"{start[:START_LONGEST].rstrip()}…"
    return _said(("About", summary), ("Starts with", start))


def _garment_facts(profile: GarmentProfile, source: Listing | ListingTemplate) -> tuple[Fact, ...]:
    area = profile.print_area
    return _said(
        ("Garment", profile.blueprint.title),
        ("Printed by", profile.print_provider),
        ("Print area", f"{area.width} × {area.height} px, {profile.placeholder}"),
        ("Sizes", _span(profile.sizes)),
        ("Colours", f"{len(source.colors)} of the {len(profile.colors)} it comes in"),
    )


def _price_facts(
    source: Listing | ListingTemplate, prices: Sequence[PricedSize]
) -> tuple[Fact, ...]:
    """Sizes beside each other that cost the same are one."""
    sizes = [
        (_span([priced.size for priced in same]), price_text(amount))
        for amount, same in groupby(prices, key=lambda priced: priced.amount)
    ]
    own = ", ".join(map(words, source.price_overrides))
    return _said(*sizes, ("Priced apart", own))


def _span(sizes: Iterable[str]) -> str:
    ends = list(sizes)
    return ends[0] if len(ends) == 1 else f"{ends[0]} to {ends[-1]}" if ends else ""


def _said(*facts: tuple[str, str | None]) -> tuple[Fact, ...]:
    return tuple(Fact(label, value) for label, value in facts if value)
