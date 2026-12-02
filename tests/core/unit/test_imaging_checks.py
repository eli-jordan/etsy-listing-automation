"""``core/imaging/checks.py``: the mechanical checks the app and the design agent agree on
(technical design, *What the agent can call*; plan PR 8b)."""

from __future__ import annotations

import io

import numpy as np
import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.errors import RefusedError
from etsy_listings.core.imaging.checks import (
    GREEN,
    MAGENTA,
    design_problems,
    key_colour,
    print_file_problems,
)

from tests.support.t3 import key_design


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def _drawn(size: tuple[int, int], background: str, box: tuple[int, int, int, int]) -> bytes:
    image = Image.new("RGB", size, background)
    ImageDraw.Draw(image).rectangle(box, fill="#202020")
    return _png(image)


@pytest.mark.parametrize(("hex_key", "key"), [("#00ff00", GREEN), ("#ff00ff", MAGENTA)])
def test_the_key_colour_is_read_from_the_corners(hex_key: str, key: tuple[int, int, int]) -> None:
    pixels = np.asarray(Image.open(io.BytesIO(key_design(key=hex_key))).convert("RGB"))

    assert key_colour(pixels) == key


@pytest.mark.parametrize("size", [(1856, 2304), (1536, 2048)], ids=["nano-banana", "gpt-image"])
def test_a_2k_design_on_its_key_colour_passes(size: tuple[int, int]) -> None:
    assert design_problems(key_design(size=size)) == []


def test_a_design_with_no_key_colour_left_cannot_be_cut_out() -> None:
    problems = design_problems(_drawn((1856, 2304), "white", (400, 400, 1400, 1800)))

    assert problems == ["No green or magenta key colour is left around the artwork to cut out."]


def test_artwork_touching_the_canvas_edge_is_named() -> None:
    problems = design_problems(_drawn((1856, 2304), "#00ff00", (400, 0, 1400, 1800)))

    assert problems == ["The artwork touches the edge of the canvas."]


def test_a_design_below_2k_is_named_with_its_size() -> None:
    problems = design_problems(key_design(size=(928, 1152)))

    assert problems == ["928x1152 is below 2K: the short side needs at least 1536 px."]


def test_a_print_file_needs_transparency_not_a_key_colour() -> None:
    transparent = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(transparent).ellipse((1000, 1000, 3500, 4000), fill=(32, 32, 32, 255))

    assert print_file_problems(_png(transparent)) == []
    assert print_file_problems(key_design()) == [
        "The print file has no transparent background: supply a PNG with the artwork cut out."
    ]


def test_bytes_that_are_not_an_image_are_refused() -> None:
    with pytest.raises(RefusedError, match="not an image"):
        design_problems(b"GIF? no")
