"""Reviewing a batch on a laptop: every listing on one screen that holds still from one to the
next, at an address of its own."""

from __future__ import annotations

import re
from functools import partial
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from PIL import Image, ImageDraw
from playwright.sync_api import Page, Route, expect

from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batch_review import DESCRIPTION, seed_review_batch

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

CUT = """() => [...document.querySelectorAll('main header li span')]
  .filter(el => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth)
  .map(el => el.textContent)"""


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    batch = seed_review_batch(workspace_root)
    etsy = {"title": LONG_TITLE, "description": {"lead": LONG_LEAD, "ref": DESCRIPTION}}
    workspace = Workspace.discover(root_override=workspace_root)
    refused = edit_listing(workspace, LONG, {"etsy": etsy}, batches=BatchStore(workspace))
    assert refused is None, refused
    return batch


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {}


@pytest.fixture
def review(batch: Batch, calibrator_server: str) -> str:
    """The review's address."""
    return f"{calibrator_server}/batches/{batch.id}/review"


def _named(name: str) -> str:
    return name.replace("-", " ").title()


def _strip(page):
    return page.get_by_role("navigation", name="Listings in this batch")


def _on(page, name: str) -> None:
    """The listing on screen, by its place on the strip, whatever has been decided about it."""
    named = re.compile(rf"^{_named(name)}(, .+)?$")
    expect(_strip(page).locator("[aria-current]")).to_have_accessible_name(named)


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
            _box(_strip(page)),
            _box(page.get_by_role("button", name="approved", expanded=False)),
            # The main button, or what asks in its place.
            _box(page.locator("main footer > div > :last-child")),
        ]

    _on(page, batch.rows[0].name)
    before = places()
    for row in batch.rows:
        _on(page, row.name)
        assert page.evaluate(SCROLLS) == [], row.name
        assert places() == before, row.name
        assert page.evaluate(CUT) == [], row.name
        lead = _box(page.get_by_role("region", name="First image, title and lead").locator("p"))
        assert lead["y"] + lead["height"] <= height, row.name
        last = _box(page.locator("figcaption").last)
        foot = before[2]
        assert last["y"] + last["height"] <= foot["y"] + 1, row.name
        assert foot["y"] + foot["height"] == pytest.approx(height, abs=1)
        page.keyboard.press("j")
    _on(page, batch.rows[0].name)
    page.keyboard.press("f")
    expect(page.get_by_role("button", name="Next", exact=True)).to_be_visible()
    assert places() == before, "flagged"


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


def _hold(held: list[Route], route: Route) -> None:
    held.append(route)


def _decided(page: Page, review: str) -> dict[str, str]:
    """What the server has, by listing."""
    rows = page.request.get(review.replace("/batches/", "/api/batches/")).json()["listings"]
    held = {row["name"]: "flagged" for row in rows if row["flags"]}
    return held | {row["name"]: "approved" for row in rows if row["reviewed"]}


def _looked_at(page: Page) -> None:
    """The listing on screen has come whole, and longer ago than a press waits."""
    page.wait_for_function(PICTURES_SHOWN)
    page.wait_for_timeout(500)


@pytest.fixture
def undecided(page: Page, batch: Batch, review: str) -> Batch:
    """The batch with nothing approved and nothing to ask."""
    rows = f"{review.replace('/batches/', '/api/batches/').removesuffix('/review')}/rows"
    for row in batch.rows[:3]:
        assert page.request.put(f"{rows}/{row.id}/reviewed", data={"reviewed": False}).ok
    price = {"part": "pricing", "choice": "listing"}
    assert page.request.put(f"{rows}/{batch.rows[-1].id}/setup", data=price).ok
    return batch


def test_a_batch_is_approved_by_enter_with_one_listing_held_back(
    page, undecided: Batch, review: str, calibrator_server: str
) -> None:
    page.goto(review)
    held = undecided.rows[4].name
    for row in undecided.rows:
        _on(page, row.name)
        _looked_at(page)
        if row.name == held:
            page.keyboard.press("f")
        page.keyboard.press("Enter")

    expect(page).to_have_url(f"{calibrator_server}/batches/{undecided.id}")
    expect(page.get_by_text("Flagged", exact=True)).to_have_count(1)
    expected = {row.name: "approved" for row in undecided.rows} | {held: "flagged"}
    assert _decided(page, review) == expected


