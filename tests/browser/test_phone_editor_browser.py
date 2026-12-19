"""The listing editor on a phone, driven with a finger: the gallery across the
top with the round pins over it, the list of sections each opening at its own
address, the gallery alone with Add media and Adjust as sheets, tap-to-move
reordering, and the lightbox's swipes."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from tests.support.mobile import PHONE_CONTEXT, assert_mobile_page_fits, swipe
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser


# The sections a stock listing lists, by the heading each opens on.
_SECTIONS = {
    "Design": "design",
    "Variants": "variants",
    "Pricing": "pricing",
    "Listing images": "images",
    "Listing details": "details",
}


def _open_editor(page, section: str | None = None) -> None:
    """The listing's page of sections, or ``section``'s own screen at its address."""
    origin = page.url.rstrip("/")
    if section is None:
        page.goto(f"{origin}/listings/take-a-hike")
        page.get_by_role("list", name="Sections").wait_for(state="visible")
        return
    page.goto(f"{origin}/listings/take-a-hike/{_SECTIONS[section]}")
    page.get_by_role("heading", name=section).wait_for(state="visible")


def _colours(listing: Path) -> list[str]:
    media = read_workspace_yaml(listing)["media"]
    return [entry["colour"] for entry in media]


def _middle(box: dict) -> float:
    return box["y"] + box["height"] / 2


def test_the_listing_page_swipes_its_gallery_and_opens_every_section(phone_page) -> None:
    """Plan PR 1's walk: the hero swipes and opens the Lightbox, the pins sit on one line over
    it, every section opens at its address and comes back, and Deploy opens the deploy screen."""
    page = phone_page
    _open_editor(page)
    pill = page.locator(".editor").get_by_text(re.compile(r"^\d+/\d+$"))
    assert pill.inner_text() == "1/4"
    hero = page.get_by_role("button", name=re.compile("Open the slideshow")).bounding_box()
    y = hero["y"] + hero["height"] / 2
    swipe(page, (330, y), (60, y))
    page.wait_for_timeout(400)
    assert pill.inner_text() == "2/4"

    page.get_by_role("button", name=re.compile("2 of 4. Open the slideshow")).click()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    assert count.inner_text() == "2 / 4"
    page.keyboard.press("Escape")
    page.locator(".lightbox").wait_for(state="detached")

    # Back, Deploy and "⋯" on one line over the picture; the title in the sheet under it.
    back = page.locator(".page-head--editor .page-head__crumb").bounding_box()
    deploy = page.get_by_role("button", name="Deploy changes").bounding_box()
    more = page.get_by_role("button", name="More actions").bounding_box()
    assert abs(_middle(back) - _middle(more)) < 4
    assert abs(_middle(deploy) - _middle(more)) < 4
    assert deploy["x"] + deploy["width"] <= more["x"]
    title = page.get_by_role("heading", name="take-a-hike").bounding_box()
    assert title["y"] >= hero["y"] + hero["height"] - 40
    assert_mobile_page_fits(page)

    page.get_by_role("button", name="More actions").tap()
    sheet = page.get_by_role("dialog", name="take-a-hike")
    sheet.get_by_role("button", name="Create listing template").wait_for(state="visible")
    # A glass popover under the "⋯", without a Done: Escape or a tap outside closes it.
    page.keyboard.press("Escape")
    sheet.wait_for(state="hidden")

    for name, section in _SECTIONS.items():
        page.get_by_role("link", name=re.compile(f"^{name}")).tap()
        page.wait_for_url(f"**/listings/take-a-hike/{section}")
        page.get_by_role("heading", name=name).wait_for(state="visible")
        assert_mobile_page_fits(page)
        page.get_by_role("button", name="Listing", exact=True).tap()
        page.wait_for_url("**/listings/take-a-hike")
        page.get_by_role("list", name="Sections").wait_for(state="visible")

    page.get_by_role("button", name="Deploy changes").tap()
    page.wait_for_url("**/listings/take-a-hike/deploy")


def test_closing_a_section_returns_the_list_to_where_it_was(phone_page) -> None:
    """A section opens at its top, and its back returns the sections list to the scroll the
    seller left it at, not to the hero."""
    page = phone_page
    _open_editor(page)
    # The app's own memory, not the browser's history scroll, which a Home Screen app on iOS
    # doesn't keep reliably while the list re-renders.
    manual = "history.scrollRestoration = 'manual'"
    page.evaluate(manual)
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_timeout(300)
    left_at = page.evaluate("window.scrollY")
    assert left_at > 100

    page.get_by_role("link", name=re.compile("^Listing details")).tap()
    page.get_by_role("heading", name="Listing details").wait_for(state="visible")
    assert page.evaluate("window.scrollY") == 0
    # Scrolling the section is its own: the list keeps its place.
    page.evaluate("window.scrollTo(0, 200)")
    page.wait_for_timeout(300)
    page.get_by_role("button", name="Listing", exact=True).tap()
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    page.wait_for_function(f"Math.abs(window.scrollY - {left_at}) < 4", timeout=3000)

    # Not only the browser's own history scroll: after a reload inside the section, its back
    # replaces the address with the list's, and the app still remembers where the list was.
    page.get_by_role("link", name=re.compile("^Pricing")).tap()
    page.get_by_role("heading", name="Pricing").wait_for(state="visible")
    page.reload()
    page.get_by_role("heading", name="Pricing").wait_for(state="visible")
    page.evaluate(manual)
    page.get_by_role("button", name="Listing", exact=True).tap()
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    page.wait_for_function(f"Math.abs(window.scrollY - {left_at}) < 4", timeout=3000)


def _open_full_size(page, tile: int = 0) -> None:
    """A tile's full-size view, from its bar's View."""
    page.locator(".rtile__face").nth(tile).tap()
    page.locator(".reel-moves").get_by_role("button", name="View").tap()


def test_the_gallery_stands_alone_and_a_tap_reorders_it(phone_page, workspace_root: Path) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    page.locator(".reel").wait_for(state="visible")
    # No preview pane a scroll below the gallery: Adjust opens it in a sheet.
    assert page.locator(".preview-pane").count() == 0
    assert not page.get_by_role("tab", name="Files", exact=True).is_visible()

    page.get_by_role("button", name="Add media").tap()
    sheet = page.get_by_role("dialog", name="Add media")
    sheet.get_by_role("tab", name="Files", exact=True).wait_for(state="visible")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")

    page.locator(".rtile__face").nth(1).tap()
    bar = page.get_by_role("group", name="Move flat-lay-01 · blue-jean")
    bar.get_by_role("button", name="Move later").tap()
    page.wait_for_timeout(300)
    page.get_by_role("group", name="Move flat-lay-01 · blue-jean").get_by_text("Image 3").wait_for(
        state="visible"
    )

    listing = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    expected = ["black", "ivory", "blue-jean", "moss"]
    for _ in range(50):
        if _colours(listing) == expected:
            break
        page.wait_for_timeout(200)
    assert _colours(listing) == expected
    assert_mobile_page_fits(page)


def test_the_lightbox_swipes_between_images_and_down_to_close(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    _open_full_size(page)
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    assert count.inner_text() == "1 / 4"

    swipe(page, (330, 450), (60, 450))
    page.wait_for_timeout(400)
    assert count.inner_text() == "2 / 4"
    swipe(page, (60, 450), (330, 450))
    page.wait_for_timeout(400)
    assert count.inner_text() == "1 / 4"

    swipe(page, (195, 300), (195, 700))
    page.locator(".lightbox").wait_for(state="detached")


def test_a_pinch_zoomed_lightbox_pans_rather_than_paging_or_closing(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    _open_full_size(page)
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")

    session = page.context.new_cdp_session(page)
    try:
        session.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 2.5})
        page.wait_for_function("() => visualViewport.scale > 2")
        swipe(page, (330, 450), (60, 450))
        page.wait_for_timeout(400)
        # The finger panned the zoomed view instead of turning the page.
        assert page.evaluate("visualViewport.offsetLeft") > 50
        assert count.inner_text() == "1 / 4"
        page.evaluate("window.scrollTo(0, 0)")
        swipe(page, (195, 300), (195, 700))
        page.wait_for_timeout(400)
        assert page.locator(".lightbox").count() == 1

        # Zoomed out again, the swipes work as before.
        session.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 1})
        page.wait_for_function("() => visualViewport.scale === 1")
        swipe(page, (330, 450), (60, 450))
        page.wait_for_timeout(400)
        assert count.inner_text() == "2 / 4"
    finally:
        session.detach()


def test_details_fields_are_full_width_under_their_labels(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing details")
    title = page.locator("#details-title").bounding_box()
    field = page.locator(".field:has(#details-title)").bounding_box()
    assert title["width"] == pytest.approx(field["width"], abs=2)
    count = page.locator(".field:has(#details-title) .field__count").bounding_box()
    assert count["y"] + count["height"] <= title["y"]

    brief = page.locator("#details-brief").bounding_box()
    ai = page.locator(".seo-ai-mode-anchor").bounding_box()
    assert ai["y"] >= brief["y"] + brief["height"]
    assert_mobile_page_fits(page)


def test_a_failed_action_from_the_more_sheet_shows_under_the_head(phone_page) -> None:
    page = phone_page

    def refuse_delete(route) -> None:
        if route.request.method == "DELETE":
            route.fulfill(status=500, json={"detail": "no"})
        else:
            route.fallback()

    page.route("**/api/listings/take-a-hike", refuse_delete)
    _open_editor(page)
    page.get_by_role("button", name="More actions").tap()
    sheet = page.get_by_role("dialog", name="take-a-hike", exact=True)
    sheet.locator(".btn-quiet--danger").tap()
    sheet.wait_for(state="hidden")
    confirm = page.get_by_role("dialog")
    confirm.get_by_role("button").filter(has_text="elet").last.tap()

    alert = page.get_by_role("alert").filter(has_text="Could not")
    alert.wait_for(state="visible")
    head = page.locator(".page-head--editor").bounding_box()
    box = alert.bounding_box()
    assert box["y"] >= head["y"] + head["height"] - 1
    assert box["y"] + box["height"] <= page.viewport_size["height"]


def test_fix_opens_its_section_at_the_top(phone_page) -> None:
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings/new")
    page.locator(".issues").wait_for(state="visible")
    page.get_by_role("button", name="Show").tap()
    page.locator(".issue__fix", has_text="Fix").last.tap()

    page.wait_for_url("**/listings/new/details")
    page.get_by_role("heading", name="Listing details").wait_for(state="visible")
    assert page.evaluate("window.scrollY") == 0
    assert_mobile_page_fits(page)


def test_a_selected_tile_opens_full_size_and_can_be_let_go(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    tile = page.locator(".rtile__face").nth(2)
    tile.tap()
    bar = page.locator(".reel-moves")
    bar.wait_for(state="visible")

    bar.get_by_role("button", name="View").tap()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    assert count.inner_text() == "3 / 4"
    page.keyboard.press("Escape")
    page.locator(".lightbox").wait_for(state="detached")
    # Escape closed the full-size view, not the selection under it.
    assert bar.is_visible()

    bar.get_by_role("button", name="Done").tap()
    bar.wait_for(state="detached")
    tile.tap()
    bar.wait_for(state="visible")
    tile.tap()
    bar.wait_for(state="detached")
    tile.tap()
    bar.wait_for(state="visible")
    page.keyboard.press("Escape")
    bar.wait_for(state="detached")


def test_the_sections_and_their_issue_counts_fit_a_320px_screen(
    browser_type, calibrator_server: str
) -> None:
    context = browser_type.new_context(
        **{**PHONE_CONTEXT, "viewport": {"width": 320, "height": 568}}
    )
    try:
        page = context.new_page()
        page.goto(f"{calibrator_server}/listings/new")
        rows = page.get_by_role("list", name="Sections").get_by_role("link")
        rows.first.wait_for(state="visible")
        page.evaluate("async () => { await document.fonts.ready }")
        assert page.locator(".section-row .tab-badge").count() >= 2
        for row in rows.all():
            box = row.bounding_box()
            assert box["x"] >= 0
            assert box["x"] + box["width"] <= 320
        assert_mobile_page_fits(page)
    finally:
        context.close()


def test_adjust_opens_the_preview_in_a_sheet_ready_to_position(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    page.locator(".rtile__face").first.tap()
    page.locator(".reel-moves").get_by_role("button", name="Adjust").tap()

    sheet = page.get_by_role("dialog", name="flat-lay-01 · black")
    switch = sheet.get_by_role("switch", name="Adjust position")
    switch.wait_for(state="visible")
    assert switch.get_attribute("aria-checked") == "true"
    page.wait_for_timeout(500)  # the sheet's slide up
    # The whole picture on screen, under the sheet's title.
    stage = sheet.locator(".preview-stage").bounding_box()
    assert stage["y"] + stage["height"] <= page.viewport_size["height"]

    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="detached")
    assert page.locator(".reel-moves").is_visible()


def test_edit_from_the_slideshow_comes_back_to_the_picture_at_its_new_place(
    phone_page, workspace_root: Path
) -> None:
    """Plan PR 4: the Lightbox's Edit opens the image's page, whose Make thumbnail moves it
    first; Slideshow comes back to it there, and the phone's Back steps page, slideshow, list."""
    page = phone_page
    _open_editor(page)
    page.get_by_role("button", name=re.compile("Open the slideshow")).tap()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    page.get_by_role("button", name="Next preview").tap()
    page.get_by_role("button", name="Next preview").tap()
    assert count.inner_text() == "3 / 4"

    page.get_by_role("button", name="Edit", exact=True).tap()
    page.wait_for_url("**/listings/take-a-hike/images/flat-lay-01-ivory")
    image = page.get_by_role("dialog", name="Image 3 of 4")
    image.get_by_role("button", name="Make thumbnail").tap()
    image = page.get_by_role("dialog", name="Image 1 of 4")
    image.wait_for(state="visible")
    listing = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    expected = ["ivory", "black", "blue-jean", "moss"]
    for _ in range(50):
        if _colours(listing) == expected:
            break
        page.wait_for_timeout(200)
    assert _colours(listing) == expected

    image.get_by_role("button", name="Slideshow").tap()
    page.wait_for_url("**/listings/take-a-hike")
    slideshow = page.get_by_role("dialog", name=re.compile(r"ivory, preview 1 of 4"))
    slideshow.wait_for(state="visible")

    # The phone's Back: from the page to the slideshow, then from the slideshow to the list.
    page.get_by_role("button", name="Edit", exact=True).tap()
    page.get_by_role("dialog", name="Image 1 of 4").wait_for(state="visible")
    page.go_back()
    slideshow.wait_for(state="visible")
    page.go_back()
    page.locator(".lightbox").wait_for(state="detached")
    assert page.url.endswith("/listings/take-a-hike")
    page.get_by_role("list", name="Sections").wait_for(state="visible")
