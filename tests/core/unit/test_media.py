"""`config/media.py`: what kind of thing each `media:` entry is.

The gallery rules and the video gate both start from this one answer, so it
is tested on its own: a template entry is always an image, and a file ref is
an image or a video by its extension alone.
"""

from __future__ import annotations

import pytest
from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.config.media import (
    FileMediaEntry,
    MediaEntry,
    TemplateMediaEntry,
    UnknownMediaTypeError,
    entry_ref,
    media_kind,
    new_entry_id,
)

ENTRY: TypeAdapter[MediaEntry] = TypeAdapter(MediaEntry)


def test_a_template_entry_is_an_image() -> None:
    assert media_kind(TemplateMediaEntry(id="a", template="flat-lay-01", colour="black")) == "image"


def test_a_template_entry_without_a_colour_is_an_image() -> None:
    assert media_kind(TemplateMediaEntry(id="a", template="colour-chart-01")) == "image"


@pytest.mark.parametrize(
    "ref", ["common-media/size-guide.png", "./shots/back.jpg", "common-media/care.jpeg"]
)
def test_a_png_or_jpeg_ref_is_an_image(ref: str) -> None:
    assert media_kind(ref) == "image"


@pytest.mark.parametrize("ref", ["common-media/size-guide.mp4", "./close-up.mov"])
def test_an_mp4_or_mov_ref_is_a_video(ref: str) -> None:
    assert media_kind(ref) == "video"


def test_the_extension_is_matched_case_insensitively() -> None:
    """A phone names its clips `IMG_1234.MOV`; the file is no less a video."""
    assert media_kind("./IMG_1234.MOV") == "video"
    assert media_kind("common-media/SIZE.PNG") == "image"


@pytest.mark.parametrize("ref", ["common-media/size-guide.gif", "common-media/README", "./a.webm"])
def test_an_unknown_extension_is_refused_by_name(ref: str) -> None:
    with pytest.raises(UnknownMediaTypeError) as exc_info:
        media_kind(ref)
    message = str(exc_info.value)
    assert ref in message
    assert ".png" in message
    assert ".mp4" in message


class TestEntryForms:
    """Spec, *Each gallery entry is its own image*: a mockup entry and an object-form file
    entry carry an id; a bare string still names a file by its path."""

    def test_a_mockup_entry_reads_and_writes_its_id(self) -> None:
        raw = {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"}

        entry = ENTRY.validate_python(raw)

        assert isinstance(entry, TemplateMediaEntry)
        assert entry.id == "flat-lay-01-black"
        assert ENTRY.dump_python(entry, mode="json") == {
            "template": "flat-lay-01",
            "colour": "black",
            "id": "flat-lay-01-black",
        }

    def test_a_mockup_entry_without_an_id_is_refused(self) -> None:
        with pytest.raises(ValidationError, match="id"):
            TemplateMediaEntry.model_validate({"template": "flat-lay-01", "colour": "black"})

    def test_an_id_is_a_lowercase_slug(self) -> None:
        with pytest.raises(ValidationError, match="pattern"):
            TemplateMediaEntry.model_validate({"id": "Flat Lay", "template": "flat-lay-01"})

    def test_a_file_entry_reads_and_writes_its_ref_and_id(self) -> None:
        raw = {"ref": "./gallery/lifestyle.jpg", "id": "lifestyle-porch"}

        entry = ENTRY.validate_python(raw)

        assert isinstance(entry, FileMediaEntry)
        assert ENTRY.dump_python(entry, mode="json") == raw
        assert media_kind(entry) == "image"

    def test_a_bare_string_is_still_a_file_entry(self) -> None:
        assert ENTRY.validate_python("common-media/size-guide.png") == (
            "common-media/size-guide.png"
        )

    def test_entry_ref_is_a_file_entrys_path_and_none_for_a_mockup(self) -> None:
        assert entry_ref("common-media/a.png") == "common-media/a.png"
        assert entry_ref(FileMediaEntry(ref="./b.mp4", id="b")) == "./b.mp4"
        assert entry_ref(TemplateMediaEntry(id="t", template="t")) is None


class TestNewEntryId:
    def test_names_the_template_and_colour(self) -> None:
        assert new_entry_id([], "cc1717-folded", "mustard") == "cc1717-folded-mustard"

    def test_a_colourless_mockup_is_named_by_its_template(self) -> None:
        assert new_entry_id([], "colour-chart-01", None) == "colour-chart-01"

    def test_slugifies_names_an_id_cannot_hold(self) -> None:
        assert new_entry_id([], "Flat_Lay 01", "Heather Grey") == "flat-lay-01-heather-grey"

    def test_a_taken_id_gets_the_next_free_suffix(self) -> None:
        taken = ["flat-lay-black", "flat-lay-black-2", "other"]

        assert new_entry_id(taken, "flat-lay", "black") == "flat-lay-black-3"
