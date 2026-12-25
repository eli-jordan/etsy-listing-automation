"""A batch reviewed on a laptop with a keyboard and nothing else."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Locator, Page, expect

from etsy_listings.core.batches import Batch

from tests.support.batch_review import seed_review_batch
from tests.support.batch_review_page import has_decided, looked_at, on_listing
from tests.support.builders import offline_context

pytestmark = pytest.mark.browser

FOCUS = """() => {
    const at = document.activeElement
    const { width, height, top, bottom, left, right } = at.getBoundingClientRect()
    const { outlineStyle, outlineWidth, boxShadow, opacity } = getComputedStyle(at)
    return {
        what: `${at.tagName} ${at.getAttribute('aria-label') ?? at.textContent}`.slice(0, 80),
        isSeen: width > 0 && height > 0 && opacity !== '0'
            && bottom > 0 && right > 0 && top < innerHeight && left < innerWidth,
        isRinged: (outlineStyle !== 'none' && outlineWidth !== '0px')
            || (at.matches('textarea') && boxShadow !== 'none'),
    }
}"""


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    return seed_review_batch(workspace_root)


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {"context_factory": offline_context}


def _tab_to(page: Page, target: Locator) -> None:
    """Goes there by Tab, through stops that can each be seen."""
    target.wait_for()
    for _ in range(80):
        page.keyboard.press("Tab")
        focus = page.evaluate(FOCUS)
        assert focus["isSeen"], focus
        assert focus["isRinged"], focus
        if target.evaluate("element => element === document.activeElement"):
            return
    raise AssertionError(f"Tab never came to {target}")


def _picture(page: Page) -> Locator:
    return page.get_by_role("group", name="The image")


def _flag_and_unflag(page: Page) -> None:
    flag = page.get_by_role("button", name=re.compile("^Flag Man by blue tiles"))
    _tab_to(page, flag)
    page.keyboard.press("Space")
    expect(flag).to_have_attribute("aria-pressed", "true")
    expect(page.get_by_role("button", name="Next", exact=True)).to_be_visible()
    page.keyboard.press("Space")
    expect(flag).to_have_attribute("aria-pressed", "false")
    _tab_to(page, page.get_by_role("button", name="Approve and next"))


def _add_to_the_title(page: Page) -> None:
    title = page.get_by_role("textbox", name="Title")
    _tab_to(page, title)
    page.keyboard.press("End")
    page.keyboard.type(" for Bakers")
    page.keyboard.press("Enter")
    expect(title).not_to_be_focused()
    expect(page.get_by_text("Title saved")).to_be_attached()
    page.keyboard.press("Tab")
    expect(page.get_by_role("textbox", name="Lead")).to_be_focused()
    page.keyboard.press("Escape")


def _look_closer(page: Page) -> None:
    page.keyboard.press("Space")
    large = page.get_by_role("dialog")
    expect(large).to_be_visible()
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Escape")
    expect(large).to_have_count(0)


def _edit_and_come_back(page: Page) -> None:
    _tab_to(page, _picture(page).get_by_role("link", name="Edit"))
    page.keyboard.press("Enter")
    _tab_to(page, page.get_by_role("link", name="Back to review").first)
    page.keyboard.press("Enter")
    _picture(page).wait_for()
    looked_at(page)


def _answer(page: Page) -> None:
    page.keyboard.press("2")
    page.get_by_role("button", name="Approve and finish").wait_for()


def test_a_batch_goes_from_its_page_to_the_deploy_page_by_keyboard_alone(
    page: Page, batch: Batch, calibrator_server: str
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    names = [row.name for row in batch.rows]
    review = f"{calibrator_server}/batches/{batch.id}/review"
    first = {
        3: _flag_and_unflag,
        4: _add_to_the_title,
        5: _look_closer,
        6: _edit_and_come_back,
        9: _answer,
    }

    page.goto(f"{calibrator_server}/batches/{batch.id}")
    _tab_to(page, page.get_by_role("link", name="Review 7 listings"))
    page.keyboard.press("Enter")
    for place in range(3, 10):
        on_listing(page, names[place])
        looked_at(page)
        if place in first:
            first[place](page)
            on_listing(page, names[place])
            page.wait_for_timeout(500)
        page.keyboard.press("Enter")

    expect(page.get_by_role("heading", level=2)).to_have_text("All 10 approved")
    has_decided(page, review, dict.fromkeys(names, "approved"))
    listing = page.request.get(f"{calibrator_server}/api/listings/{names[4]}").text()
    assert "for Bakers" in listing
    page.wait_for_timeout(1000)
    _tab_to(page, page.get_by_role("button", name="Send 10 drafts to Etsy"))
    page.keyboard.press("Space")
    page.wait_for_url("**/listings/deploy/*")


def test_the_focus_shows_on_what_is_ringed_without_it(
    page: Page, batch: Batch, calibrator_server: str
) -> None:
    """The listing and the image on screen."""
    page.goto(f"{calibrator_server}/batches/{batch.id}/review")
    current = page.locator("main [aria-current]")
    expect(current).to_have_count(2)
    colour = "element => getComputedStyle(element).outlineColor"
    for ringed in current.all():
        without = ringed.evaluate(colour)
        _tab_to(page, ringed)
        assert ringed.evaluate(colour) != without


def test_the_focus_on_a_photo_has_its_own_ground(
    page: Page, batch: Batch, calibrator_server: str
) -> None:
    """A photo can have the ring's colour."""
    page.goto(f"{calibrator_server}/batches/{batch.id}/review")
    on_photos = [
        _picture(page).get_by_role("button", name="larger"),
        _picture(page).get_by_role("link", name="Edit"),
        _picture(page).get_by_role("button", name="Flag"),
        _picture(page).get_by_role("button", name="Next image"),
        page.get_by_role("button", name=re.compile("^Flag Man by blue tiles")),
    ]
    for button in on_photos:
        _tab_to(page, button)
        ground = button.evaluate("element => getComputedStyle(element).boxShadow")
        assert ground.startswith("rgb(255, 254, 251) 0px 0px 0px 6px"), ground
