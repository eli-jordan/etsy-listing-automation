"""Adjust position on a phone's image page: the design moved on the picture itself, in
Chromium with a finger and in WebKit, the engine of the seller's iPhone."""

from __future__ import annotations

import io
import re
from pathlib import Path

import pytest
from PIL import Image, ImageChops, ImageStat

from tests.support.browser import eventually
from tests.support.mobile import swipe
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

_BOX = "Design position — drag to move, arrow keys to nudge"


def _open_image(page, label: str = "Flat Lay 01 · Black"):
    page.goto(f"{page.url.rstrip('/')}/listings/take-a-hike/images")
    page.get_by_role("heading", name="Listing images").wait_for(state="visible")
    page.get_by_role("button", name=f"Open {label}", exact=True).click()
    image = page.get_by_role("dialog", name="Image 1 of 4")
    image.wait_for(state="visible")
    return image


def _positions(root: Path) -> dict | None:
    return read_workspace_yaml(root / "listings" / "take-a-hike" / "listing.yaml").get(
        "template_positions"
    )


def test_adjust_position_moves_the_design_on_the_image_page_itself(
    phone_page, workspace_root: Path
) -> None:
    """Seller review 5: Adjust position shows its controls on the image page, not a screen of
    its own. A finger moves the design on the picture, which saves the template's position; Done
    gives the picture its swipe back."""
    page = phone_page
    image = _open_image(page)
    card = image.get_by_role("region", name="Mockup template")
    card.get_by_role("button", name="Adjust position").tap()

    box = image.get_by_role("button", name=_BOX)
    box.wait_for(state="visible")
    assert page.get_by_role("dialog").count() == 1
    card.get_by_role("button", name="Reset to template").wait_for(state="visible")
    start = box.bounding_box()
    centre = (start["x"] + start["width"] / 2, start["y"] + start["height"] / 2)
    swipe(page, centre, (centre[0] + 30, centre[1] + 20))

    eventually(page, lambda: _positions(workspace_root) is not None, "the position saved")
    assert set(_positions(workspace_root) or {}) == {"flat-lay-01"}
    moved = box.bounding_box()
    # As far as the workspace's offset limit lets it.
    assert moved["x"] > start["x"] + 5
    assert moved["y"] > start["y"] + 5
    # The swipe was the design's: the page stayed on its image.
    page.get_by_role("dialog", name="Image 1 of 4").wait_for(state="visible")

    card.get_by_role("button", name="Done").click()
    picture = image.get_by_role("img", name="Flat Lay 01 · Black")
    picture.wait_for(state="visible")
    frame = picture.bounding_box()
    middle = frame["y"] + frame["height"] / 2
    swipe(page, (frame["x"] + frame["width"] - 30, middle), (frame["x"] + 30, middle))
    page.get_by_role("dialog", name="Image 2 of 4").wait_for(state="visible")


def test_the_picture_stays_where_it_is_when_adjusting_is_done(phone_page) -> None:
    """Only a swipe to another image slides one in. The first image wouldn't show it."""
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings/take-a-hike/images/flat-lay-01-ivory")
    image = page.get_by_role("dialog", name=re.compile("^Image [2-4] of 4$"))
    picture = image.locator("img").first
    picture.wait_for(state="visible")
    page.wait_for_function("document.getAnimations().every(one => one.playState !== 'running')")
    image.get_by_role("button", name="Adjust position").click()
    image.get_by_role("button", name=_BOX).wait_for(state="visible")

    image.get_by_role("button", name="Done").click()

    frame = picture.bounding_box()
    assert frame["x"] == 0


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
    photo = page.locator(".tp-stage image").first.bounding_box()
    design = box.bounding_box()
    # The photo under the design's box, which a small move never reaches. (A mouse drag in
    # WebKit tints the stage's empty sides as a selection, which a finger never does.)
    top = design["y"] + design["height"] + 30
    clip = {"x": photo["x"] + 2, "y": top, "width": photo["width"] - 4, "height": 40}
    assert top + 40 <= photo["y"] + photo["height"]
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
