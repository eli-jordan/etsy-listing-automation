"""What a ``media:`` entry is: a rendered ``{template, colour}`` or a file ref, its
id, and whether it is an image or a video.

A file ref's kind comes from its extension alone, and an extension outside the
two lists is refused, since Etsy accepts exactly these formats."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Discriminator, Field, Tag

from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.config.slug import allocate, slugify

MediaKind = Literal["image", "video"]

IMAGE_EXTENSIONS: Final = (".png", ".jpg", ".jpeg")
VIDEO_EXTENSIONS: Final = (".mp4", ".mov")
"""ADR-0045. Matched case-insensitively: a phone names its clips ``IMG_1234.MOV``."""

MAX_IMAGES: Final = 20
"""Etsy's image cap per listing. Separate from :data:`MAX_VIDEOS`, because
Etsy counts the two apart -- a listing may hold 20 images *and* 2 videos."""
MAX_VIDEOS: Final = 2
"""Etsy's video cap per listing, with ``is_multi_video=true``."""
FEATURED_VIDEO_POSITION: Final = 2
"""Where Etsy pins the featured video, behind the thumbnail; 1-based, as a
buyer counts the gallery."""


_SAMPLE_PART = r"^[A-Za-z0-9_-]+$"
"""A folder or file name under ``samples/``, never a path."""


class SampleChoice(BaseModel):
    """One proof of one of a custom listing's samples: ``samples/<id>/proofs/<proof>.png``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=_SAMPLE_PART)
    proof: str = Field(pattern=_SAMPLE_PART)


_ENTRY_ID = r"^[a-z0-9][a-z0-9-]*$"


class MockupChoice(BaseModel):
    """Always-explicit template reference -- there is no bare-colour
    shorthand. ``colour`` is required when the referenced template is
    ``colour-matrix`` kind (which colour's photo) and must be omitted for
    ``multiple``/``single`` kind (exactly one output each, nothing to
    disambiguate). A listing template's mockups are only this: a listing made
    from one gives each its id."""

    model_config = ConfigDict(extra="forbid")

    template: str
    colour: str | None = None
    sample: SampleChoice | None = Field(default=None, exclude_if=lambda sample: sample is None)
    """What this mockup prints on a custom listing, which has no design file of its own. A
    stock listing ignores it, so a listing switched back to one design file keeps it."""


class TemplateMediaEntry(MockupChoice):
    """A listing's mockup. ``id`` names its Etsy image, so it never changes once made
    (:func:`new_entry_id`)."""

    id: str = Field(pattern=_ENTRY_ID)
    overlays: list[dict[str, object]] = Field(
        default_factory=list, exclude_if=lambda overlays: not overlays
    )
    """What is drawn on this mockup, in paint order (spec, *Overlays*). Untyped and undrawn:
    only whether an entry has any is read, to pick a colour's photo
    (:func:`~etsy_listings.core.engine.stages.variation_links.swatch_refs`)."""


SceneId = tuple[str, str | None, SampleChoice | None]
"""``(template, colour, sample)``: what one mockup scene draws. Entries that agree on it share
one render (spec, *Each gallery entry is its own image*)."""


def entry_scene(entry: TemplateMediaEntry, kind: ListingKind) -> SceneId:
    """A stock listing prints its design whatever ``sample`` its entries kept, so the sample
    is no part of its scenes."""
    sample = entry.sample if kind == "custom" else None
    return entry.template, entry.colour, sample


class FileMediaEntry(BaseModel):
    """A file ref with an explicit id, the object form of a bare string."""

    model_config = ConfigDict(extra="forbid")

    ref: str
    id: str = Field(pattern=_ENTRY_ID)


def _entry_form(raw: object) -> str:
    if isinstance(raw, str):
        return "ref"
    if isinstance(raw, dict):
        return "mockup" if "template" in raw else "file"
    return "file" if isinstance(raw, FileMediaEntry) else "mockup"


MediaEntry = Annotated[
    Annotated[TemplateMediaEntry, Tag("mockup")]
    | Annotated[FileMediaEntry, Tag("file")]
    | Annotated[str, Tag("ref")],
    Discriminator(_entry_form),
]
"""A mockup, or a file ref (ADR-0046's two roots: no prefix for the workspace,
``./`` for the listing's own directory), bare or with an id. Told apart by shape,
so a mockup missing its id is refused as a mockup, in one error."""

TemplateMedia = MockupChoice | str
"""A listing template's ``media:``: no ids."""


def entry_ref(entry: MediaEntry | TemplateMedia) -> str | None:
    """A file entry's path; ``None`` for a mockup."""
    if isinstance(entry, str):
        return entry
    return entry.ref if isinstance(entry, FileMediaEntry) else None


def new_entry_id(taken: Iterable[str], template: str, colour: str | None) -> str:
    """The only place an entry id is made: ``template-colour`` slugified, then
    ``-2``, ``-3`` and so on past the ``taken`` ids. It takes ids, not entries,
    because it serves the raw document (``ListingDocuments``)."""
    base = slugify(template if colour is None else f"{template}-{colour}")
    return allocate(base, taken)


class UnknownMediaTypeError(ValueError):
    def __init__(self, ref: str) -> None:
        allowed = ", ".join((*IMAGE_EXTENSIONS, *VIDEO_EXTENSIONS))
        super().__init__(
            f"media entry {ref!r} is not a file type Etsy accepts; use one of {allowed}"
        )


def media_kind(entry: MediaEntry | TemplateMedia) -> MediaKind:
    ref = entry_ref(entry)
    if ref is None:
        return "image"
    suffix = PurePosixPath(ref).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        return "image"
    if suffix in VIDEO_EXTENSIONS:
        return "video"
    raise UnknownMediaTypeError(ref)


@dataclass(frozen=True)
class VideoFacts:
    """The facts Etsy's help page sets video limits on."""

    size_bytes: int
    duration_seconds: float
    width: int
    height: int
    has_audio: bool


@dataclass(frozen=True)
class ProbeFailure:
    """``reason`` follows the file's name in a sentence."""

    reason: str