def test_enter_held_down_or_pressed_twice_approves_one_listing(
    page, undecided: Batch, review: str
) -> None:
    first, second, third = undecided.rows[:3]
    page.goto(review)
    _on(page, first.name)
    _looked_at(page)
    for _ in range(40):
        page.keyboard.down("Enter")
        page.wait_for_timeout(50)
    page.keyboard.up("Enter")
    _on(page, second.name)
    assert _decided(page, review) == {first.name: "approved"}

    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    _on(page, third.name)
    assert _decided(page, review) == {first.name: "approved", second.name: "approved"}


def test_a_click_leaves_enter_with_the_main_button(page, undecided: Batch, review: str) -> None:
    page.goto(review)
    _on(page, undecided.rows[0].name)
    _looked_at(page)
    page.get_by_role("button", name="Next image").click()
    page.keyboard.press("Enter")
    _on(page, undecided.rows[1].name)
    _looked_at(page)
    # The second click of a double click lands on the next listing.
    page.get_by_role("button", name="Approve and next").dblclick()
    _on(page, undecided.rows[2].name)
    _looked_at(page)
    assert page.evaluate("document.activeElement.closest('button')") is None
    page.keyboard.press("Enter")
    _on(page, undecided.rows[3].name)


def test_an_approval_shows_before_its_answer_and_is_put_back_when_refused(
    page, undecided: Batch, review: str
) -> None:
    first, second = undecided.rows[:2]
    held: list[Route] = []
    page.route("**/reviewed", partial(_hold, held))
    page.goto(review)
    _on(page, first.name)
    _looked_at(page)
    page.keyboard.press("Enter")
    _on(page, second.name)
    ticked = _strip(page).get_by_role("button", name=f"{_named(first.name)}, approved")
    count = page.get_by_role("button", name="of 10 approved")
    expect(ticked).to_be_visible()
    expect(count).to_contain_text("1 of 10 approved")
    assert len(held) == 1
    assert _decided(page, review) == {}

    held[0].fulfill(status=409, json={"detail": "It is being deployed."})
    expect(page.get_by_role("alert")).to_contain_text(
        f"{_named(first.name)} wasn't approved. It is being deployed."
    )
    expect(ticked).to_have_count(0)
    expect(count).to_contain_text("0 of 10 approved")
    _on(page, second.name)
    page.get_by_role("button", name="Go back").click()
    _on(page, first.name)


def test_the_keys_belong_to_the_page_only_while_nothing_else_has_them(
    page, undecided: Batch, review: str
) -> None:
    page.goto(review)
    _on(page, undecided.rows[0].name)
    _looked_at(page)

    def nothing_happened() -> None:
        page.wait_for_timeout(100)
        _on(page, undecided.rows[0].name)
        assert _decided(page, review) == {}

    keys = ("Enter", "f", "j")
    for modifier in ("ctrlKey", "altKey", "metaKey"):
        # Dispatched, since a browser takes some of these for itself.
        for key in keys:
            pressed = {"key": key, "bubbles": True, modifier: True}
            page.locator("body").dispatch_event("keydown", pressed)
    nothing_happened()

    page.evaluate("document.querySelector('main').append(document.createElement('textarea'))")
    page.locator("main > textarea").focus()
    for key in keys:
        page.keyboard.press(key)
    nothing_happened()
    page.evaluate("document.querySelector('main > textarea').remove()")

    page.keyboard.press("?")
    whole = page.get_by_role("dialog", name="The whole batch")
    expect(whole).to_be_focused()
    _looked_at(page)
    for key in keys:
        page.keyboard.press(key)
    nothing_happened()
    page.keyboard.press("Escape")
    expect(whole).to_have_count(0)

    page.keyboard.press("f")
    expect(page.get_by_role("button", name="Flagged", exact=True)).to_be_visible()


GREY, BLUE = (150, 150, 150), (30, 60, 220)
ASKEW = {
    "woman-at-a-cafe": ((400, 400), (50, 28, 26)),
    "woman-in-elevator": ((400, 400), (50, 72, 26)),
    "woman-with-a-mug": ((400, 400), (34, 45, 26)),
    "man-by-blue-tiles": ((400, 400), (88, 50, 20)),
    "woman-by-a-window": ((400, 560), (50, 30, 26)),
    "man-with-tattoos": ((560, 400), (60, 50, 20)),
}
"""Mockup template: its photo's size, and its print's centre and width in per cent of that. One
high, low, beside the middle and near an edge, and one on an upright photo and on a wide one."""


