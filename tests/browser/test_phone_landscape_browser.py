"""A phone held sideways, driven with a finger: 844px wide, so wider than the
phone width, but short and touch-driven, so it gets the phone layout: the
floating tab bar, the "⋯" menus and the sheets.

A short desktop window (a mouse, not a finger) keeps the desktop layout.
"""

from __future__ import annotations

import re
from itertools import pairwise

import pytest
from playwright.sync_api import expect

from tests.support.ai_runs import serve_running_ai_run
from tests.support.mobile import PHONE_LANDSCAPE_CONTEXT, assert_mobile_page_fits, swipe

pytestmark = pytest.mark.browser


def _origin(page) -> str:
    return page.url.rstrip("/")


def test_the_tab_bar_floats_at_the_bottom_with_the_rest_behind_more(
    phone_landscape_page,
) -> None:
    page = phone_landscape_page
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")

    viewport = page.viewport_size
    bar = page.locator(".sidebar").bounding_box()
    assert 0 <= viewport["height"] - (bar["y"] + bar["height"]) <= 12
    assert bar["x"] + bar["width"] / 2 == pytest.approx(viewport["width"] / 2, abs=2)
    assert bar["height"] < 80

    nav = page.locator(".sidebar")
    for name in ["Dashboard", "Listings", "Orders", "Batches"]:
        nav.get_by_role("link", name=name, exact=True).wait_for(state="visible")
    nav.get_by_role("button", name="More").tap()
    page.get_by_role("menuitem", name=re.compile("^Mockups")).wait_for(state="visible")
    page.keyboard.press("Escape")

    nav.get_by_role("link", name="Listings", exact=True).tap()
    page.get_by_role("heading", name="Listings").wait_for(state="visible")
    assert_mobile_page_fits(page)
    # The bar stays put while the page scrolls under it.
    page.mouse.wheel(0, 2000)
    page.wait_for_timeout(200)
    assert page.locator(".sidebar").bounding_box()["y"] == pytest.approx(bar["y"], abs=1)


def test_a_short_desktop_window_keeps_the_desktop_layout(browser_type, calibrator_server) -> None:
    context = browser_type.new_context(viewport={"width": 1200, "height": 460})
    page = context.new_page()
    try:
        page.goto(calibrator_server)
        page.get_by_role("heading", name="Dashboard").wait_for(state="visible")
        nav = page.locator(".sidebar")
        expect(nav.locator(".sidebar__brand")).to_be_visible()
        link = nav.get_by_role("link", name="Mockup Templates")
        assert link.inner_text().strip() == "Mockup Templates"
    finally:
        context.close()


def test_listings_put_new_listing_behind_more_and_the_search_beside_it(
    phone_landscape_page,
) -> None:
    page = phone_landscape_page
    page.goto(f"{_origin(page)}/listings")
    page.get_by_role("heading", name="Listings").wait_for(state="visible")

    find = page.get_by_role("button", name="Search and filter listings").bounding_box()
    more = page.get_by_role("button", name="More actions").bounding_box()
    assert abs(_middle(find) - _middle(more)) < 4
    assert find["x"] + find["width"] <= more["x"]

    page.get_by_role("button", name="More actions").tap()
    page.get_by_role("dialog", name="Listings").get_by_text("New listing").tap()
    page.wait_for_url("**/listings/new")


def test_a_sheet_rises_in_the_middle_and_a_swipe_down_dismisses_it(
    phone_landscape_page,
) -> None:
    page = phone_landscape_page
    page.goto(f"{_origin(page)}/listings")
    page.get_by_role("button", name="Search and filter listings").tap()
    sheet = page.get_by_role("dialog", name="Find listings", exact=True)
    sheet.wait_for(state="visible")
    page.wait_for_function("() => document.getAnimations().length === 0")

    viewport = page.viewport_size
    box = page.locator(".modal-dialog").bounding_box()
    assert box["width"] <= 600
    assert box["x"] + box["width"] / 2 == pytest.approx(viewport["width"] / 2, abs=2)
    assert box["y"] + box["height"] == pytest.approx(viewport["height"], abs=1)
    assert box["y"] >= 0

    grabber = page.locator(".sheet-grabber").bounding_box()
    x = grabber["x"] + grabber["width"] / 2
    y = grabber["y"] + grabber["height"] / 2
    swipe(page, (x, y), (x, y + 200))
    sheet.wait_for(state="detached")


def _middle(box: dict) -> float:
    return box["y"] + box["height"] / 2


