"""The review of a batch as its browser tests see it."""

from __future__ import annotations

import re

from playwright.sync_api import Locator, Page, expect

PICTURES_SHOWN = """() => [...document.querySelectorAll('main img')]
    .every(img => img.complete && img.naturalWidth > 0)
  && [...document.querySelectorAll('main button[aria-label^="Look at"]')]
    .every(tile => tile.querySelector('img, canvas, video'))"""


def named(name: str) -> str:
    """A listing's name as the review says it."""
    return name.replace("-", " ").title()


def strip(page: Page) -> Locator:
    return page.get_by_role("navigation", name="Listings in this batch")


def on_listing(page: Page, name: str) -> None:
    """Waits for the listing itself, by its place on the strip, whatever has been decided about it.
    The address can name it while the review is still loading."""
    says = re.compile(rf"^{named(name)}(, .+)?$")
    expect(strip(page).locator("[aria-current]")).to_have_accessible_name(says)


def decided(page: Page, review: str) -> dict[str, str]:
    """What the server has, by listing. ``review``: the review's address."""
    rows = page.request.get(review.replace("/batches/", "/api/batches/")).json()["listings"]
    held = {row["name"]: "flagged" for row in rows if row["flags"]}
    return held | {row["name"]: "approved" for row in rows if row["reviewed"]}


def has_decided(page: Page, review: str, expected: dict[str, str]) -> None:
    """Waits for the server to have this: the page shows a press before it is answered."""
    for _ in range(100):
        if decided(page, review) == expected:
            return
        page.wait_for_timeout(100)
    assert decided(page, review) == expected


def looked_at(page: Page) -> None:
    """What is on screen has come whole, and longer ago than a press waits. Wait for the listing or
    the screen first: a page that is still loading has no picture to wait for."""
    page.locator("main img").first.wait_for()
    page.wait_for_function(PICTURES_SHOWN)
    page.wait_for_timeout(500)
