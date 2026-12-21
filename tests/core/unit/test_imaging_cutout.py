"""The key-colour cutout and despill, moved from the etsy-research-design skill's
``generate_designs.py`` into ``core/imaging/`` (plan PR 16). The digests were captured from
the script's own functions before the move, so the moved code is pinned to the same pixels.
"""

from __future__ import annotations

import hashlib
import platform
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.imaging.checks import GREEN, MAGENTA, key_colour
from etsy_listings.core.imaging.cutout import (
    art_mask,
    cut_out,
    despill,
    on_key,
    require_cut_out,
)

RED = (200, 30, 30)


def _block(background: tuple[int, int, int]) -> Image.Image:
    """The script's test fixture: a solid block on the key colour."""
    image = Image.new("RGB", (400, 500), background)
    image.paste(RED, (100, 100, 300, 400))
    return image


def _soft(background: tuple[int, int, int]) -> Image.Image:
    """Soft edges with a key-tinted ring, a dark bar, a thin line and a speck."""
    big = Image.new("RGB", (1200, 1400), background)
    draw = ImageDraw.Draw(big)
    tint = (230, 120, 230) if background == MAGENTA else (120, 230, 110)
    draw.ellipse((260, 300, 940, 1100), fill=tint)
    draw.ellipse((300, 340, 900, 1060), fill=(200, 140, 60))
    draw.rectangle((420, 500, 780, 560), fill=(20, 20, 20))
    draw.line((300, 1180, 900, 1220), fill=(240, 240, 240), width=6)
    draw.rectangle((100, 100, 104, 104), fill=(10, 10, 200))
    return big.resize((600, 700), Image.Resampling.LANCZOS)


BLOCK_CUT = "549d5219073259450409d7912b23f7499c3d176406167bb9b2b8dfc62e74a26f"
BLOCK_DESPILL = "c80f0a05cc7b744fbdc4fa4163e362f05e22d3f4b8915e368b8ae93a4c73da50"
BLOCK_MASK = "6ef86169a2bd1860ba00d2ea36445b543ebebf0c79eb107aa86584cfe21e1016"
CAPTURED = {
    # name: (fixture, cut print, despilled raw, art mask), from generate_designs.py at ddd0c953.
    "green block": (lambda: _block(GREEN), BLOCK_CUT, BLOCK_DESPILL, BLOCK_MASK),
    "magenta block": (lambda: _block(MAGENTA), BLOCK_CUT, BLOCK_DESPILL, BLOCK_MASK),
    "magenta soft": (
        lambda: _soft(MAGENTA),
        "ae49d2212fbc36dd18adbbf3210605c54f91908a88e08223c5f3c67a904f12fd",
        "996c86c18e3a1cb61c5aa0085575daff10ed2c6fd0ded0620cc75bb63bfb3e92",
        "304a737da7a745b73dff1cf9cff3da93dfb26526633ff2428a54f45fb3650701",
    ),
    "green soft": (
        lambda: _soft(GREEN),
        "67211e6d5385d5dfc418382e48f022172c2b0c47bb27b319e28fc58a6dcbdee8",
        "46b7e089d8aad63e3be8874941ce074314ad0ffa2fdece92de0ae15f11656789",
        "79c926d775fe8528d062d751f385df375b7a2852b3f496ad7b91587d4ead0b56",
    ),
}


ARM64_CUTS = {
    "magenta soft": "23bd8ceb3343816b2f570bc36364875e3824682bf5362ac703eac30f9274fc9b",
    "green soft": "16ac4052c11262fcb7d22f3e36f969c59702017fb26f9c26805203c56149d593",
}
"""The soft fixtures' cut prints on arm64, captured on an Apple silicon Mac: resampling there
rounds some soft-edge pixels differently from x86, where the digests above were captured."""


def _cut_digest(name: str, x86: str) -> str:
    if platform.machine() in ("arm64", "aarch64"):
        return ARM64_CUTS.get(name, x86)
    return x86


def _digest(pixels: np.ndarray) -> str:
    return hashlib.sha256(np.ascontiguousarray(pixels).tobytes()).hexdigest()


@pytest.mark.parametrize("name", CAPTURED)
def test_the_moved_cutout_matches_the_script_pixel_for_pixel(name: str, tmp_path: Path) -> None:
    make, cut, despilled, mask = CAPTURED[name]
    raw = tmp_path / "raw.png"
    make().save(raw)
    with Image.open(raw) as image:
        pixels = np.asarray(image.convert("RGB"))
    key = key_colour(pixels)

    cut_out(raw, tmp_path / "print.png")

    with Image.open(tmp_path / "print.png") as image:
        assert (image.size, image.mode) == ((4500, 5400), "RGBA")
        assert _digest(np.asarray(image)) == _cut_digest(name, cut)
    assert _digest(despill(pixels, key)) == despilled
    assert _digest(art_mask(pixels, key)) == mask


def test_a_green_tint_is_taken_off_the_artwork() -> None:
    tinted = np.array([[[180, 210, 60]]], dtype=np.uint8)
    assert despill(tinted, GREEN).tolist() == [[[180, 180, 60]]]


def test_fine_lines_survive_the_cutout(tmp_path: Path) -> None:
    """Hatching three pixels wide is still lines, not dots: the edge is trimmed at the print's
    size, where two pixels are less than one of the design's."""
    raw = Image.new("RGB", (1600, 2000), MAGENTA)
    draw = ImageDraw.Draw(raw)
    for x in range(200, 1400, 12):
        draw.line((x, 200, x, 1800), fill=(20, 20, 20), width=3)
    raw.save(tmp_path / "raw.png")

    cut_out(tmp_path / "raw.png", tmp_path / "cut.png")

    with Image.open(tmp_path / "cut.png") as image:
        alpha = np.asarray(image)[..., 3] > 0
    rows = np.nonzero(alpha.any(axis=1))[0]
    middle = alpha[rows.min() + 10 : rows.max() - 10]
    starts = np.diff(middle.astype(int), axis=1) == 1
    assert (starts.sum(axis=1) == len(range(200, 1400, 12))).all(), "every line, at every height"


def test_a_cut_out_design_goes_back_on_the_key_colour_for_an_edit(tmp_path: Path) -> None:
    _block(MAGENTA).save(tmp_path / "raw.png")
    cut_out(tmp_path / "raw.png", tmp_path / "v1.png")

    on_key(tmp_path / "v1.png", tmp_path / "keyed.png", (1856, 2304))

    with Image.open(tmp_path / "keyed.png") as image:
        assert (image.size, image.mode) == ((1856, 2304), "RGB")
        pixels = np.asarray(image)
    assert key_colour(pixels) == MAGENTA
    assert pixels[1152, 928].tolist() == list(RED)
    art = np.nonzero(art_mask(pixels, MAGENTA))
    assert art[0].min() > 200
    assert art[1].min() > 150


def test_only_a_cut_out_design_prints(tmp_path: Path) -> None:
    transparent, raw, opaque, broken = (
        tmp_path / f"{name}.png" for name in ("cut", "raw", "opaque", "broken")
    )
    Image.new("RGBA", (40, 40), (0, 0, 0, 0)).save(transparent)
    _block(MAGENTA).save(raw)
    _block(MAGENTA).convert("RGBA").save(opaque)
    broken.write_bytes(b"not an image")

    assert require_cut_out(transparent) == transparent
    for design in (raw, opaque):
        with pytest.raises(ValueError, match="background is not cut out"):
            require_cut_out(design)
    with pytest.raises(OSError, match="cannot identify"):
        require_cut_out(broken)
