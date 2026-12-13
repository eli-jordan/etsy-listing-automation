"""Stable image refs and the first gallery image supplying a colour swatch."""

from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.engine.stages.variation_links import manifest_ref, swatch_refs


def test_first_entry_for_each_colour_supplies_its_swatch() -> None:
    media = [
        TemplateMediaEntry(id="first", template="flat-lay-01", colour="black"),
        TemplateMediaEntry(id="second", template="flat-lay-01", colour="black"),
        TemplateMediaEntry(id="ivory", template="flat-lay-01", colour="ivory"),
        TemplateMediaEntry(id="other", template="hanging", colour="black"),
    ]
    assert swatch_refs(media, "flat-lay-01") == {"black": "first", "ivory": "ivory"}
    assert swatch_refs(media, None) == {}
    assert manifest_ref(media[1]) == "second"
    assert manifest_ref("./image.png") == "./image.png"
