"""Reviewing a batch on a laptop: every listing on one screen that holds still from one to the
next, at an address of its own."""

from __future__ import annotations

import re
from functools import partial
from pathlib import Path

import pytest
from playwright.sync_api import expect

from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batch_review import seed_review_batch

pytestmark = pytest.mark.browser

LONG_TITLE = (
    "Lake Days Club Shirt, Retro Mountain Swimming Tee, Comfort Colors T-Shirt, Outdoorsy"
    " Nature Lover Gift, National Park Camping Crew Tee"
)
LONG_LEAD = (
    "This lake days club shirt is a retro swimming tee for people who set off while the path is"
    " still wet, with a striped sun over still water and a row of dark pines, printed on a soft,"
    " garment-dyed Comfort Colors shirt that feels worn in from the first day."
)
LONG = "lake-days"

SCROLLS = """() => [...document.querySelectorAll('main, main *')].filter(el => {
  const { overflowX, overflowY } = getComputedStyle(el);
  return (/auto|scroll/.test(overflowY) && el.scrollHeight > el.clientHeight)
    || (/auto|scroll/.test(overflowX) && el.scrollWidth > el.clientWidth);
}).map(el => el.getAttribute('aria-label') ?? el.className)"""


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    batch = seed_review_batch(workspace_root)
    etsy = {"title": LONG_TITLE, "description": {"lead": LONG_LEAD}}
    workspace = Workspace.discover(root_override=workspace_root)
    refused = edit_listing(workspace, LONG, {"etsy": etsy}, batches=BatchStore(workspace))
    assert refused is None, refused
    return batch


@pytest.fixture
def review(batch: Batch, calibrator_server: str) -> str:
    """The review's address."""
    return f"{calibrator_server}/batches/{batch.id}/review"


def _named(name: str) -> str:
    return name.replace("-", " ").title()


def _on(page, name: str) -> None:
    """The listing on screen, by its place on the strip."""
    strip = page.get_by_role("navigation", name="Listings in this batch")
    expect(strip.locator("[aria-current]")).to_have_accessible_name(_named(name))


def _box(locator) -> dict[str, float]:
    box = locator.bounding_box()
    assert box is not None
    return box


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_every_listing_fits_the_window_and_nothing_moves_between_them(
    page, batch: Batch, review: str, size: tuple[int, int]
) -> None:
    width, height = size
    page.set_viewport_size({"width": width, "height": height})
    page.goto(f"{review}/{batch.rows[0].id}")

    def places() -> list[dict[str, float]]:
        return [
            _box(page.get_by_role("group", name="The image")),
            _box(page.get_by_role("region", name="Images")),
            _box(page.locator("main footer")),
            _box(page.get_by_role("navigation", name="Listings in this batch")),
        ]

    _on(page, batch.rows[0].name)
    before = places()
    for row in batch.rows:
        _on(page, row.name)
        assert page.evaluate(SCROLLS) == [], row.name
        assert places() == before, row.name
        lead = _box(page.get_by_role("region", name="First image, title and lead").locator("p"))
        assert lead["y"] + lead["height"] <= height, row.name
        last = _box(page.locator("figcaption").last)
        foot = before[2]
        assert last["y"] + last["height"] <= foot["y"] + 1, row.name
        assert foot["y"] + foot["height"] == pytest.approx(height, abs=1)
        page.keyboard.press("j")
    _on(page, batch.rows[0].name)


def test_a_reload_stays_on_the_listing_and_back_leaves_the_review(
    page, batch: Batch, review: str, calibrator_server: str
) -> None:
    page.goto(f"{calibrator_server}/batches/{batch.id}")
    page.get_by_text(batch.label).first.wait_for()
    page.goto(review)
    # The first three are approved.
    first = 3
    _on(page, batch.rows[first].name)
    for place in range(first + 1, first + 6):
        page.keyboard.press("j")
        _on(page, batch.rows[place].name)

    page.reload()
    _on(page, batch.rows[first + 5].name)
    page.go_back()
    expect(page).to_have_url(f"{calibrator_server}/batches/{batch.id}")
    expect(page.get_by_text(batch.label).first).to_be_visible()


def test_an_image_that_failed_loads_on_a_press(page, batch: Batch, review: str) -> None:
    """The answer it failed with isn't kept, and the rest of the listing doesn't wait for it."""
    wanted = re.compile(r"scene-preview\?.*colour=crimson.*scale=tile")
    page.route(wanted, lambda route: route.fulfill(status=500))
    page.goto(f"{review}/{batch.rows[4].id}")
    wall = page.get_by_role("region", name="Images")
    expect(wall.get_by_text("Didn't load")).to_have_count(1)
    expect(page.get_by_role("group", name="The image").get_by_role("img")).to_be_visible()
    expect(page.get_by_role("heading", level=2).first).to_be_visible()

    page.unroute(wanted)
    wall.get_by_role("button", name="Retry Folded with hat, Crimson").click()
    expect(wall.get_by_text("Didn't load")).to_have_count(0)
    crimson = wall.get_by_role("button", name="Look at Folded with hat, Crimson").locator("img")
    page.wait_for_function(
        "img => img.complete && img.naturalWidth > 0", arg=crimson.element_handle()
    )


def test_a_low_window_scrolls_under_the_header_and_the_foot(
    page, batch: Batch, review: str
) -> None:
    page.set_viewport_size({"width": 1280, "height": 540})
    page.goto(f"{review}/{batch.rows[0].id}")
    header, foot = page.locator("main header"), page.locator("main footer")
    header.wait_for()
    for scrolled in (0, 1000):
        page.evaluate("y => document.querySelector('main').scrollTo(0, y)", scrolled)
        assert _box(header)["y"] == pytest.approx(0, abs=1)
        assert _box(foot)["y"] + _box(foot)["height"] == pytest.approx(540, abs=1)
    assert page.evaluate("document.querySelector('main').scrollTop") > 0


SHOWN = """() => [...document.querySelectorAll('main img')].map(img => img.src)"""
PICTURES_SHOWN = """() => [...document.querySelectorAll('main img')]
    .every(img => img.complete && img.naturalWidth > 0)
  && [...document.querySelectorAll('main button[aria-label^="Look at"]')]
    .every(tile => tile.querySelector('img, canvas'))"""


def test_going_to_the_next_listing_asks_the_server_for_nothing_it_shows(
    page, batch: Batch, review: str
) -> None:
    """Its pictures, its clip and whether its first image is up to date were all asked for while
    the listing before it was on screen."""
    page.goto(f"{review}/{batch.rows[0].id}")
    page.wait_for_function(PICTURES_SHOWN)
    page.wait_for_load_state("networkidle")
    for row in batch.rows[1:4]:
        asked: list[str] = []
        note = partial(_note, asked)
        page.on("request", note)
        page.keyboard.press("j")
        _on(page, row.name)
        page.wait_for_function(PICTURES_SHOWN)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1000)
        page.remove_listener("request", note)

        shown = set(page.evaluate(SHOWN))
        assert len(shown) > 14
        assert sorted(shown & set(asked)) == [], row.name
        assert not [url for url in asked if f"/{row.name}/scene-preview/check" in url]
        assert not [url for url in asked if f"/{row.name}/clip.mp4" in url]
        assert not [url for url in asked if url.endswith("/review")]


def _note(asked: list[str], request) -> None:
    asked.append(request.url)
