"""The lists and batch pages on a phone, driven with a finger: the Listings
cards, their swipe actions and the Find listings sheet, the Dashboard's counts as
shortcuts, and a batch from New batch through staging to the summary, renamed
with a tap.

The app is served with a ready AI provider and the in-memory Etsy market,
as ``test_batch_creation_browser`` serves it, so staging can create a batch
and the queue drafts its briefs.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import expect

from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batches import a_listing_template, png
from tests.support.clients import FakeClients
from tests.support.mobile import assert_mobile_page_fits, swipe

pytestmark = pytest.mark.browser


@pytest.fixture
def app_options(workspace_root: Path) -> dict[str, Any]:
    seed_prompts(workspace_root)
    provider = ChainProvider()
    return {
        "seo_provider_factory": lambda _workspace, _ai: [provider],
        "clients": FakeClients(etsy_market=seeded_market()).factories(),
    }


def _origin(page) -> str:
    return page.url.rstrip("/")


def _assert_over_the_title(page) -> None:
    """The page head's back link sits on a line of its own above the title."""
    crumb = page.locator(".page-head__crumb").bounding_box()
    title = page.locator(".page-head__title").first.bounding_box()
    assert crumb["y"] + crumb["height"] <= title["y"], (crumb, title)
    # The "/" separator, which only breaks the line, is not drawn.
    expect(page.locator(".page-head__sep").first).not_to_be_visible()


def _hit(page, x: float, y: float) -> str:
    """The aria-label or text of the button a tap at (x, y) lands on."""
    return page.evaluate(
        """([x, y]) => {
            const button = document.elementFromPoint(x, y)?.closest('button');
            return button ? (button.getAttribute('aria-label') || button.textContent.trim()) : '';
        }""",
        [x, y],
    )


def _find(page):
    return page.get_by_role("button", name=re.compile("^Search and filter listings"))


def _open_find(page):
    """The sheet with the list's search and its filters."""
    _find(page).tap()
    sheet = page.get_by_role("dialog", name="Find listings", exact=True)
    sheet.wait_for(state="visible")
    return sheet


def _search(page):
    return page.get_by_role("searchbox", name="Search listings")


def test_listings_are_a_tappable_list(phone_page) -> None:
    page = phone_page
    page.goto(f"{_origin(page)}/listings")
    page.get_by_role("heading", name="Listings").wait_for(state="visible")

    # No table on a phone: one card per listing, filtered by typing.
    expect(page.locator("table.listings")).to_have_count(0)
    rows = page.get_by_role("list", name="Listings").get_by_role("listitem")
    expect(rows).to_have_count(1)
    assert_mobile_page_fits(page)
    assert _find(page).bounding_box()["height"] >= 44

    # Search narrows the list; the card opens the listing.
    sheet = _open_find(page)
    _search(page).fill("nothing-like-this")
    expect(rows).to_have_count(0)
    _search(page).fill("hike")
    sheet.get_by_role("button", name="Done", exact=True).tap()
    sheet.wait_for(state="detached")
    rows.first.get_by_role("link", name=re.compile("take-a-hike")).tap()
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    assert page.url.endswith("/listings/take-a-hike")


def test_a_card_s_picture_shows_its_images_and_not_the_listing(phone_page) -> None:
    page = phone_page
    page.goto(f"{_origin(page)}/listings")
    page.get_by_role("button", name="View images of take-a-hike").tap()
    page.get_by_role("dialog").wait_for()
    assert page.url.endswith("/listings")


def test_a_swipe_left_reveals_delete_behind_the_usual_confirm(phone_page) -> None:
    page = phone_page
    page.goto(f"{_origin(page)}/listings")
    card = page.get_by_role("list", name="Listings").get_by_role("listitem").first
    card.wait_for(state="visible")
    box = card.bounding_box()
    y = box["y"] + box["height"] / 2
    swipe(page, (box["x"] + box["width"] - 30, y), (box["x"] + 60, y))
    action = card.get_by_role("button", name=re.compile("^(Delete|Mark for deletion)$"))
    expect(action).to_be_visible()
    assert action.bounding_box()["width"] >= 44
    action.click()
    confirm = page.get_by_role("dialog", name=re.compile("^Are you sure"))
    confirm.get_by_role("button", name="Cancel").click()
    confirm.wait_for(state="detached")
    expect(page.get_by_role("list", name="Listings").get_by_role("listitem")).to_have_count(1)


