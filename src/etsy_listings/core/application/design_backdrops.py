"""The backdrop a list draws a design on: light behind a dark design, dark behind a light one."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Literal

import numpy as np
from PIL import Image

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.workspace import Workspace

Backdrop = Literal["light", "dark"]

LIGHT_BELOW = 0.42
"""Mean luminance (0 black to 1 white) of a design's visible pixels under which it reads
better on a light backdrop."""

SAMPLE_EDGE = 32
"""The design is measured from a copy this many px square."""

_BY_FILE: BoundedCache[tuple[str | int, ...], Backdrop] = BoundedCache(4096)
"""Spares a list from rehashing every design file on every request."""

_SAVED: dict[str, Backdrop] = {"light": "light", "dark": "dark"}

# Rec. 709 luma weights for R, G and B.
_LUMA = np.array([0.2126, 0.7152, 0.0722])


def design_backdrop(workspace: Workspace, path: Path) -> Backdrop | None:
    """``None`` for a file that cannot be read as an image."""
    try:
        key = (str(path).casefold(), *file_version(path))
        cached = _BY_FILE.get(key)
        if cached is None:
            cached = _from_disk_cache(workspace, path)
            _BY_FILE.put(key, cached)
    except (OSError, ValueError):
        return None
    return cached


def _from_disk_cache(workspace: Workspace, path: Path) -> Backdrop:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    record = workspace.cache(layout.DESIGN_BACKDROPS_DIR, f"{digest}.txt")
    try:
        saved = record.read_text(encoding="ascii").strip()
    except OSError:
        saved = ""
    known = _SAVED.get(saved)
    if known is not None:
        return known
    backdrop = measure_backdrop(path)
    write_bytes_atomic(record, backdrop.encode("ascii"))
    return backdrop


def measure_backdrop(path: Path) -> Backdrop:
    with Image.open(path) as image:
        small = image.convert("RGBA").resize((SAMPLE_EDGE, SAMPLE_EDGE))
    pixels = np.asarray(small, dtype=np.float64) / 255
    alpha = pixels[..., 3]
    if alpha.sum() == 0:
        return "dark"
    luma = (pixels[..., :3] @ _LUMA * alpha).sum() / alpha.sum()
    return "light" if luma < LIGHT_BELOW else "dark"
