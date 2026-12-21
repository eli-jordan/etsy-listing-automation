"""Makes the Chrome extension's icons from one square artwork.

The artwork is a speech bubble stamped round the app icon's shirt, in the same clay ink on
paper (``scripts/make_app_icons.py``). It was generated in Kittl on 2026-12-21 (upload
``cmxxtgquz000000ilmslcweor`` in the seller's Kittl library, 1024px). Writes
``icon-16.png``, ``icon-32.png``, ``icon-48.png`` and ``icon-128.png`` into
``src/browser-extension/chrome/public/icons/``, which Vite copies into the build.

Each icon is cropped to the stamp and transparent outside the bubble's outline, so it
fills Chrome's toolbar and extensions page and sits on light and dark themes alike. The
paper inside the bubble stays.

Run with ``uv run python scripts/make_extension_icons.py ARTWORK.png``.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

CHROME = Path(__file__).resolve().parents[1] / "src" / "browser-extension" / "chrome"
PUBLIC = CHROME / "public" / "icons"
SIZES = (16, 32, 48, 128)
# Clay ink is red well above green; the paper is not.
INK_RED_OVER_GREEN = 60
# Grows the speckled ink until the outline is one closed line the flood fill can't leak through.
SEAL_PX = 15
MARGIN = 1.03
WORK_SIZE = 512
# The flood fill's marker for paper outside the outline, and the alpha that counts as inside.
OUTSIDE = 128
HALF_OPAQUE = 128


def _ink(image: Image.Image) -> Image.Image:
    red, green = image.getchannel("R"), image.getchannel("G")
    over = ImageChops.subtract(red, green)
    return over.point(lambda v: 255 if v > INK_RED_OVER_GREEN else 0)


def _inside(image: Image.Image) -> Image.Image:
    """White over the stamp and everything its outline encloses, black outside it."""
    sealed = _ink(image).filter(ImageFilter.MaxFilter(SEAL_PX))
    region = sealed.copy()
    ImageDraw.floodfill(region, (0, 0), OUTSIDE)
    outside = region.point(lambda v: 255 if v == OUTSIDE else 0)
    # Shrink back by the growth the seal added, then soften the edge for resampling.
    inside = ImageChops.invert(outside).filter(ImageFilter.MinFilter(SEAL_PX // 2 * 2 - 1))
    return inside.filter(ImageFilter.GaussianBlur(1.5))


def _icon(image: Image.Image) -> Image.Image:
    alpha = _inside(image)
    bbox = alpha.point(lambda v: 255 if v > HALF_OPAQUE else 0).getbbox()
    left, top, right, bottom = bbox or (0, 0, *image.size)
    cx, cy = (left + right) / 2, (top + bottom) / 2
    half = max(right - left, bottom - top) / 2 * MARGIN
    box = (round(cx - half), round(cy - half), round(cx + half), round(cy + half))
    icon = image.convert("RGBA")
    icon.putalpha(alpha)
    return icon.crop(box).resize((WORK_SIZE, WORK_SIZE), Image.Resampling.LANCZOS)


def make_icons(artwork: Path, out: Path = PUBLIC) -> None:
    icon = _icon(Image.open(artwork).convert("RGB"))
    out.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        icon.resize((size, size), Image.Resampling.LANCZOS).save(
            out / f"icon-{size}.png", optimize=True
        )


if __name__ == "__main__":
    make_icons(Path(sys.argv[1]))
