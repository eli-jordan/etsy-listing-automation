"""Browser test for videos in the listing gallery: that the
React reel, the media-files endpoints and the real `listing.yaml` agree about
where a video sits, and that the browser really decodes the file the API
serves.

The sequences over the real SPA and FastAPI add a shared video and one of the
listing's own, exercise drag and removal, wait for autosave, then read the
complete listing back off disk. Skips cleanly when playwright or its chromium
build is missing (`conftest.py`).
"""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from tests.support.browser import listing_yaml, open_listing, wait_for_listing

pytestmark = pytest.mark.browser

VIDEOS = Path(__file__).parent.parent / "fixtures" / "video"
FIXTURE_WIDTH = 512
"""`valid-3s-512.mp4`'s pixel width (`scripts/generate_test_assets.py`)."""

SHARED = "common-media/size-guide.mp4"
OWN = "./how-it-fits.mp4"


def _image(colour: str) -> dict[str, str]:
    return {"id": f"flat-lay-01-{colour}", "template": "flat-lay-01", "colour": colour}


def test_add_two_videos_drag_one_remove_the_featured_and_autosave_the_gallery(
    page,
    workspace_root: Path,
) -> None:
    before = listing_yaml(workspace_root)
    (workspace_root / "common-media").mkdir()
    shutil.copy(VIDEOS / "valid-3s-512.mp4", workspace_root / SHARED)
    shutil.copy(VIDEOS / "valid-3s-512.mp4", workspace_root / "listings" / "take-a-hike" / OWN[2:])

    open_listing(page, tab="Images")
    page.get_by_role("tab", name="Files", exact=True).click()

    # The first video lands at position 2, where Etsy pins the featured one.
    page.get_by_role("button", name="size-guide.mp4").click()
    black, blue_jean, ivory, moss = (_image(c) for c in ("black", "blue-jean", "ivory", "moss"))
    _wait_for_media(page, workspace_root, [black, SHARED, blue_jean, ivory, moss])

    # The second goes on the end, from the listing's own directory.
    page.get_by_role("button", name="how-it-fits.mp4").click()
    _wait_for_media(page, workspace_root, [black, SHARED, blue_jean, ivory, moss, OWN])

    reel = page.locator(".rtile")
    featured = reel.nth(1)
    assert "Featured · shown 2nd" in (featured.text_content() or "")

    # Drag the second video among the images: onto position 4.
    reel.nth(5).drag_to(reel.nth(3))
    _wait_for_media(page, workspace_root, [black, SHARED, blue_jean, OWN, ivory, moss])

    # The browser decoded the clip the API served, at the fixture's own size.
    width = featured.locator("video").evaluate(
        """clip => new Promise(resolve => {
            if (clip.readyState >= 1) resolve(clip.videoWidth);
            else clip.addEventListener("loadedmetadata", () => resolve(clip.videoWidth));
        })"""
    )
    assert width == FIXTURE_WIDTH

    # Removing the featured video promotes the other one to position 2.
    page.get_by_role("button", name="Remove size-guide", exact=True).click()
    expected_media = [black, OWN, blue_jean, ivory, moss]
    _wait_for_media(page, workspace_root, expected_media)
    assert "Featured · shown 2nd" in (reel.nth(1).text_content() or "")
    assert listing_yaml(workspace_root) == {**before, "media": expected_media}


def _wait_for_media(page, workspace_root: Path, expected: list[object]) -> None:
    wait_for_listing(page, workspace_root, lambda listing: listing["media"] == expected)
