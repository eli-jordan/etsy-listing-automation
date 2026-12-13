"""Each colour's variation swatch is a plain mockup: the first entry on the swatch template
without layers, else the first (technical design, *Entry ids and per-entry scenes*)."""

from __future__ import annotations

from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.engine.stages.variation_links import swatch_refs


def _entry(entry_id: str, colour: str, *, layers: bool = False) -> TemplateMediaEntry:
    return TemplateMediaEntry(
        id=entry_id,
        template="flat",
        colour=colour,
        layers=f"./layers/{entry_id}.yaml" if layers else None,
    )


def test_a_colour_takes_its_first_entry_without_layers() -> None:
    media = [
        _entry("flat-black", "black", layers=True),
        _entry("flat-black-2", "black"),
        _entry("other", "ivory").model_copy(update={"template": "other"}),
    ]

    assert swatch_refs(media, "flat") == {"black": "flat-black-2"}


def test_a_colour_whose_every_entry_has_layers_takes_the_first() -> None:
    media = [
        _entry("flat-black", "black", layers=True),
        _entry("flat-black-2", "black", layers=True),
    ]

    assert swatch_refs(media, "flat") == {"black": "flat-black"}
