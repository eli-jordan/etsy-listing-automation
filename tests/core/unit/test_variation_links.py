"""`manifest_ref`: the name `lock.remote` stores an Etsy image or video id under
(technical design, *Etsy media and colour photos*)."""

from __future__ import annotations

from etsy_listings.core.config.media import FileMediaEntry, TemplateMediaEntry
from etsy_listings.core.engine.stages.variation_links import manifest_ref


def test_a_mockup_is_named_by_its_id_not_its_template() -> None:
    entry = TemplateMediaEntry(id="flat-lay-01-black-2", template="flat-lay-01", colour="black")

    assert manifest_ref(entry) == "flat-lay-01-black-2"


def test_a_file_entry_with_an_id_is_named_by_its_id() -> None:
    assert manifest_ref(FileMediaEntry(ref="./gallery/porch.jpg", id="porch")) == "porch"


def test_a_bare_file_ref_is_named_by_its_path() -> None:
    assert manifest_ref("common-media/size-guide.png") == "common-media/size-guide.png"
