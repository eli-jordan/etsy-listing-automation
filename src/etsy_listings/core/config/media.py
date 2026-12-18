"""What a ``media:`` entry is: a rendered ``{template, colour}``, a canvas drawn only by its
layers, or a file ref, and whether it is an image or a video.

A file ref's kind comes from its extension alone, and an extension outside the
two lists is refused, since Etsy accepts exactly these formats."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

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


class MockupChoice(BaseModel):
    """Always-explicit template reference -- there is no bare-colour
    shorthand. ``colour`` is required when the referenced template is
    ``colour-matrix`` kind (which colour's photo) and must be omitted for
    ``multiple``/``single`` kind (exactly one output each, nothing to
    disambiguate)."""

    model_config = ConfigDict(extra="forbid")

    template: str
    colour: str | None = None
    sample: SampleChoice | None = Field(default=None, exclude_if=lambda sample: sample is None)
    """What this mockup prints on a custom listing, which has no design file of its own. A
    stock listing ignores it, so a listing switched back to one design file keeps it."""


class TemplateMediaEntry(MockupChoice):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]*$")
    layers: str | None = Field(default=None, exclude_if=lambda layers: layers is None)
    """``./layers/<id>.yaml``: what is drawn over this mockup. Only a listing's entries carry
    layers, never a listing template's (spec, *Where it lives*). Validation, not this model,
    checks the path, so a wrong one is an issue on the gallery rather than an unreadable
    listing."""


CanvasShape = Literal["square"]
CANVAS_SIZES: Final[dict[CanvasShape, tuple[int, int]]] = {"square": (2048, 2048)}
"""A canvas image's pixels, which is also the editor's canvas."""
CANVAS_BACKGROUND: Final = (255, 255, 255)
"""What a canvas shows before its layers: opaque white, as Etsy wants no transparency."""


class CanvasMediaEntry(BaseModel):
    """A gallery image drawn entirely by its layers on a blank canvas: it shows no template,
    colour or sample of its own, so no colour's photo and no sample choice depend on it."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]*$")
    canvas: CanvasShape = "square"
    layers: str | None = Field(default=None, exclude_if=lambda layers: layers is None)
    """``./layers/<id>.yaml``, as a mockup's. A canvas without layers is blank, which blocks
    deploy until the image editor draws on it."""

    @property
    def size(self) -> tuple[int, int]:
        return CANVAS_SIZES[self.canvas]


LayeredEntry = TemplateMediaEntry | CanvasMediaEntry
"""A gallery entry that can hold layers: a mockup or a canvas."""

ListingTemplateMedia = MockupChoice | str
SceneId = tuple[str, str | None, SampleChoice | None]


def entry_scene(entry: TemplateMediaEntry, kind: ListingKind) -> SceneId:
    return entry.template, entry.colour, entry.sample if kind == "custom" else None


MediaEntry = TemplateMediaEntry | CanvasMediaEntry | str
"""An explicit template reference, a canvas, or a file ref (ADR-0046's two roots: no prefix
for the workspace, ``./`` for the listing's own directory)."""


def layered_entries(media: Iterable[MediaEntry]) -> list[tuple[int, LayeredEntry]]:
    """``(gallery position, entry)`` for each mockup or canvas with layers, counted from 1."""
    return [
        (position, entry)
        for position, entry in enumerate(media, start=1)
        if not isinstance(entry, str) and entry.layers is not None
    ]


def new_entry_id(taken: Iterable[str], template: str, colour: str | None) -> str:
    base = slugify(template if colour is None else f"{template}-{colour}")
    return allocate(base, taken)


def new_canvas_id(taken: Iterable[str]) -> str:
    return allocate("canvas", taken)


class UnknownMediaTypeError(ValueError):
    def __init__(self, ref: str) -> None:
        allowed = ", ".join((*IMAGE_EXTENSIONS, *VIDEO_EXTENSIONS))
        super().__init__(
            f"media entry {ref!r} is not a file type Etsy accepts; use one of {allowed}"
        )


def media_kind(entry: MediaEntry | ListingTemplateMedia) -> MediaKind:
    if isinstance(entry, MockupChoice | CanvasMediaEntry):
        return "image"
    suffix = PurePosixPath(entry).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        return "image"
    if suffix in VIDEO_EXTENSIONS:
        return "video"
    raise UnknownMediaTypeError(entry)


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