@pytest.fixture
def askew(batch: Batch, workspace_root: Path) -> Batch:
    """The batch on grey photos with a blue edge, so a screenshot shows where the print and the
    photo's edge are."""
    for name, (size, (x, y, width)) in ASKEW.items():
        folder = workspace_root / "mockup-templates" / name
        photo = Image.new("RGB", size, GREY)
        ImageDraw.Draw(photo).rectangle((0, 0, size[0] - 1, size[1] - 1), outline=BLUE, width=8)
        photo.save(folder / "scene.png")
        left, right = (size[0] * (x + way * width / 2) / 100 for way in (-1, 1))
        half = (right - left) * 0.6
        middle = size[1] * y / 100
        top, bottom = middle - half, middle + half
        corners = [(left, top), (right, top), (right, bottom), (left, bottom)]
        config = yaml.safe_load((folder / "template.yaml").read_text(encoding="utf-8"))
        config["bounding_box"] = [{"x": across, "y": down} for across, down in corners]
        (folder / "template.yaml").write_text(yaml.safe_dump(config), encoding="utf-8")
    return batch


def _where(tile) -> tuple[tuple[float, float], float, set[str]]:
    """What a screenshot of an image shows: the middle of its print and its print's width, as
    shares of its place, and the sides at which the photo's edge is."""
    seen = np.asarray(Image.open(BytesIO(tile.screenshot())).convert("RGB")).astype(int)
    red, green, blue = seen[..., 0], seen[..., 1], seen[..., 2]
    edge = (blue - red > 90) & (blue - green > 90)
    photo = np.ptp(seen, axis=2) < 12
    # Clear of the rounded corners, and of the names that are on some in theirs.
    print_ = ~edge & ~photo
    rim = int(min(print_.shape) * 0.14)
    print_[:rim], print_[-rim:], print_[:, :rim], print_[:, -rim:] = False, False, False, False
    down, across = np.nonzero(print_)
    height, width = print_.shape
    middle = (across.min() + across.max()) / 2 / width, (down.min() + down.max()) / 2 / height
    sides = {"left": edge[:, 2], "right": edge[:, -3], "top": edge[2], "bottom": edge[-3]}
    at = {side for side, line in sides.items() if line[len(line) // 3 : -len(line) // 3].all()}
    return middle, float((across.max() - across.min()) / width), at


def _settled(page: Page) -> None:
    """Nothing on the page is still moving."""
    page.wait_for_function("document.getAnimations().every(a => a.playState !== 'running')")


def test_zoomed_every_print_is_in_the_middle_of_its_place(page, askew: Batch, review: str) -> None:
    """Or its photo's edge is at the edge of its place, where the print is close to that."""
    page.goto(f"{review}/{askew.rows[4].id}")
    _on(page, askew.rows[4].name)
    page.wait_for_function(PICTURES_SHOWN)
    wall = page.get_by_role("region", name="Images")
    left = page.get_by_role("group", name="The image")
    page.keyboard.press("z")
    _settled(page)
    for name in ASKEW:
        tile = wall.get_by_role("button", name=f"Look at {_named(name).capitalize()}")
        page.mouse.move(0, 0)
        (across, down), wide, edges = _where(tile)
        where = f"{name}: {across:.2f}, {down:.2f}, {wide:.2f} wide, edge at {edges}"
        assert 0.3 < wide < 0.6, where
        if name == "man-by-blue-tiles":
            assert edges == {"right"}, where
            assert across > 0.55, where
        else:
            assert across == pytest.approx(0.5, abs=0.05), where
            assert edges == set(), where
        assert down == pytest.approx(0.5, abs=0.05), where

        tile.click()
        expect(left.get_by_role("img")).to_have_accessible_name(
            re.compile(_named(name).capitalize())
        )
        page.wait_for_function(PICTURES_SHOWN)
        (large_across, large_down), _, _ = _where(left)
        assert large_across == pytest.approx(across, abs=0.06), f"{where}, at the left"
        assert large_down == pytest.approx(0.5, abs=0.05), f"{where}, at the left"

        page.keyboard.press("Space")
        dialog = page.get_by_role("dialog")
        page.wait_for_function(PICTURES_SHOWN)
        (large_across, large_down), _, _ = _where(dialog.locator("[style*='--shape']"))
        assert large_across == pytest.approx(across, abs=0.06), f"{where}, large"
        assert large_down == pytest.approx(0.5, abs=0.05), f"{where}, large"
        page.keyboard.press("Space")
        expect(dialog).to_have_count(0)


CLIPS_KEPT = """() => {
  window.clips = [];
  new MutationObserver(all => {
    for (const { addedNodes } of all)
      for (const node of addedNodes)
        if (node instanceof Element)
          window.clips.push(...(node.matches('video') ? [node] : node.querySelectorAll('video')));
  }).observe(document.body, { childList: true, subtree: true });
}"""


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900), (1000, 900)])
def test_an_image_opens_as_large_as_the_window_allows(
    page, batch: Batch, review: str, size: tuple[int, int]
) -> None:
    """Uncut and in its own shape, with its name and every image of the listing beside it."""
    width, height = size
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{review}/{batch.rows[4].id}")
    _on(page, batch.rows[4].name)
    page.keyboard.press("Space")
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_focused()
    page.set_viewport_size({"width": width, "height": height})
    page.wait_for_function(PICTURES_SHOWN)
    shown = _box(dialog)
    assert (shown["width"], shown["height"]) == (width, height)
    row = _box(dialog.get_by_role("group", name="All images"))
    said = _box(dialog.get_by_role("status"))
    assert row["x"] > 0
    assert row["x"] + row["width"] < width
    assert row["y"] + row["height"] <= height
    place = dialog.locator("[style*='--shape']")
    for _ in range(3):
        picture = _box(place)
        shape = place.get_by_role("img").first.evaluate("it => it.naturalWidth / it.naturalHeight")
        assert picture["width"] / picture["height"] == pytest.approx(shape, abs=0.01)
        # As high as the room over the row, or as wide as the room beside its name.
        as_high = picture["height"] == pytest.approx(row["y"] - 12 - 16, abs=8)
        as_wide = picture["width"] == pytest.approx(width - 48 - 234, abs=1)
        assert as_high or as_wide, picture
        assert picture["x"] + picture["width"] <= said["x"]
        assert said["x"] + said["width"] <= width
        page.keyboard.press("ArrowRight")
        page.wait_for_function(PICTURES_SHOWN)
        said = _box(dialog.get_by_role("status"))


