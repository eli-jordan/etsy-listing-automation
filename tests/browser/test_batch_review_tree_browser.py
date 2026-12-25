"""The review by its accessibility tree: what somebody who can't see it is told, on both layouts and
in both engines."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Page, expect

from etsy_listings.core.batches import Batch

from tests.support.batch_review import seed_full_batch, seed_review_batch
from tests.support.batch_review_page import looked_at, named
from tests.support.builders import edit_listing, offline_context
from tests.support.mobile import PHONE_CONTEXT

pytestmark = pytest.mark.browser

PLAIN, FLAGGED, WORDY, ASKS = 3, 4, 5, 9
"""The places of a listing with nothing to say, of the flagged one, of the one with the longest
title and of the one with another price."""
CAFE = "woman-at-a-cafe"
LAPTOP = {"viewport": {"width": 1440, "height": 900}}
FULL = 25

NAMELESS = re.compile(
    r"^\s*- (button|link|textbox|img|dialog|region|group|navigation|article|figure|heading)"
    r'(?! ["/])\b.*$',
    re.MULTILINE,
)


@pytest.fixture(params=[10])
def batch(request: pytest.FixtureRequest, workspace_root: Path) -> Batch:
    if request.param == FULL:
        return seed_full_batch(workspace_root)
    batch = seed_review_batch(workspace_root)
    title = ("Sourdough Bread Baker Shirt, " * 5)[:140].strip(", ")
    edit_listing(workspace_root, batch.rows[WORDY].name, etsy={"title": title})
    return batch


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {"context_factory": offline_context}


@pytest.fixture
def review(batch: Batch, calibrator_server: str) -> str:
    return f"{calibrator_server}/batches/{batch.id}/review"


@pytest.fixture(params=["browser_type", "webkit_browser"], ids=["chromium", "webkit"])
def open_with(request: pytest.FixtureRequest) -> Iterator[Callable[[dict[str, Any]], Page]]:
    browser = request.getfixturevalue(request.param)
    contexts = []

    def opened(options: dict[str, Any]) -> Page:
        contexts.append(browser.new_context(**options))
        return contexts[-1].new_page()

    yield opened
    for context in contexts:
        context.close()


def _tree(page: Page) -> str:
    """What the page has, without a word from what has no name."""
    looked_at(page)
    tree = page.locator("body").aria_snapshot()
    assert [found.group(0) for found in NAMELESS.finditer(tree)] == []
    return tree


def _at(page: Page, review: str, batch: Batch, place: int) -> str:
    page.goto(f"{review}/{batch.rows[place].id}")
    row = batch.rows[place]
    says = f"{named(row.name)}, {place + 1} of {len(batch.rows)}"
    expect(page.get_by_role("status").filter(has_text=says)).to_be_attached()
    return _tree(page)


def _covers(page: Page, name: str | re.Pattern[str]) -> str:
    """What opened over the page, which Tab doesn't leave."""
    cover = page.get_by_role("dialog", name=name)
    expect(cover).to_have_attribute("aria-modal", "true")
    for _ in range(40):
        page.keyboard.press("Tab")
        assert cover.evaluate("cover => cover.contains(document.activeElement)")
    tree = _tree(page)
    page.keyboard.press("Escape")
    expect(cover).to_have_count(0)
    return tree


def _has(tree: str, *said: str) -> None:
    missing = [each for each in said if each not in tree]
    assert missing == [], tree


def _flag(page: Page, review: str, batch: Batch) -> None:
    rows = review.replace("/batches/", "/api/batches/").removesuffix("/review")
    address = f"{rows}/rows/{batch.rows[FLAGGED].id}/flags"
    assert page.request.put(address, data={"image": CAFE, "flagged": True}).ok


def test_every_control_on_a_laptop_says_what_it_is(
    open_with: Callable[[dict[str, Any]], Page], batch: Batch, review: str
) -> None:
    page = open_with(LAPTOP)
    _flag(page, review, batch)
    _has(
        _at(page, review, batch, PLAIN),
        'link "Back to the batch"',
        'button "Moth And Moon, approved"',
        'button "Slow Mornings, flagged"',
        'button "Sourdough Era, price to check"',
        'button "3 of 10 approved 3 need a look"',
        'img "Folded with hat, Ivory"',
        'button "Flag Woman at a cafe, Ivory"',
        'button "Approve and next"',
    )
    page.keyboard.press("?")
    _has(_covers(page, "The whole batch"), 'button "Slow Mornings, flagged"', 'list "Keys"')
    page.keyboard.press("Space")
    _has(_covers(page, "Folded with hat, Ivory"), 'group "All images"', 'button "Clip, video"')
    page.get_by_role("button", name="13 tags").click()
    _has(_covers(page, "Tags"), 'button "Remove ')

    _has(
        _at(page, review, batch, FLAGGED),
        'button "Flag Woman at a cafe, Ivory" [pressed]',
        "status: Held back until it's fixed",
    )
    _at(page, review, batch, WORDY)
    _has(
        _at(page, review, batch, ASKS),
        "not the batch's",
        'group "Which price?"',
        'button "Use Standard tee, ',
        'button "Keep Launch sale, ',
    )
    page.goto(f"{review}/end")
    page.get_by_role("article").first.wait_for()
    _has(
        _tree(page),
        'article "Slow Mornings"',
        'link "Edit this image"',
        'button "Remove flag"',
        'button "Pick a price first" [disabled]',
        'button "Send 3 drafts to Etsy"',
    )


def test_every_control_on_a_phone_says_what_it_is(
    open_with: Callable[[dict[str, Any]], Page], batch: Batch, review: str
) -> None:
    page = open_with(PHONE_CONTEXT)
    _flag(page, review, batch)
    _has(
        _at(page, review, batch, PLAIN),
        'heading "After Rain" [level=1]',
        'button "See all images"',
        'button "Size and info"',
    )
    page.get_by_role("button", name="3 of 10 approved").click()
    _has(_covers(page, "Cottage & trail, spring"), 'button "Slow Mornings, flagged"')
    page.get_by_role("button", name="13 tags").click()
    _has(_covers(page, "13 tags"), 'button "Remove ')

    _has(
        _at(page, review, batch, FLAGGED),
        'button "Look at Woman at a cafe, Ivory, flagged"',
        "status: Held back until it's fixed",
    )
    page.get_by_role("button", name="Look at Woman at a cafe, Ivory").click()
    _has(_covers(page, "Woman at a cafe, Ivory"), 'button "Flagged" [pressed]', 'button "Done"')
    _at(page, review, batch, WORDY)
    _has(_at(page, review, batch, ASKS), "not the batch's")
    page.goto(f"{review}/end")
    page.get_by_role("article").first.wait_for()
    _has(_tree(page), 'link "See all images"', 'button "Send 3 drafts to Etsy"')


@pytest.mark.parametrize("batch", [FULL], indirect=True)
@pytest.mark.parametrize("options", [LAPTOP, PHONE_CONTEXT], ids=["laptop", "phone"])
def test_so_does_every_control_of_a_full_batch(
    open_with: Callable[[dict[str, Any]], Page], batch: Batch, review: str, options: dict[str, Any]
) -> None:
    _has(_at(open_with(options), review, batch, 11), 'button "0 of 25 approved"')
