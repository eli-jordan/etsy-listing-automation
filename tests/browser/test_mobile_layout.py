"""Mobile layout regression over the production-built SPA.

The shell and each workflow are exercised through the same FastAPI/browser
boundary as a real ``etsy-listings ui`` session. The fixture run is local and
fake-backed by the browser suite; no remote client is called.
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path

import pytest
import yaml

from tests.support.mobile import MOBILE_VIEWPORT, assert_mobile_page_fits

pytestmark = pytest.mark.browser

VIDEOS = Path(__file__).parent.parent / "fixtures" / "video"


def test_mobile_shell_keeps_listing_workflows_usable_without_page_overflow(
    page,
    workspace_root: Path,
) -> None:
    common_media = workspace_root / "common-media"
    common_media.mkdir()
    shutil.copy(VIDEOS / "valid-3s-512.mp4", common_media / "size-guide.mp4")

    listing_path = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    listing = yaml.safe_load(listing_path.read_text(encoding="utf-8"))
    listing["media"].insert(1, "common-media/size-guide.mp4")
    listing_path.write_text(yaml.safe_dump(listing, sort_keys=False), encoding="utf-8")

    page.set_viewport_size(MOBILE_VIEWPORT)
    origin = page.url.split("/templates", 1)[0]

    page.goto(origin)
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")
    assert_mobile_page_fits(page)

    page.get_by_role("navigation").get_by_role("link", name="Listings").click()
    page.get_by_role("heading", name="Listings").wait_for(state="visible")
    assert_mobile_page_fits(page)
    # On a phone New listing is behind the head's pinned "⋯".
    page.get_by_role("button", name="More actions").click()
    sheet = page.get_by_role("dialog", name="Listings")
    sheet.get_by_text("New listing").wait_for(state="visible")
    page.keyboard.press("Escape")
    # Closing a phone sheet goes back off its history entry a tick later; a goto before that
    # lands is aborted by it.
    sheet.wait_for(state="hidden")
    page.wait_for_function("!(window.history.state && window.history.state.phoneSheet)")

    page.goto(f"{origin}/listings/take-a-hike")
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    # The phone editor is a list of sections, each opening at its own address.
    page.get_by_role("link", name=re.compile("^Listing images")).click()
    page.get_by_role("list", name="Listing images").locator("video").first.wait_for(state="visible")
    # On a phone the locator is a sheet behind Add image.
    page.get_by_role("button", name="Add image").click()
    page.get_by_role("tab", name="Files", exact=True).wait_for(state="visible")
    assert_mobile_page_fits(page)
    page.get_by_role("button", name="Done").click()

    page.get_by_role("button", name="Deploy changes").click()
    page.wait_for_url(re.compile(r"/listings/deploy/[^/?]+\?listing=take-a-hike$"))
    drawer = page.get_by_role("dialog", name="take-a-hike")
    drawer.get_by_text("Render mockups").first.wait_for(state="visible")
    assert_mobile_page_fits(page)


def test_mobile_shell_reaches_admin_settings(page) -> None:
    page.set_viewport_size(MOBILE_VIEWPORT)
    origin = page.url.split("/templates", 1)[0]

    page.goto(origin)
    page.get_by_role("heading", name="Dashboard").wait_for(state="visible")

    # Admin is behind the tab bar's More.
    page.locator(".sidebar").get_by_role("button", name="More").click()
    page.get_by_role("menuitem", name=re.compile("^Admin")).click()
    page.wait_for_url("**/admin")
    page.get_by_role("heading", name="Admin", exact=True).wait_for(state="visible")
    page.get_by_test_id("connection-etsy").wait_for(state="visible")
    assert_mobile_page_fits(page)

    # Every other section, each as the seller lands on it.
    sections = page.get_by_role("navigation", name="Admin sections")
    for link, section in [
        ("Listing defaults", "defaults"),
        ("AI", "ai"),
        ("Template rendering", "rendering"),
        ("Backup", "backup"),
    ]:
        sections.get_by_role("link", name=link).first.click()
        page.wait_for_url(f"**/admin?section={section}")
        page.wait_for_load_state("networkidle")
        assert_mobile_page_fits(page)
