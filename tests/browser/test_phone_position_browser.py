"""Adjust position on a phone's image page: the design moved on the picture itself, in
Chromium with a finger and in WebKit, the engine of the seller's iPhone."""

from __future__ import annotations

import io

import pytest
from PIL import Image, ImageChops, ImageStat

pytestmark = pytest.mark.browser

_BOX = "Design position — drag to move, arrow keys to nudge"


def _open_image(page, label: str = "Flat Lay 01 · Black"):
    page.goto(f"{page.url.rstrip('/')}/listings/take-a-hike/images")
    page.get_by_role("heading", name="Listing images").wait_for(state="visible")
    page.get_by_role("button", name=f"Open {label}", exact=True).click()
    image = page.get_by_role("dialog", name="Image 1 of 4")
    image.wait_for(state="visible")
    return image


def _shot(page, clip: dict) -> Image.Image:
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")


def test_webkit_draws_a_dragged_design_on_the_picture_where_it_was(webkit_phone_page) -> None:
    """Seller review 5, "Adjust position doesn't work": on an iPhone the live scene, a WebGL
    canvas inside the stage's SVG (a foreignObject), was painted unscaled at the first move, a
    zoomed crop over the picture and its handles. The picture below the design must stay put
    while the design follows the pointer."""
    page = webkit_phone_page
    image = _open_image(page)
    image.get_by_role("button", name="Adjust position").click()
    box = page.get_by_role("button", name=_BOX)
    box.wait_for(state="visible")
    page.wait_for_timeout(600)  # the pictures under the live scene load
    stage = page.locator(".tp-stage").bounding_box()
    design = box.bounding_box()
    # The picture under the design's box, which a small move never reaches.
    top = design["y"] + design["height"] + 30
    clip = {"x": stage["x"], "y": top, "width": stage["width"], "height": 40}
    assert top + 40 <= stage["y"] + stage["height"]
    before = _shot(page, clip)

    centre = (design["x"] + design["width"] / 2, design["y"] + design["height"] / 2)
    page.mouse.move(*centre)
    page.mouse.down()
    for step in range(1, 7):
        page.mouse.move(centre[0] + 4 * step, centre[1] + 2 * step)
        page.wait_for_timeout(16)
    page.locator(".tp-live--on").wait_for(state="attached")
    page.wait_for_timeout(100)
    during = _shot(page, clip)
    page.mouse.up()

    difference = ImageStat.Stat(ImageChops.difference(before, during)).mean
    assert max(difference) < 8, difference
