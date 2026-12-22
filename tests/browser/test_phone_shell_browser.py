"""The phone shell, driven with a finger: the floating tab bar with its More
menu, and the bottom sheet a confirm becomes."""

from __future__ import annotations

import re

import pytest

from tests.support.mobile import assert_mobile_page_fits, swipe

pytestmark = pytest.mark.browser


def _tab_bar_box(page) -> dict:
    return page.locator(".sidebar").bounding_box()


def test_the_tab_bar_sits_at_the_bottom_and_moves_between_pages(phone_page) -> None:
    page = phone_page
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")

    bar = _tab_bar_box(page)
    viewport = page.viewport_size
    # A capsule floating just off the bottom edge and the sides.
    assert bar["y"] + bar["height"] == pytest.approx(viewport["height"] - 10, abs=1)
    assert bar["width"] == pytest.approx(viewport["width"] - 24, abs=1)

    nav = page.locator(".sidebar")
    for name in ["Dashboard", "Listings", "Orders", "Batches"]:
        nav.get_by_role("link", name=name, exact=True).wait_for(state="visible")
    # The rare pages are behind More.
    assert not nav.get_by_role("link", name="Mockup Templates").is_visible()
    nav.get_by_role("button", name="More").tap()
    menu = page.get_by_role("menu")
    for name in ["Mockups", "Listing templates", "Graphic components", "Admin"]:
        menu.get_by_role("menuitem", name=re.compile(f"^{name}")).wait_for(state="visible")
    menu.get_by_role("menuitem", name=re.compile("^Graphic components")).tap()
    page.wait_for_url("**/graphic-components")
    page.get_by_role("heading", name="Graphic components", exact=True).wait_for(state="visible")
    assert_mobile_page_fits(page)

    more = nav.get_by_role("button", name="More")
    assert "nav-item--active" in (more.get_attribute("class") or "")
    more.tap()
    page.keyboard.press("Escape")
    menu.wait_for(state="detached")

    nav.get_by_role("link", name="Listings", exact=True).tap()
    page.get_by_role("heading", name="Listings").wait_for(state="visible")
    assert "nav-item--active" in (
        nav.get_by_role("link", name="Listings", exact=True).get_attribute("class") or ""
    )
    assert_mobile_page_fits(page)

    # The bar stays put while the page scrolls under it.
    page.mouse.wheel(0, 2000)
    page.wait_for_timeout(200)
    assert _tab_bar_box(page)["y"] == pytest.approx(bar["y"], abs=1)


def test_a_confirm_is_a_bottom_sheet_that_a_swipe_down_dismisses(phone_page) -> None:
    page = phone_page
    origin = page.url.rstrip("/")
    page.goto(f"{origin}/listings/take-a-hike")
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")

    # The editor's actions are behind its "⋯" on a phone.
    page.get_by_role("button", name="More actions").click()
    page.get_by_role("button", name="Delete", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.wait_for(state="visible")
    # The sheet slides up; measure where it comes to rest.
    page.wait_for_function("() => document.getAnimations().length === 0")
    sheet = page.locator(".modal-dialog")
    box = sheet.bounding_box()
    viewport = page.viewport_size
    assert box["y"] + box["height"] == pytest.approx(viewport["height"], abs=1)
    assert box["width"] == pytest.approx(viewport["width"], abs=1)

    grabber = page.locator(".sheet-grabber").bounding_box()
    x = grabber["x"] + grabber["width"] / 2
    y = grabber["y"] + grabber["height"] / 2
    swipe(page, (x, y), (x, y + 260))
    dialog.wait_for(state="detached")

    # Dismissed, not confirmed: the listing is still there to delete.
    page.get_by_role("button", name="More actions").click()
    page.get_by_role("button", name="Delete", exact=True).wait_for(state="visible")


def test_pulling_the_page_down_from_its_top_loads_it_again(phone_page) -> None:
    page = phone_page
    nav = page.locator(".sidebar")
    nav.get_by_role("link", name="Listings", exact=True).tap()
    page.get_by_role("heading", name="Listings").wait_for(state="visible")
    page.wait_for_load_state("networkidle")
    loads: list[str] = []
    page.on("request", lambda request: loads.append(request.url))

    x = page.viewport_size["width"] / 2
    with page.expect_request(lambda request: request.url.endswith("/api/listings")):
        swipe(page, (x, 200), (x, 420))
    spinner = page.locator(".pull-refresh[data-busy]")
    spinner.wait_for(state="attached")
    spinner.wait_for(state="detached")

    # Scrolled down, the same drag scrolls the page instead. The fixture's list is
    # short, so the page is made tall enough to scroll.
    loads.clear()
    page.evaluate("() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 600); }")
    page.wait_for_function("() => window.scrollY > 0")
    swipe(page, (x, 200), (x, 420))
    page.wait_for_timeout(300)
    assert not [url for url in loads if url.endswith("/api/listings")]
