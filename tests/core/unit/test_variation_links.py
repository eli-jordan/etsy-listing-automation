"""`manifest_ref`: the name `lock.remote` stores an Etsy image or video id under
(technical design, *Etsy media and colour photos*)."""

from __future__ import annotations

from etsy_listings.core.config.media import FileMediaEntry, TemplateMediaEntry
from etsy_listings.core.engine.stages.variation_links import manifest_ref, swatch_refs


def test_a_mockup_is_named_by_its_id_not_its_template() -> None:
    entry = TemplateMediaEntry(id="flat-lay-01-black-2", template="flat-lay-01", colour="black")

    assert manifest_ref(entry) == "flat-lay-01-black-2"


def test_a_file_entry_with_an_id_is_named_by_its_id() -> None:
    assert manifest_ref(FileMediaEntry(ref="./gallery/porch.jpg", id="porch")) == "porch"


def test_a_bare_file_ref_is_named_by_its_path() -> None:
    assert manifest_ref("common-media/size-guide.png") == "common-media/size-guide.png"


# `swatch_refs`: the colour photo rule (spec, *Each gallery entry is its own image*).

POLAROID = {"type": "polaroid", "image": {"sample_photo": "s1"}}


def _mockup(entry_id: str, colour: str, *, overlaid: bool = False) -> TemplateMediaEntry:
    return TemplateMediaEntry(
        id=entry_id,
        template="flat-lay-01",
        colour=colour,
        overlays=[POLAROID] if overlaid else [],
    )


def test_a_colours_photo_is_its_first_mockup_without_overlays() -> None:
    media = [
        _mockup("black-polaroid", "black", overlaid=True),
        _mockup("black-plain", "black"),
        _mockup("black-plain-2", "black"),
        _mockup("ivory", "ivory"),
    ]

    assert swatch_refs(media, "flat-lay-01") == {"black": "black-plain", "ivory": "ivory"}


def test_a_colour_whose_every_mockup_is_overlaid_uses_its_first() -> None:
    media = [
        _mockup("black-1", "black", overlaid=True),
        _mockup("black-2", "black", overlaid=True),
    ]

    assert swatch_refs(media, "flat-lay-01") == {"black": "black-1"}


def test_only_the_swatch_templates_mockups_count() -> None:
    other = TemplateMediaEntry(id="hanging-black", template="hanging", colour="black")

    assert swatch_refs([other, _mockup("black", "black")], "flat-lay-01") == {"black": "black"}
