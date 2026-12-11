"""What an overlay draws on a mockup (spec, *Overlays*), through ``apply_overlays``: the
Polaroid's corner and tilt, its scale, Fill and Whole, its caption and paint order."""

from __future__ import annotations

import numpy as np
import pytest
from PIL import Image

from etsy_listings.core.overlays import Polaroid, apply_overlays
from etsy_listings.core.render.io import encode_png

SCENE_GREY = (200, 200, 200)
RED = (220, 30, 30)
BLUE = (30, 60, 220)


def _scene(width: int = 2048) -> Image.Image:
    return Image.new("RGB", (width, width * 3 // 4), SCENE_GREY)


def _photo(colour: tuple[int, int, int] = RED, size: tuple[int, int] = (400, 400)) -> Image.Image:
    return Image.new("RGB", size, colour)


def _polaroid(**fields: object) -> Polaroid:
    return Polaroid.model_validate({"type": "polaroid", "image": {"ref": "x.png"}, **fields})


def _mask(image: Image.Image, colour: tuple[int, int, int], tolerance: int = 12) -> np.ndarray:
    pixels = np.asarray(image).astype(np.int16)
    return np.all(np.abs(pixels - np.array(colour)) <= tolerance, axis=-1)


def _box(mask: np.ndarray) -> tuple[int, int, int, int]:
    rows, cols = np.nonzero(mask)
    return int(cols.min()), int(rows.min()), int(cols.max()), int(rows.max())


def _leans_left(mask: np.ndarray) -> bool:
    """A clockwise tilt raises the window's top-left corner: its topmost pixel is left of
    centre."""
    left, top, right, _ = _box(mask)
    top_cols = np.nonzero(mask[top])[0]
    return float(top_cols.mean()) < (left + right) / 2


@pytest.mark.parametrize(
    ("corner", "right", "bottom", "clockwise"),
    [
        ("bottom-right", True, True, True),
        ("top-right", True, False, False),
        ("bottom-left", False, True, False),
        ("top-left", False, False, True),
    ],
)
def test_the_card_lands_in_its_corner_with_that_corners_tilt(
    corner: str, *, right: bool, bottom: bool, clockwise: bool
) -> None:
    scene = _scene()
    drawn = apply_overlays(scene, [_polaroid(corner=corner)], [_photo()])

    window = _mask(drawn, RED)
    left, top, far_right, far_bottom = _box(window)
    width, height = scene.size
    assert ((left + far_right) / 2 > width / 2) is right
    assert ((top + far_bottom) / 2 > height / 2) is bottom
    assert _leans_left(window) is clockwise


def test_the_card_scales_with_the_scenes_width() -> None:
    small = _mask(apply_overlays(_scene(1024), [_polaroid()], [_photo()]), RED)
    large = _mask(apply_overlays(_scene(2048), [_polaroid()], [_photo()]), RED)

    small_left, _, small_right, _ = _box(small)
    large_left, _, large_right, _ = _box(large)
    assert abs((large_right - large_left) - 2 * (small_right - small_left)) <= 4
    assert large.sum() == pytest.approx(4 * small.sum(), rel=0.03)


def test_fill_crops_the_photo_to_the_window_and_whole_fits_it_inside() -> None:
    wide = _photo(size=(800, 400))
    fill = _mask(apply_overlays(_scene(), [_polaroid(fit="fill")], [wide]), RED).sum()
    whole = _mask(apply_overlays(_scene(), [_polaroid(fit="whole")], [wide]), RED).sum()

    assert whole == pytest.approx(fill / 2, rel=0.03)


@pytest.mark.parametrize(
    ("image", "expected"),
    [
        ({"sample_proof": {"id": "s1", "proof": "v1"}}, "whole"),
        ({"sample_photo": "s1"}, "fill"),
        ({"ref": "common-media/cat.png"}, "fill"),
    ],
)
def test_fit_defaults_to_whole_for_a_proof_and_fill_otherwise(
    image: dict[str, object], expected: str
) -> None:
    wide = _photo(size=(800, 400))
    default = apply_overlays(_scene(), [_polaroid(image=image)], [wide])
    explicit = apply_overlays(_scene(), [_polaroid(image=image, fit=expected)], [wide])

    assert np.array_equal(np.asarray(default), np.asarray(explicit))


def _ink(image: Image.Image) -> int:
    return int(np.all(np.asarray(image) < 70, axis=-1).sum())


def test_an_empty_caption_draws_no_text() -> None:
    blank = apply_overlays(_scene(), [_polaroid()], [_photo()])
    captioned = apply_overlays(_scene(), [_polaroid(caption="your photo")], [_photo()])

    assert _ink(blank) == 0
    assert _ink(captioned) > 500


def test_later_overlays_paint_over_earlier_ones_in_one_corner() -> None:
    overlays = [_polaroid(), _polaroid()]
    red_then_blue = apply_overlays(_scene(), overlays, [_photo(RED), _photo(BLUE)])
    blue_then_red = apply_overlays(_scene(), overlays, [_photo(BLUE), _photo(RED)])

    assert _mask(red_then_blue, RED).sum() == 0
    assert _mask(red_then_blue, BLUE).sum() > 0
    assert _mask(blue_then_red, BLUE).sum() == 0


def test_no_overlays_leave_the_scene_as_it_was() -> None:
    scene = _scene()

    assert np.array_equal(np.asarray(apply_overlays(scene, [], [])), np.asarray(scene))


def test_two_runs_encode_the_same_bytes() -> None:
    def run() -> bytes:
        overlay = _polaroid(caption="your photo", corner="top-left")
        return encode_png(apply_overlays(_scene(), [overlay], [_photo(size=(640, 480))]))

    assert run() == run()


def test_an_overlay_image_names_exactly_one_source() -> None:
    with pytest.raises(ValueError, match="exactly one"):
        _polaroid(image={"ref": "a.png", "sample_photo": "s1"})
    with pytest.raises(ValueError, match="exactly one"):
        _polaroid(image={})