def _tall_page(page) -> None:
    """Room to scroll: the fixture has one listing, so the page is short."""
    page.evaluate("() => { document.body.style.minHeight = '3000px'; }")


def test_a_sheet_is_modal_and_keeps_the_page_still(phone_page) -> None:
    page = phone_page
    page.goto(f"{_origin(page)}/listings")
    filters = _find(page)
    filters.wait_for(state="visible")
    _tall_page(page)
    # Not so far that its button, in the head, leaves the screen.
    page.evaluate("window.scrollTo(0, 10)")
    page.wait_for_function("() => window.scrollY === 10")
    filters.click()
    sheet = page.get_by_role("dialog", name="Find listings", exact=True)
    sheet.wait_for(state="visible")
    page.wait_for_function("() => document.getAnimations().length === 0")

    # A drag on the dimmed page behind it does not scroll that page.
    swipe(page, (195, 60), (195, 20), steps=6)
    page.wait_for_timeout(300)
    assert page.evaluate("window.scrollY") == 10

    # Focus is in the sheet, and Tab keeps it there.
    inside = "() => document.querySelector('[role=dialog]').contains(document.activeElement)"
    assert page.evaluate(inside)
    for _ in range(8):
        page.keyboard.press("Tab")
        assert page.evaluate(inside)

    # Escape closes it, hands focus back to its button and leaves the page where it was.
    page.keyboard.press("Escape")
    sheet.wait_for(state="detached")
    expect(filters).to_be_focused()
    assert page.evaluate("window.scrollY") == 10


def test_a_sheet_drags_away_by_its_title(phone_page) -> None:
    page = phone_page
    page.goto(f"{_origin(page)}/listings")
    _find(page).tap()
    sheet = page.get_by_role("dialog", name="Find listings", exact=True)
    sheet.wait_for(state="visible")
    page.wait_for_function("() => document.getAnimations().length === 0")
    title = sheet.locator(".phone-sheet__title").bounding_box()
    x, y = title["x"] + 20, title["y"] + title["height"] / 2
    swipe(page, (x, y), (x, y + 250))
    sheet.wait_for(state="detached")


def test_back_closes_a_sheet_and_not_the_page(phone_page) -> None:
    page = phone_page
    page.get_by_role("navigation").get_by_role("link", name="Listings", exact=True).tap()
    page.wait_for_url("**/listings")
    filters = _find(page)
    sheet = page.get_by_role("dialog", name="Find listings", exact=True)

    filters.tap()
    sheet.wait_for(state="visible")
    page.go_back()
    sheet.wait_for(state="detached")
    assert page.url.endswith("/listings")

    # Closed some other way, its history entry goes too: one Back leaves.
    filters.tap()
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="detached")
    page.wait_for_timeout(200)
    assert page.url.endswith("/listings")
    page.go_back()
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")


def test_candidate_changes_open_from_their_counts_without_a_plan(phone_page) -> None:
    page = phone_page
    posts: list[str] = []

    def record(route) -> None:
        if route.request.method == "POST":
            posts.append(route.request.url)
            route.abort()
        else:
            route.continue_()

    page.route("**/api/runs**", record)
    page.goto(f"{_origin(page)}/listings")
    counts = page.get_by_role("button", name=re.compile("^Candidate changes: 1 to add"))
    counts.tap()
    sheet = page.get_by_role("dialog", name="Candidate changes")
    expect(sheet).to_contain_text("take-a-hike")
    assert counts.bounding_box()["height"] >= 44
    done = sheet.get_by_role("button", name="Done")
    assert done.bounding_box()["height"] >= 44
    done.tap()
    sheet.wait_for(state="detached")
    assert posts == []

    # Deploy changes itself still starts the plan.
    page.get_by_role("button", name="Deploy changes", exact=True).tap()
    page.get_by_text("could not start a workspace plan").wait_for()
    assert len(posts) == 1, posts
    assert posts[0].endswith("/api/runs"), posts


def test_back_from_a_listing_keeps_the_filter_and_the_search(phone_page) -> None:
    page = phone_page
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")
    page.locator("a.stat-card", has_text="Draft").tap()
    page.wait_for_url(re.compile(r"/listings\?status=draft$"))
    rows = page.get_by_role("list", name="Listings").get_by_role("listitem")
    token = page.get_by_role("button", name="Remove Draft")
    expect(token).to_be_visible()

    sheet = _open_find(page)
    _search(page).fill("hike")
    page.wait_for_url(re.compile(r"/listings\?status=draft&q=hike$"))
    sheet.get_by_role("button", name="Done", exact=True).tap()
    sheet.wait_for(state="detached")
    rows.first.get_by_role("link", name=re.compile("take-a-hike")).tap()
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    page.go_back()
    expect(token).to_be_visible()
    expect(page.get_by_text("“hike”")).to_be_visible()

    # The Listings tab drops the filter.
    page.get_by_role("navigation").get_by_role("link", name="Listings", exact=True).tap()
    expect(token).to_have_count(0)


