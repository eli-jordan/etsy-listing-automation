"""Makes the app's Home Screen icons and browser favicon from one square artwork.

The artwork is the stamped-shirt icon generated in Kittl on 2026-12-08 (upload
``cmxespimk000500il4lqupn9h`` in the seller's Kittl library, 1024px). Writes into
``src/ui/public/``, which Vite copies to the root of the built app:

- ``apple-touch-icon.png`` (180px): what iOS puts on the Home Screen.
- ``icon-192.png`` and ``icon-512.png``: the web app manifest's icons.
- ``favicon.png`` (64px): cropped to the stamp's ring and transparent outside it,
  so it fills a 16px browser tab and sits on light and dark tab bars alike.

Run with ``uv run python scripts/make_app_icons.py ARTWORK.png``.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parents[1] / "src" / "ui" / "public"
# Clay ink is red well above green; the paper is not.
INK_RED_OVER_GREEN = 60
# A row or column belongs to the ring when it holds this much ink, not a stray speckle.
INK_PIXELS_PER_LINE = 40
FAVICON_MARGIN = 1.04


def _resized(image: Image.Image, size: int) -> Image.Image:
    return image.resize((size, size), Image.Resampling.LANCZOS)


def _ring_box(image: Image.Image) -> tuple[int, int, int, int]:
    """The bounding box of the stamp's inked ring."""
    width, height = image.size
    red, green = image.getchannel("R").tobytes(), image.getchannel("G").tobytes()
    inked = [
        [red[y * width + x] - green[y * width + x] > INK_RED_OVER_GREEN for x in range(width)]
        for y in range(height)
    ]
    rows = [y for y in range(height) if sum(inked[y]) > INK_PIXELS_PER_LINE]
    cols = [x for x in range(width) if sum(row[x] for row in inked) > INK_PIXELS_PER_LINE]
    return cols[0], rows[0], cols[-1] + 1, rows[-1] + 1


def _favicon(image: Image.Image) -> Image.Image:
    left, top, right, bottom = _ring_box(image)
    cx, cy = (left + right) / 2, (top + bottom) / 2
    half = max(right - left, bottom - top) / 2 * FAVICON_MARGIN
    ring = image.crop((round(cx - half), round(cy - half), round(cx + half), round(cy + half)))
    round_icon = _resized(ring, 256).convert("RGBA")
    mask = Image.new("L", round_icon.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, 255, 255), fill=255)
    round_icon.putalpha(mask)
    return _resized(round_icon, 64)


def make_icons(artwork: Path, out: Path = PUBLIC) -> None:
    image = Image.open(artwork).convert("RGB")
    out.mkdir(parents=True, exist_ok=True)
    _resized(image, 180).save(out / "apple-touch-icon.png", optimize=True)
    _resized(image, 192).save(out / "icon-192.png", optimize=True)
    palette = _resized(image, 512).quantize(256, method=Image.Quantize.MEDIANCUT)
    palette.save(out / "icon-512.png", optimize=True)
    _favicon(image).save(out / "favicon.png", optimize=True)


if __name__ == "__main__":
    make_icons(Path(sys.argv[1]))
