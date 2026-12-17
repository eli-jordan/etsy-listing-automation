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

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.imaging.checks import ART_DISTANCE, GREEN, MAGENTA, key_colour
from etsy_listings.core.workspace.file_version import file_version

_CUTOUT_CACHE: BoundedCache[tuple[str, tuple[int | str, ...]], bool] = BoundedCache(2048)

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
KEYED_ART_SHARE: Final = 0.8
"""How much of the canvas's width and height the artwork may fill on :func:`on_key`."""
_LANCZOS: Final = Image.Resampling.LANCZOS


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
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    specks = stats[:, cv2.CC_STAT_AREA] < SPECK_PIXELS
    mask[specks[labels] & (mask > 0)] = 0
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
    big = np.asarray(Image.fromarray(art).resize(size, _LANCZOS))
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


def on_key(design: Path, output: Path, canvas: tuple[int, int]) -> None:
    """:func:`cut_out` undone, for a generator that can't take transparency: ``design``'s
    artwork on flat magenta, centred with clear margins on a ``canvas`` of (width, height)."""
    with Image.open(design) as image:
        rgba = image.convert("RGBA")
    art = rgba.crop(rgba.getchannel("A").getbbox())
    scale = min(canvas[0] * KEYED_ART_SHARE / art.width, canvas[1] * KEYED_ART_SHARE / art.height)
    art = art.resize((round(art.width * scale), round(art.height * scale)), _LANCZOS)
    keyed = Image.new("RGB", canvas, MAGENTA)
    keyed.paste(art, ((canvas[0] - art.width) // 2, (canvas[1] - art.height) // 2), art)
    output.parent.mkdir(parents=True, exist_ok=True)
    keyed.save(output, "PNG")


def _check_cut_out(design: Path) -> bool:
    with Image.open(design) as image:
        return image.mode == "RGBA" and bool(image.getchannel("A").getextrema()[0] == 0)


def is_cut_out(design: Path) -> bool:
    """Whether ``design`` has a transparent background. An alpha channel alone isn't one: some
    generators return their key colour as opaque RGBA. ``OSError`` for a file that is not a
    readable image."""
    resolved = design.resolve()
    key = (str(resolved).casefold(), file_version(resolved))
    return _CUTOUT_CACHE.get_or_compute(key, lambda: _check_cut_out(resolved))


def require_cut_out(design: Path) -> Path:
    """``design``, when it :func:`is_cut_out`; else ``ValueError``."""
    if not is_cut_out(design):
        raise ValueError("its background is not cut out")
    return design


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


def printable(path: Path, cache_dir: Path) -> Path:
    """``path`` when it has transparency of its own, else its key-colour cutout, kept in
    ``cache_dir`` per file version: a listing's style reference may sit on its key colour, and
    previews on a mockup until the listing has a sample. Proofs are saved cut out
    (:func:`require_cut_out`). Raises ``ValueError`` as :func:`cut_out` does, and ``OSError``
    for a file that is not a readable image."""
    with Image.open(path) as image:
        if image.mode == "RGBA":
            return path
    stat = path.stat()
    key = hashlib.sha256(f"{path}|{stat.st_mtime_ns}|{stat.st_size}".encode()).hexdigest()
    return made_once(cache_dir / f"{key[:32]}.png", lambda partial: cut_out(path, partial))
