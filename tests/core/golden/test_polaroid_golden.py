"""A Polaroid in each corner of a synthetic 2048 px scene, pinned byte for byte: the font is
bundled and Pillow is pinned so Windows and ubuntu CI encode the same file (plan, P6)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from etsy_listings.core.overlays import Polaroid, apply_overlays
from etsy_listings.core.render.io import encode_png

GOLDENS = Path(__file__).parent / "goldens"
PET_PHOTO = Path(__file__).parents[2] / "fixtures" / "render" / "pet-photo.png"


def _scene() -> Image.Image:
    """A warm vertical gradient: identical rows keep the goldens small."""
    rows = np.linspace(0.0, 1.0, 1536, dtype=np.float32)[:, None, None]
    top, bottom = np.array([236, 226, 205]), np.array([150, 120, 95])
    column = (top + (bottom - top) * rows).round().astype(np.uint8)
    return Image.fromarray(np.repeat(column, 2048, axis=1), mode="RGB")


@pytest.mark.parametrize("corner", ["bottom-right", "top-right", "bottom-left", "top-left"])
def test_a_polaroid_in_each_corner_matches_its_golden(corner: str, *, update_goldens: bool) -> None:
    overlay = Polaroid.model_validate(
        {
            "type": "polaroid",
            "image": {"sample_photo": "s1"},
            "corner": corner,
            "caption": "your photo",
        }
    )
    with Image.open(PET_PHOTO) as photo:
        actual = encode_png(apply_overlays(_scene(), [overlay], [photo]))

    golden = GOLDENS / f"polaroid-{corner}.png"
    if update_goldens or not golden.is_file():
        golden.write_bytes(actual)
        if not update_goldens:
            pytest.fail(f"no golden at {golden} -- wrote one. Review it, then re-run.")
        return
    assert actual == golden.read_bytes(), (
        f"{golden.name} changed. Run with --update-goldens and review the picture."
    )
