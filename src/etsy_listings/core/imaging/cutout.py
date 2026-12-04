"""The key-colour cutout: a design on its flat green or magenta key becomes a transparent
print file the size of the garment's print area, with the artwork centred near the top
(technical design, *Print files and fulfilment*, step 2). Moved from the
etsy-research-design skill's ``generate_designs.py``, which imports it (plan PR 16).
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Final

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

from etsy_listings.core.imaging.checks import ART_DISTANCE, GREEN, key_colour

CANVAS: Final = (4500, 5400)
"""The print canvas when no print area is given: the T-shirt front's."""
ART_SHARE: Final = (4300 / 4500, 5000 / 5400)
"""How much of the canvas's width and height the artwork may fill."""
TOP_SHARE: Final = 150 / 5400
"""The gap above the artwork, as a share of the canvas's height."""
SPECK_PIXELS: Final = 12
EDGE_BLUR: Final = 1.2
EDGE_THRESHOLD: Final = 150
ERODE_ITERATIONS: Final = 2
"""Pulls the edge in past any key-coloured fringe."""
PRINT_DPI: Final = (300, 300)


def despill(pixels: np.ndarray, key: tuple[int, int, int]) -> np.ndarray:
    """Remove the tint the key colour leaves on the artwork."""
    wide = pixels.astype(np.int32)
    red, green, blue = wide[..., 0], wide[..., 1], wide[..., 2]
    if key == GREEN:
        green = np.minimum(green, np.maximum(red, blue))
    else:
        excess = np.maximum(np.minimum(red, blue) - green, 0)
        red, blue = red - excess, blue - excess
    return np.dstack([red, green, blue]).astype(np.uint8)


def art_mask(pixels: np.ndarray, key: tuple[int, int, int]) -> np.ndarray:
    """255 where a pixel is far enough from the key colour to be artwork, specks removed."""
    distance = np.linalg.norm(pixels.astype(np.int32) - np.array(key), axis=2)
    mask: NDArray[np.uint8] = (distance > ART_DISTANCE).astype(np.uint8) * 255
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] < SPECK_PIXELS:
            mask[labels == label] = 0
    return mask


def cut_out(raw: Path, output: Path, canvas: tuple[int, int] = CANVAS) -> None:
    """Cut ``raw`` off its key colour into a hard-edged print file at ``output``, ``canvas``
    (width, height) pixels. Raises ``ValueError`` when the corners are no key colour or
    nothing is left on the key."""
    with Image.open(raw) as image:
        pixels = np.asarray(image.convert("RGB"))
    key = key_colour(pixels)
    mask = art_mask(pixels, key)
    ys, xs = np.where(mask)
    if not xs.size:
        raise ValueError("no artwork on the background")
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    art = despill(pixels, key)[box[1] : box[3], box[0] : box[2]]
    edge = mask[box[1] : box[3], box[0] : box[2]]
    max_art = (round(canvas[0] * ART_SHARE[0]), round(canvas[1] * ART_SHARE[1]))
    top = round(canvas[1] * TOP_SHARE)
    scale = min(max_art[0] / art.shape[1], max_art[1] / art.shape[0])
    size = (round(art.shape[1] * scale), round(art.shape[0] * scale))
    big = np.asarray(Image.fromarray(art).resize(size, Image.Resampling.LANCZOS))
    alpha = _hard_edge(cv2.resize(edge, size, interpolation=cv2.INTER_CUBIC))
    printed = np.zeros((canvas[1], canvas[0], 4), np.uint8)
    left = (canvas[0] - size[0]) // 2
    area = printed[top : top + size[1], left : left + size[0]]
    area[..., :3] = big
    area[..., 3] = alpha
    printed[printed[..., 3] == 0] = 0
    output.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(printed).save(output, "PNG", dpi=PRINT_DPI)


def _hard_edge(mask: np.ndarray) -> np.ndarray:
    """The art mask as a hard alpha: smoothed, thresholded, then pulled in past the fringe."""
    soft = cv2.GaussianBlur(mask, (0, 0), EDGE_BLUR)
    return np.asarray(
        cv2.erode(
            (soft > EDGE_THRESHOLD).astype(np.uint8) * 255,
            np.ones((3, 3), np.uint8),
            iterations=ERODE_ITERATIONS,
        ),
        dtype=np.uint8,
    )


def see_through(raw: Path, output: Path) -> None:
    """``raw`` with its key colour made transparent, at its own size and place: the design as
    a proof shows it to the buyer. Raises ``ValueError`` as :func:`cut_out` does."""
    with Image.open(raw) as image:
        pixels = np.asarray(image.convert("RGB"))
    key = key_colour(pixels)
    mask = art_mask(pixels, key)
    if not mask.any():
        raise ValueError("no artwork on the background")
    shown = np.dstack([despill(pixels, key), _hard_edge(mask)])
    shown[shown[..., 3] == 0] = 0
    output.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(shown).save(output, "PNG")


def made_once(path: Path, make: Callable[[Path], None]) -> Path:
    """``path``, made by ``make`` the first time it is asked for."""
    if path.is_file():
        return path
    # Several requests may ask for one file at once: each makes a file of its own, and the
    # first to finish wins.
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(f"{path.stem}.{uuid.uuid4().hex}.part.png")
    make(partial)
    try:
        partial.replace(path)
    except OSError:
        if not path.is_file():
            raise
        partial.unlink(missing_ok=True)
    return path


def _cached(path: Path, cache_dir: Path, kind: str) -> Path:
    stat = path.stat()
    key = hashlib.sha256(f"{kind}|{path}|{stat.st_mtime_ns}|{stat.st_size}".encode()).hexdigest()
    return cache_dir / f"{key[:32]}.png"


def proof_design(path: Path, cache_dir: Path) -> Path:
    """``path`` when it has transparency of its own, else :func:`see_through` of it, kept in
    ``cache_dir`` per file version. A design with no key colour to cut, or that isn't an
    image this can read, is sent as it is."""
    try:
        with Image.open(path) as image:
            if image.mode == "RGBA":
                return path
        return made_once(
            _cached(path, cache_dir, "proof"), lambda partial: see_through(path, partial)
        )
    except (ValueError, OSError):
        return path


def printable(path: Path, cache_dir: Path) -> Path:
    """``path`` when it has transparency of its own, else its key-colour cutout, kept in
    ``cache_dir`` per file version: the design agent's proofs sit on a flat key colour that
    fulfilment cuts out before printing. Raises ``ValueError`` as :func:`cut_out` does, and
    ``OSError`` for a file that is not a readable image."""
    with Image.open(path) as image:
        if image.mode == "RGBA":
            return path
    stat = path.stat()
    key = hashlib.sha256(f"{path}|{stat.st_mtime_ns}|{stat.st_size}".encode()).hexdigest()
    return made_once(cache_dir / f"{key[:32]}.png", lambda partial: cut_out(path, partial))