def test_the_pins_share_a_line_and_the_colour_slide_sits_beside_its_controls(
    phone_landscape_page,
) -> None:
    page = phone_landscape_page
    origin = _origin(page)
    page.goto(f"{origin}/listings/take-a-hike")
    title = page.get_by_role("heading", name="take-a-hike")
    title.wait_for(state="visible")

    # Back, Deploy and "⋯" pinned on one line, the title under them.
    back = page.locator(".page-head--editor .page-head__crumb").bounding_box()
    more = page.get_by_role("button", name="More actions").bounding_box()
    deploy = page.get_by_role("button", name="Deploy changes").bounding_box()
    assert abs(_middle(back) - _middle(more)) < 12
    assert abs(_middle(deploy) - _middle(more)) < 4
    assert title.bounding_box()["y"] >= back["y"] + back["height"] - 2
    assert_mobile_page_fits(page)

    # The Variants section puts the colour's slide beside the shirt, size and shade controls
    # rather than over them, and the slide fits the screen's height.
    page.goto(f"{origin}/listings/take-a-hike/variants")
    page.get_by_role("heading", name="Variants").wait_for(state="visible")
    viewport = page.viewport_size
    slide = page.get_by_role("group", name="black, 1 of 4")
    slide.wait_for(state="visible")
    controls = page.get_by_label("Shirt").bounding_box()
    shirt = slide.bounding_box()
    assert shirt["x"] + shirt["width"] <= controls["x"] + 1
    assert shirt["height"] <= viewport["height"]
    assert_mobile_page_fits(page)


def test_mockups_keep_the_photo_beside_the_controls(phone_landscape_page) -> None:
    page = phone_landscape_page
    page.goto(f"{_origin(page)}/templates")
    page.locator(".tswitch__name").wait_for(state="visible")

    viewport = page.viewport_size
    photo = page.locator(".quad-editor__image").first
    photo.wait_for(state="visible")
    page.wait_for_function(
        "() => [...document.querySelectorAll('.quad-editor__image')].every((i) => i.complete)"
    )
    box = photo.bounding_box()
    switcher = page.locator(".tswitch").bounding_box()
    # The whole photo on the screen, with the controls in a column beside it.
    assert box["y"] >= 0
    assert box["y"] + box["height"] <= viewport["height"] + 1
    assert box["x"] + box["width"] <= switcher["x"] + 1
    corner = page.locator(".quad-editor__grip[data-corner='0']").bounding_box()
    assert corner["y"] >= 0
    assert corner["y"] + corner["height"] <= viewport["height"] + 1
    assert_mobile_page_fits(page)


def test_the_editor_head_fits_one_row_with_ai_mode_running(
    browser_type, calibrator_server: str
) -> None:
    context = browser_type.new_context(
        **{**PHONE_LANDSCAPE_CONTEXT, "viewport": {"width": 667, "height": 375}}
    )
    try:
        page = context.new_page()
        serve_running_ai_run(page, "take-a-hike", stream_fails=False)
        page.goto(f"{calibrator_server}/listings/take-a-hike")
        title = page.get_by_role("heading", name="take-a-hike")
        title.wait_for(state="visible")
        page.locator(".aiflow").wait_for(state="visible")
        # The title is another width until its own font arrives.
        page.evaluate("async () => { await document.fonts.ready }")

        # Left to right in the sheet under the picture, nothing drawn over its
        # neighbour, and all of it on the screen: the title keeps its letters,
        # the AI steps keep to their nodes, and the save state gives way first.
        parts = [
            title,
            page.locator(".page-head--editor .status-tag"),
            page.locator(".page-head--editor > .page-head__meta"),
            page.locator(".page-head--editor > .aiflow"),
        ]
        boxes = [part.bounding_box() for part in parts]
        for left, right in pairwise(boxes):
            assert left["x"] + left["width"] <= right["x"] + 1, (left, right)
        assert boxes[-1]["x"] + boxes[-1]["width"] <= 667
        assert boxes[0]["width"] >= 80
        assert not page.locator(".aiflow__label").is_visible()
        assert_mobile_page_fits(page)

        # The last step's hover card stays whole on the screen: the head clips sideways, so
        # the card opens leftwards from its node, inside the clip, rather than off the screen.
        page.locator(".aiflow__node").last.hover()
        tip = page.locator(".aiflow__tip").last
        tip.wait_for(state="visible")
        card, clip = tip.evaluate(
            """tip => {
                let box = tip.parentElement;
                while (getComputedStyle(box).overflowX !== "clip") box = box.parentElement;
                return [tip, box].map((e) => e.getBoundingClientRect().toJSON());
            }"""
        )
        assert card["left"] >= max(clip["left"], 0), (card, clip)
        assert card["right"] <= min(clip["right"], 667), (card, clip)
    finally:
        context.close()
