"""The mechanical checks on a design, shared by the app and the design agent so they agree
(technical design, *What the agent can call*; plan PR 8b). ``etsy-listings design check``
and ``add-version`` run them; fulfilment's print gates build on them (plan PR 16).

The generator can't make transparency, so a design arrives as artwork on a flat green or
magenta key colour, which the app cuts out later. A design passes when that key colour is
still around the artwork, the artwork stays clear of the canvas edge, and it is at the
generator's 2K. The key colour code moved here from the etsy-research-design skill's
``generate_designs.py``, which imports it.
"""

from __future__ import annotations

import io
from typing import Final

import numpy as np
from PIL import Image, UnidentifiedImageError

from etsy_listings.core.errors import RefusedError

GREEN: Final = (0, 255, 0)
MAGENTA: Final = (255, 0, 255)
OPAQUE: Final = 255
KEY_TOLERANCE: Final = 110
"""How far a background corner may sit from the pure key colour."""
ART_DISTANCE: Final = 120
"""Pixels this far from the key colour are artwork."""
FULL_2K: Final = 1536
"""The shorter short side of the two generators' 2K output: GPT Image 2's 1536x2048, beside
Nano Banana's 1856x2304. A 1K answer is 928 or 1024 wide."""
EDGE_BAND: Final = 4
"""Pixels along each side where artwork counts as touching the edge."""
EDGE_SPECKS: Final = 12
"""Artwork pixels the edge band may hold before it counts: generator noise, not artwork."""

KEY_GONE: Final = "No green or magenta key colour is left around the artwork to cut out."
AT_EDGE: Final = "The artwork touches the edge of the canvas."
SEMI_MEASURE_SCALE: Final = 5
"""The semi-transparent share is measured on the print file at a fifth of its size, as the
skill script measures it."""
NOT_TRANSPARENT: Final = (
    "The print file has no transparent background: supply a PNG with the artwork cut out."
)


class UnreadableImageError(RefusedError):
    def __init__(self) -> None:
        super().__init__("The file is not an image the app can read.")


def key_colour(pixels: np.ndarray) -> tuple[int, int, int]:
    """The key colour in an RGB array's corners: green or magenta, else ``ValueError``."""
    corners = pixels[[8, 8, -9, -9], [8, -9, 8, -9]].astype(float).mean(axis=0)
    for colour in (GREEN, MAGENTA):
        if np.linalg.norm(corners - colour) < KEY_TOLERANCE:
            return colour
    raise ValueError(f"background is {corners.round().tolist()}, neither green nor magenta")


def design_problems(data: bytes) -> list[str]:
    """What a version on its key colour fails, as sentences the seller reads; ``[]`` passes."""
    image = _read(data)
    pixels = np.asarray(image.convert("RGB"))
    problems = []
    try:
        key = key_colour(pixels)
    except ValueError:
        problems.append(KEY_GONE)
    else:
        distance = np.linalg.norm(pixels.astype(np.int32) - np.array(key), axis=2)
        if _touches_edge(distance > ART_DISTANCE):
            problems.append(AT_EDGE)
    return [*problems, *_resolution(image)]


def print_file_problems(data: bytes, required: tuple[int, int] | None = None) -> list[str]:
    """What a hand-made print file (``design print-file``) fails: it is already cut out, so
    it needs transparency instead of a key colour, and the ``required`` pixels of the
    garment's print area when the caller knows them."""
    return _print_file_problems(_read(data), required)


def print_gate_problems(data: bytes, *, semi_limit: float, required: tuple[int, int]) -> list[str]:
    """Fulfilment's step 3 (technical design, *Print files and fulfilment*): the print file
    checks against the ``required`` pixels of the garment's print area, plus the
    semi-transparency share, against the shop's
    ``custom_designs.print_files.semi_transparent_limit``."""
    image = _read(data)
    share = semi_transparent_share(image)
    semi = [f"{share:.1%} of it is semi-transparent."] if share > semi_limit else []
    return [*_print_file_problems(image, required), *semi]


def semi_transparent_share(image: Image.Image) -> float:
    width, height = image.size
    measured = (max(1, width // SEMI_MEASURE_SCALE), max(1, height // SEMI_MEASURE_SCALE))
    small = np.asarray(image.getchannel("A").resize(measured))
    return float(((small > 0) & (small < OPAQUE)).mean())


def _print_file_problems(image: Image.Image, required: tuple[int, int] | None) -> list[str]:
    alpha = np.asarray(image.getchannel("A"))
    size = _print_area(image, required)
    if not (alpha == 0).any():
        return [NOT_TRANSPARENT, *size]
    return [*([AT_EDGE] if _touches_edge(alpha > 0) else []), *size]


def _print_area(image: Image.Image, required: tuple[int, int] | None) -> list[str]:
    if required is None:
        return []
    (width, height), (need_width, need_height) = image.size, required
    if width >= need_width and height >= need_height:
        return []
    return [
        f"{width}x{height} is too small for the garment's print area: it needs at least "
        f"{need_width}x{need_height}."
    ]


def _read(data: bytes) -> Image.Image:
    """Decoded as RGBA: an image without alpha reads as fully opaque."""
    try:
        with Image.open(io.BytesIO(data)) as opened:
            image: Image.Image = opened.convert("RGBA")
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise UnreadableImageError from exc
    return image


def _touches_edge(art: np.ndarray) -> bool:
    band = np.zeros(art.shape, bool)
    band[:EDGE_BAND], band[-EDGE_BAND:], band[:, :EDGE_BAND], band[:, -EDGE_BAND:] = (True,) * 4
    return int((art & band).sum()) > EDGE_SPECKS


def _resolution(image: Image.Image) -> list[str]:
    if min(image.size) >= FULL_2K:
        return []
    width, height = image.size
    return [f"{width}x{height} is below 2K: the short side needs at least {FULL_2K} px."]
