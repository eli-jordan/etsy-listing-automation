"""The Variants tab on a desktop: the shirt stays in view while the colour list scrolls."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import pytest

from tests.support.batches import GARMENT_PROFILE
from tests.support.browser import listing_yaml, open_listing, wait_for_decoded
from tests.support.builders import edit_garment_profile, edit_listing

pytestmark = pytest.mark.browser

COLOURS = [f"colour-{n:02}" for n in range(33)]
SHIRT = ".variants-preview .preview-stage img"
FROM_THE_TOP = 16

CLEAR = """image => {
  const { left, top, right, bottom } = image.getBoundingClientRect();
  const corners = [[left + 2, top + 2], [right - 2, top + 2], [left + 2, bottom - 2],
                   [right - 2, bottom - 2]];
  return corners.every(([x, y]) => document.elementFromPoint(x, y) === image);
}"""
"""Whether the whole picture is in the window with nothing over it."""


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """A garment with as many colours as the shop's own, each with a photo."""
    photos = workspace_root / "mockup-templates" / "flat-lay-01"
    for colour in COLOURS:
        shutil.copy(photos / "ivory.png", photos / f"{colour}.png")
    edit_garment_profile(workspace_root, GARMENT_PROFILE, colors=dict.fromkeys(COLOURS, "light"))
    images = [{"template": "flat-lay-01", "colour": colour} for colour in COLOURS[:3]]
    edit_listing(workspace_root, colors=COLOURS[:9], media=images)
    return workspace_root


def _open(page: Any, width: int, height: int) -> None:
    page.set_viewport_size({"width": width, "height": height})
    open_listing(page)
    page.locator(".color-row").nth(len(COLOURS) - 1).wait_for()
    wait_for_decoded(page, SHIRT)


def _scroll_to(page: Any, share: float) -> float:
    """Scrolls to ``share`` of the way down the page, and answers where that is."""
    script = "share => scrollTo(0, share * document.documentElement.scrollHeight)"
    page.evaluate(script, share)
    return _scrolled(page)


def _scrolled(page: Any) -> float:
    return float(page.evaluate("scrollY"))


def _top(page: Any, selector: str) -> float:
    return float(page.locator(selector).bounding_box()["y"])


@pytest.mark.parametrize("kind", ["stock", "custom"], ids=["one-design", "per-order"])
@pytest.mark.parametrize(("width", "height"), [(1440, 900), (1280, 800)])
def test_the_whole_shirt_stays_in_view_to_the_end_of_the_colour_list(
    page, workspace_root: Path, kind: str, width: int, height: int
) -> None:
    edit_listing(workspace_root, kind=kind)
    _open(page, width, height)

    _scroll_to(page, 0.5)
    assert _top(page, ".variants-preview") == pytest.approx(FROM_THE_TOP, abs=1)
    assert page.locator(SHIRT).evaluate(CLEAR)

    _scroll_to(page, 1)
    last = page.locator(".color-row").last.bounding_box()
    assert last["y"] + last["height"] <= height
    assert _top(page, ".variants-preview") == pytest.approx(FROM_THE_TOP, abs=1)
    assert page.locator(SHIRT).evaluate(CLEAR)


@pytest.mark.parametrize("share", [0.5, 1], ids=["middle", "end"])
def test_picking_a_colour_never_scrolls_the_page(page, share: float) -> None:
    _open(page, 1440, 900)
    there = _scroll_to(page, share)

    for colour in ("colour-20", "colour-21"):
        row = page.get_by_role("button", name=f"Preview {colour}")
        before = row.bounding_box()
        row.click()
        page.wait_for_function(
            "([shirt, colour]) => document.querySelector(shirt).src.includes(colour)",
            arg=[SHIRT, colour],
        )
        wait_for_decoded(page, SHIRT)
        assert _scrolled(page) == there
        assert row.bounding_box() == before


@pytest.mark.parametrize("height", [700, 560, 420])
def test_a_short_window_keeps_the_top_of_the_preview(page, height: int) -> None:
    _open(page, 1280, height)
    for share in (0.6, 1):
        _scroll_to(page, share)
        assert _top(page, ".preview-stage") >= 0
        assert page.locator(SHIRT).evaluate(CLEAR)


@pytest.mark.parametrize("width", [1440, 1100])
def test_the_notice_of_images_changed_elsewhere_leaves_the_shirt_clear(
    page, workspace_root: Path, width: int
) -> None:
    _open(page, width, 800)
    media = listing_yaml(workspace_root)["media"]
    edit_listing(workspace_root, media=[*media, {**media[0], "id": "added"}])
    page.get_by_role("switch", name=COLOURS[0]).click()
    notice = page.get_by_role("alert").filter(has_text="images changed somewhere else")
    notice.wait_for()

    for share in (0.5, 1):
        _scroll_to(page, share)
        below = notice.bounding_box()["y"] + notice.bounding_box()["height"]
        assert _top(page, ".variants-preview") >= below
        assert page.locator(SHIRT).evaluate(CLEAR)
