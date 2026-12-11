"""Draws overlays, what sits on top of a listing's mockup (spec, *Overlays*)."""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import ExitStack
from pathlib import Path
from typing import Final

from PIL import Image

from etsy_listings.core.config.overlays import Overlay, OverlayImage, Polaroid
from etsy_listings.core.overlays import polaroid

OVERLAY_REVISION: Final = 1
"""Part of every overlay hash: raising it re-renders every overlaid image, on purpose, when the
look changes."""


def apply_overlays(
    scene: Image.Image, overlays: Sequence[Overlay], images: Sequence[Image.Image]
) -> Image.Image:
    """``scene`` with each overlay drawn in list order, so later ones sit on top. ``images[i]``
    is ``overlays[i]``'s picture."""
    drawn = scene.convert("RGB")
    for overlay, image in zip(overlays, images, strict=True):
        match overlay:
            case Polaroid():
                drawn = polaroid.draw(drawn, image, overlay)
    return drawn


def draw_overlay_files(
    scene: Image.Image, overlays: Sequence[Overlay], files: Sequence[Path]
) -> Image.Image:
    """:func:`apply_overlays` with each overlay's picture read from ``files[i]``."""
    with ExitStack() as opened:
        images = [opened.enter_context(Image.open(path)) for path in files]
        return apply_overlays(scene, overlays, images)


__all__ = [
    "OVERLAY_REVISION",
    "Overlay",
    "OverlayImage",
    "Polaroid",
    "apply_overlays",
    "draw_overlay_files",
]
