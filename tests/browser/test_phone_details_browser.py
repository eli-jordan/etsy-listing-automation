"""Listing details on a phone (phone listing editor plan, PR 7; spec R9): the summary of what
AI Mode left waiting, whose links scroll each field clear of the pinned bar, and the related
listings, whose tags add to this listing's own."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import save_proposal, seed_snapshot
from tests.support.mobile import assert_mobile_page_fits
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

LISTING = "take-a-hike"


def _settled_top(page, selector: str) -> float:
    """The element's top once a smooth scroll has stopped moving it."""
    last = None
    for _ in range(40):
        top = page.locator(selector).first.bounding_box()["y"]
        if top == last:
            return top
        last = top
        page.wait_for_timeout(100)
    raise AssertionError(f"{selector} kept moving")


def test_the_summary_and_a_related_listings_tag(phone_page, workspace_root: Path) -> None:
    seed_snapshot(workspace_root, LISTING, scored=12)
    save_proposal(Workspace.discover(root_override=workspace_root), LISTING)
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings/{LISTING}")

    page.get_by_role("link", name=re.compile("^Listing details")).tap()
    page.wait_for_url(f"**/listings/{LISTING}/details")
    summary = page.get_by_role("region", name="AI suggestions waiting")
    summary.wait_for(state="visible")
    assert "3 suggestions waiting" in summary.inner_text()
    assert "12 on Etsy compared" in summary.inner_text()
    assert_mobile_page_fits(page)

    # The tags field scrolls up to just under the pinned Back and its bar, not beneath them.
    summary.get_by_role("button", name=re.compile("^Tags")).click()
    top = _settled_top(page, ".field:has(#details-tag-draft)")
    back = page.get_by_role("button", name="Back to Listing", exact=True).bounding_box()
    assert top >= back["y"] + back["height"]
    assert top <= back["y"] + back["height"] + 80

    summary.get_by_role("button", name=re.compile("^Related listings")).click()
    top = _settled_top(page, "#details-related")
    assert back["y"] + back["height"] <= top <= back["y"] + back["height"] + 80

    related = page.get_by_role("complementary", name="Related listings")
    related.get_by_text("Retro Sunset Hiking Shirt 1", exact=True).click()
    sheet = page.get_by_role("dialog", name="#1 on Etsy")
    sheet.wait_for(state="visible")
    assert "0 shared with yours" in sheet.inner_text()
    sheet.get_by_role("button", name="Add hiking shirt").click()
    sheet.get_by_text("1 shared with yours").wait_for(state="visible")
    sheet.get_by_role("button", name="Done").click()

    listing = workspace_root / "listings" / LISTING / "listing.yaml"
    for _ in range(50):
        if read_workspace_yaml(listing)["etsy"]["tags"] == ["hiking shirt"]:
            break
        page.wait_for_timeout(100)
    assert read_workspace_yaml(listing)["etsy"]["tags"] == ["hiking shirt"]
