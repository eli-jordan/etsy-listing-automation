"""The slideshow pin (technical design, *Media and rendering*; spikes, S6): 4-6 of the listing's
gallery images, each cropped as a plain mockup and given the logo, 2.5 s each with a 0.4 s
cross-fade, encoded by PyAV's bundled libx264 as a 1000 × 1000, 30 fps, ``yuv420p`` MP4 with
``+faststart`` and no audio. The cover, which the bulk CSV's Thumbnail names, is the first
slide as a JPEG."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Final

import av
import numpy as np
from PIL import Image

from etsy_listings.core.layers.renderer import LayerRenderer
from etsy_listings.core.pinterest.model import Pin, SlidesSource
from etsy_listings.core.pinterest.render import (
    SQUARE_SIZE,
    Logo,
    PinRenderError,
    cropped_mockup,
    save_jpeg,
    with_logo,
)
from etsy_listings.core.workspace.workspace import Workspace

MIN_SLIDES: Final = 4
MAX_SLIDES: Final = 6
FPS: Final = 30
SLIDE_FRAMES: Final = 75
"""2.5 s at 30 fps. The fade is the last part of each slide's time rather than an overlap, so
a slideshow lasts 2.5 s a slide: 10 s for 4, 15 s for 6."""
FADE_FRAMES: Final = 12
"""0.4 s at 30 fps."""
CRF: Final = "20"
PRESET: Final = "fast"
"""Still pictures and slow fades: libx264's ``fast`` keeps them sharp at ``crf`` 20 in a few
seconds, where the spike's default took 12 s for 9.5 s of video."""


class TooFewSlidesError(PinRenderError):
    def __init__(self, count: int) -> None:
        super().__init__(
            f"a slideshow needs at least {MIN_SLIDES} mockup photos; the listing has {count}"
        )


def pick_slides(gallery: Sequence[str], first: str | None = None) -> tuple[str, ...]:
    """The slideshow's images: ``first`` (its cover), then the gallery in its order, up to
    :data:`MAX_SLIDES`; :class:`TooFewSlidesError` under :data:`MIN_SLIDES`."""
    ordered = list(dict.fromkeys([*([first] if first else []), *gallery]))
    if len(ordered) < MIN_SLIDES:
        raise TooFewSlidesError(len(ordered))
    return tuple(ordered[:MAX_SLIDES])


def render_slideshow(  # noqa: PLR0913 -- the pin, its two files and how to draw the logo
    workspace: Workspace,
    pin: Pin,
    video: Path,
    cover: Path,
    *,
    logo: Logo | None,
    renderer: LayerRenderer,
) -> None:
    """Writes the pin's MP4 to ``video`` and its cover to ``cover``, or raises
    :class:`PinRenderError` (or an ``OSError``) with neither written."""
    if not isinstance(pin.source, SlidesSource):
        raise PinRenderError("only a slideshow is a video pin")
    refs = pin.source.slides
    if len(refs) < MIN_SLIDES:
        raise TooFewSlidesError(len(refs))
    slides = [
        with_logo(
            cropped_mockup(workspace, pin.listing_name, ref), video, logo=logo, renderer=renderer
        )
        for ref in refs[:MAX_SLIDES]
    ]
    encode(slides, video)
    try:
        save_jpeg(slides[0], cover)
    except BaseException:
        video.unlink(missing_ok=True)
        raise


def encode(slides: Sequence[Image.Image], out: Path) -> None:
    """``out`` appears whole or not at all."""
    out.parent.mkdir(parents=True, exist_ok=True)
    temporary = out.with_name(f".{out.name}.{uuid.uuid4().hex}.mp4")
    try:
        with av.open(str(temporary), "w", format="mp4", options={"movflags": "+faststart"}) as mp4:
            stream = mp4.add_stream("libx264", rate=FPS, options={"crf": CRF, "preset": PRESET})
            stream.width, stream.height = SQUARE_SIZE
            stream.pix_fmt = "yuv420p"
            for image in frames(slides):
                for packet in stream.encode(av.VideoFrame.from_ndarray(np.asarray(image))):
                    mp4.mux(packet)
            for packet in stream.encode(None):
                mp4.mux(packet)
        temporary.replace(out)
    finally:
        temporary.unlink(missing_ok=True)


def frames(slides: Sequence[Image.Image]) -> list[Image.Image]:
    """Every frame in order: each slide held, then faded into the next over its last
    :data:`FADE_FRAMES`; the last slide is held to the end."""
    out: list[Image.Image] = []
    for n, slide in enumerate(slides):
        following = slides[n + 1] if n + 1 < len(slides) else None
        hold = SLIDE_FRAMES if following is None else SLIDE_FRAMES - FADE_FRAMES
        out.extend([slide] * hold)
        if following is not None:
            out.extend(
                Image.blend(slide, following, step / (FADE_FRAMES + 1))
                for step in range(1, FADE_FRAMES + 1)
            )
    return out
