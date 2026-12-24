"""The review of a batch as its browser tests see it."""

from __future__ import annotations

from playwright.sync_api import Page

PICTURES_SHOWN = """() => [...document.querySelectorAll('main img')]
    .every(img => img.complete && img.naturalWidth > 0)
  && [...document.querySelectorAll('main button[aria-label^="Look at"]')]
    .every(tile => tile.querySelector('img, canvas'))"""


def decided(page: Page, review: str) -> dict[str, str]:
    """What the server has, by listing. ``review``: the review's address."""
    rows = page.request.get(review.replace("/batches/", "/api/batches/")).json()["listings"]
    held = {row["name"]: "flagged" for row in rows if row["flags"]}
    return held | {row["name"]: "approved" for row in rows if row["reviewed"]}


def looked_at(page: Page) -> None:
    """The listing on screen has come whole, and longer ago than a press waits."""
    page.wait_for_function(PICTURES_SHOWN)
    page.wait_for_timeout(500)
