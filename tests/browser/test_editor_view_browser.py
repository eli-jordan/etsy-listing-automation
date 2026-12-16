"""Browser test for a refresh of the listing editor: that a real reload comes
back to the tab and the picture the seller was looking at.

The Vitest layer can only remount the component. A reload is what this needs:
a new document, the listing fetched again, the template and file lists answered
by the real API, and `sessionStorage` kept by the browser rather than by jsdom.
Skips cleanly when playwright or its chromium build is missing (`conftest.py`).
"""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from tests.support.browser import editor_tab, open_listing, wait_for_decoded
from tests.support.marigold import wait_until

pytestmark = pytest.mark.browser

IMAGES = Path(__file__).parent.parent / "fixtures" / "workspace" / "designs"


def _removed(path: Path) -> bool:
    """Whether ``path`` could be deleted: Windows refuses while the server is
    still streaming it to the page, which a busy machine makes likely."""
    try:
        path.unlink()
    except PermissionError:
        return False
    return True


def _open_images(page) -> None:
    editor_tab(page, "Images").click()
    page.locator(".locator").wait_for(state="visible")


def _active_tab(page) -> str:
    # The first line: an issue count badge follows the label.
    return page.locator(".tabs .line-tab[aria-selected=true]").inner_text().splitlines()[0]


def test_a_reload_keeps_the_colour_on_the_variants_stage_and_a_new_tab_starts_fresh(
    page,
) -> None:
    """`sessionStorage` is one browser tab's: a listing opened fresh in another
    tab is not held to the view this one was left on."""
    open_listing(page)
    page.get_by_role("button", name="Preview ivory").click()
    selected = page.locator(".color-row--selected .color-row__name")
    assert selected.inner_text() == "ivory"
    _open_images(page)

    other = page.context.new_page()
    other.goto(page.url)
    other.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    assert _active_tab(other) == "Variants"
    other.close()

    editor_tab(page, "Variants").click()
    page.reload()

    page.get_by_role("button", name="Preview ivory").wait_for(state="visible")
    assert _active_tab(page) == "Variants"
    assert selected.inner_text() == "ivory"


def test_a_reload_keeps_the_tab_the_picture_the_scroll_and_the_lightbox(page) -> None:
    """The browser's own scroll restoration runs before the listing has loaded,
    when the page is too short to scroll, so it lands at the top with the
    preview below the fold: the editor restores it."""
    open_listing(page)
    _open_images(page)
    page.locator(".rtile__face").nth(2).click()
    title = page.locator(".preview-meta__title")
    title.wait_for(state="visible")
    chosen = title.inner_text()
    page.evaluate("window.scrollTo(0, 500)")
    page.wait_for_function("() => window.scrollY === 500")
    # The listener's write, which is what the reload will read.
    page.wait_for_function(
        "() => sessionStorage.getItem('editor-view:listing:take-a-hike:scroll') === '500'"
    )

    page.reload()

    page.locator(".locator").wait_for(state="visible")
    assert _active_tab(page) == "Listing Images"
    title.wait_for(state="visible")
    assert title.inner_text() == chosen
    wait_for_decoded(page, ".preview-stage__open img")
    # The reel agrees with the stage, so it is the same picture and not only
    # the same words.
    assert "rtile--selected" in (page.locator(".rtile").nth(2).get_attribute("class") or "").split()
    page.wait_for_function("() => window.scrollY === 500")

    page.locator(".rtile__face").first.click()
    page.locator(".preview-stage__open").click()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    page.keyboard.press("ArrowRight")
    assert count.inner_text().startswith("2 / ")

    page.reload()

    count.wait_for(state="visible")
    assert count.inner_text().startswith("2 / ")
    wait_for_decoded(page, ".lightbox__image")


def test_a_reload_keeps_a_file_until_the_file_has_gone(page, workspace_root: Path) -> None:
    """A reload keeps the file and the Files half of the locator. The stage never
    points at a picture that no longer exists: it opens on the reel's first
    image, as it does when nothing was remembered."""
    (workspace_root / "common-media").mkdir()
    design = next(path for path in IMAGES.iterdir() if path.suffix == ".png")
    shared = workspace_root / "common-media" / "sizing.png"
    shutil.copy(design, shared)

    open_listing(page)
    _open_images(page)
    files = page.get_by_role("tab", name="Files", exact=True)
    files.click()
    page.get_by_role("button", name="sizing.png").hover()
    title = page.locator(".preview-meta__title")
    title.wait_for(state="visible")
    assert title.inner_text() == "sizing"

    page.reload()

    title.wait_for(state="visible")
    assert title.inner_text() == "sizing"
    assert files.get_attribute("aria-selected") == "true"
    wait_for_decoded(page, ".preview-stage__open img")
    wait_until(lambda: _removed(shared), "the server letting go of the picture")

    page.reload()

    page.locator(".locator").wait_for(state="visible")
    title.filter(has_text="flat-lay-01 · black").wait_for(state="visible")
    assert "sizing" not in title.inner_text()