def test_the_large_view_takes_the_focus_and_gives_it_back(
    page, undecided: Batch, review: str
) -> None:
    """However it is opened and closed, and a press too many decides nothing."""
    # Where the count of the approved ones is under *Close*.
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{review}/{undecided.rows[0].id}")
    _on(page, undecided.rows[0].name)
    _looked_at(page)
    left = page.get_by_role("group", name="The image")
    dialog = page.get_by_role("dialog")
    before = _decided(page, review)
    opener = left.get_by_role("button", name=re.compile("larger$"))
    for opens, closes in [("Space", "Space"), ("Enter", "Enter"), ("Space", "Escape")]:
        opener.focus()
        page.keyboard.press(opens)
        expect(dialog).to_be_focused()
        page.keyboard.press("ArrowRight")
        page.keyboard.press(closes)
        expect(dialog).to_have_count(0)
        expect(opener).to_be_focused()
    opener.evaluate("it => it.blur()")

    page.keyboard.press("Space")
    page.keyboard.press("Tab")
    expect(dialog.locator(":focus")).to_have_count(1)
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Shift+Tab")
    expect(dialog.locator(":focus")).to_have_count(1)
    page.keyboard.press("Escape")
    page.keyboard.press("Enter")

    page.keyboard.press("Space")
    dialog.get_by_role("button", name="Close").dblclick()
    expect(dialog).to_have_count(0)
    page.wait_for_timeout(300)
    expect(dialog).to_have_count(0)
    _on(page, undecided.rows[0].name)
    assert _decided(page, review) == before


def test_a_video_plays_in_one_place_at_a_time(page, batch: Batch, review: str) -> None:
    """Each one there is keeps one of the six connections a page has."""
    page.goto(f"{review}/{batch.rows[0].id}")
    _on(page, batch.rows[0].name)
    _looked_at(page)
    page.evaluate(CLIPS_KEPT)
    clip = page.locator("video")
    plays = "() => { const it = document.querySelector('video'); return it && it.currentTime > 0; }"
    page.get_by_role("region", name="Images").get_by_role(
        "button", name=re.compile("Look at .*clip", re.IGNORECASE)
    ).click()
    page.wait_for_function(plays)
    assert clip.evaluate("it => it.muted && it.loop")
    for _ in range(2):
        page.keyboard.press("Space")
        expect(page.get_by_role("dialog").locator("video")).to_have_count(1)
        expect(clip).to_have_count(1)
        page.wait_for_function(plays)
        page.keyboard.press("Space")
        expect(page.get_by_role("group", name="The image").locator("video")).to_have_count(1)
        expect(clip).to_have_count(1)
        page.wait_for_function(plays)
    page.keyboard.press("j")
    _on(page, batch.rows[1].name)
    expect(clip).to_have_count(0)
    assert page.evaluate("() => window.clips.filter(it => it.src && !it.isConnected).length") == 0
    assert page.evaluate("() => window.clips.length") >= 5