def test_a_dashboard_count_opens_the_listings_it_counts(phone_page) -> None:
    page = phone_page
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")
    card = page.locator("a.stat-card", has_text="Draft")
    card.tap()
    page.wait_for_url(re.compile(r"/listings\?status=draft$"))
    token = page.get_by_role("button", name="Remove Draft")
    expect(token).to_be_visible()
    # The Listings tab drops the filter again.
    page.get_by_role("navigation").get_by_role("link", name="Listings", exact=True).tap()
    expect(token).to_have_count(0)
    assert_mobile_page_fits(page)


def test_a_batch_from_choosing_files_to_a_renamed_reviewed_summary(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    a_listing_template(Workspace.discover(root_override=workspace_root))
    page.goto(f"{_origin(page)}/batches/new?template=heavyweight-tee")

    # A phone picks files rather than dropping them.
    page.get_by_text("Choose a ZIP or PNGs").wait_for(state="visible")
    expect(page.get_by_role("button", name="Choose files", exact=True)).to_be_visible()
    assert_mobile_page_fits(page)
    page.get_by_label("Design files").set_input_files(
        [
            {"name": "lake-loop.png", "mimeType": "image/png", "buffer": png(4)},
            {"name": "★★★.png", "mimeType": "image/png", "buffer": png(5)},
        ]
    )

    # Staging: one card per design, its name field the card's full width.
    page.get_by_role("heading", name="Review 2 designs").wait_for()
    # One way back, over the title, as on every phone page.
    crumbs = page.locator(".page-head__crumb")
    expect(crumbs).to_have_count(1)
    expect(crumbs).to_have_accessible_name("Back to New batch")
    _assert_over_the_title(page)
    cards = page.get_by_role("list", name="Staged designs").get_by_role("listitem")
    expect(cards).to_have_count(2)
    assert_mobile_page_fits(page)
    name = page.get_by_label("Listing name for ★★★.png")
    card_box = cards.filter(has=name).bounding_box()
    assert name.bounding_box()["width"] > card_box["width"] * 0.8
    name.fill("summit-coffee")
    name.press("Enter")
    page.get_by_text("Briefs are drafted automatically.", exact=False).wait_for()
    page.get_by_role("button", name="Create 2 listings").tap()

    # The summary: cards with labelled states, a tap renames.
    summary = page.get_by_role("list", name="Listings in this batch")
    expect(summary.get_by_role("listitem")).to_have_count(2)
    expect(page.locator(".bc-counts")).to_contain_text("2 drafted")
    assert_mobile_page_fits(page)
    # Back pinned over the hero, the name in the sheet below it.
    back = page.locator(".page-head__crumb").bounding_box()
    name_title = page.get_by_title("Tap to rename")
    assert back["y"] + back["height"] <= name_title.bounding_box()["y"]
    name_title.tap()
    label = page.get_by_label("Batch label")
    label.fill("Trail runs")
    label.press("Enter")
    expect(page.get_by_role("heading", name="Trail runs")).to_be_visible()

    # A swipe left on a card reveals Approve, which marks it reviewed.
    card = summary.get_by_role("listitem").filter(has_text="lake-loop")
    card.scroll_into_view_if_needed()
    box = card.bounding_box()
    y = box["y"] + box["height"] / 2
    swipe(page, (box["x"] + box["width"] - 30, y), (box["x"] + 60, y))
    card.get_by_role("button", name="Approve").click()
    expect(page.locator(".bc-counts")).to_contain_text("1 of 2 reviewed")

    # The Batches page is a list whose rows open the batch.
    page.goto(f"{_origin(page).split('/batches', 1)[0]}/batches")
    batches = page.get_by_role("list", name="Batches")
    batches.get_by_role("link", name=re.compile("Trail runs")).tap()
    page.get_by_role("heading", name="Trail runs").wait_for(state="visible")

    # A card's head opens its listing in the editor.
    summary.get_by_role("link", name=re.compile("summit-coffee")).tap()
    page.wait_for_url(re.compile(r"/listings/summit-coffee\?batch="))
