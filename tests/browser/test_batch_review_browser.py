"""Reviewing a batch on a laptop: every listing on one screen that holds still from one to the
next, at an address of its own."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from functools import partial
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from PIL import Image, ImageDraw
from playwright.sync_api import Dialog, Locator, Page, Route, expect

from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.batches import Batch, BatchRow, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batch_review import (
    DESCRIPTION,
    GARMENT,
    SALE_PLAN,
    STANDARD_PLAN,
    seed_review_batch,
)
from tests.support.batch_review_page import (
    PICTURES_SHOWN,
    decided,
    has_decided,
    looked_at,
    named,
    on_listing,
    strip,
)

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

CUT = """() => [...document.querySelectorAll('main header li .truncate')].filter(el => {
  // Half a pixel too little is an ellipsis too, and scrollWidth is in whole ones.
  const whole = el.parentElement.appendChild(el.cloneNode(true));
  whole.style.cssText = 'position: absolute; width: max-content';
  const needs = whole.getBoundingClientRect().width;
  whole.remove();
  return needs > el.getBoundingClientRect().width + 0.05;
}).map(el => el.textContent)"""

IS_CUT = "el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1"

TRUNCATED = """group => [...group.querySelectorAll('b')]
  .filter(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1)
  .map(el => el.textContent)"""


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    batch = seed_review_batch(workspace_root)
    etsy = {"title": LONG_TITLE, "description": {"lead": LONG_LEAD, "ref": DESCRIPTION}}
    _edit(workspace_root, LONG, {"etsy": etsy})
    return batch


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {}


@pytest.fixture
def review(batch: Batch, calibrator_server: str) -> str:
    """The review's address."""
    return f"{calibrator_server}/batches/{batch.id}/review"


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
            _box(strip(page)),
            _box(page.get_by_role("button", name="approved", expanded=False)),
        ]

    def end_of_the_foot() -> list[float]:
        """The main button, or the wider question that stands in its place."""
        box = _box(page.locator("main footer > div:last-child > :last-child"))
        return [box["x"] + box["width"], box["y"], box["height"]]

    on_listing(page, batch.rows[0].name)
    before, end = places(), end_of_the_foot()
    for row in batch.rows:
        on_listing(page, row.name)
        assert page.evaluate(SCROLLS) == [], row.name
        assert places() == before, row.name
        assert end_of_the_foot() == pytest.approx(end, abs=0.1), row.name
        assert page.evaluate(CUT) == [], row.name
        lead = _box(page.get_by_role("region", name="First image, title and lead").locator("p"))
        assert lead["y"] + lead["height"] <= height, row.name
        last = _box(page.locator("figcaption").last)
        foot = before[2]
        assert last["y"] + last["height"] <= foot["y"] + 1, row.name
        assert foot["y"] + foot["height"] == pytest.approx(height, abs=1)
        page.keyboard.press("j")
    on_listing(page, batch.rows[0].name)
    page.keyboard.press("f")
    expect(page.get_by_role("button", name="Next", exact=True)).to_be_visible()
    assert places() == before, "flagged"
    assert end_of_the_foot() == pytest.approx(end, abs=0.1), "flagged"


def test_nothing_moves_when_the_pictures_and_the_fonts_come(
    page: Page, batch: Batch, review: str
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    held: list[Route] = []
    holding = True

    def hold(route: Route) -> None:
        if holding and route.request.resource_type in ("image", "font"):
            held.append(route)
        else:
            route.continue_()

    page.route("**/*", hold)
    page.goto(f"{review}/{batch.rows[0].id}", wait_until="commit")
    on_listing(page, batch.rows[0].name)
    parts = [
        strip(page),
        page.get_by_role("group", name="The image"),
        page.get_by_role("region", name="Images"),
        page.locator("main footer"),
    ]
    before = [_box(part) for part in parts]
    assert held
    holding = False
    for route in held:
        route.continue_()
    looked_at(page)
    page.evaluate("async () => { await document.fonts.ready }")
    assert [_box(part) for part in parts] == before


def test_a_reload_stays_on_the_listing_and_back_leaves_the_review(
    page, batch: Batch, review: str, calibrator_server: str
) -> None:
    page.goto(f"{calibrator_server}/batches/{batch.id}")
    page.get_by_text(batch.label).first.wait_for()
    page.goto(review)
    # The first three are approved.
    first = 3
    on_listing(page, batch.rows[first].name)
    for place in range(first + 1, first + 6):
        page.keyboard.press("j")
        on_listing(page, batch.rows[place].name)

    page.reload()
    on_listing(page, batch.rows[first + 5].name)
    page.go_back()
    expect(page).to_have_url(f"{calibrator_server}/batches/{batch.id}")
    expect(page.get_by_text(batch.label).first).to_be_visible()


def test_opening_the_review_loads_in_one_place(
    page: Page, batch: Batch, calibrator_server: str, review: str
) -> None:
    """First its code comes, then its listings: one line, away from the window's edge."""
    code: list[Route] = []
    listings: list[Route] = []
    page.route("**/assets/ReviewPage-*.js", partial(_hold, code))
    page.route("**/api/batches/*/review", partial(_hold, listings))
    page.goto(review)
    line = page.get_by_role("status").filter(has_text="Loading")
    expect(line).to_be_visible()
    for_the_code = _box(line)
    assert min(for_the_code["x"], for_the_code["y"]) >= 24
    page.wait_for_timeout(100)
    code[0].continue_()
    page.wait_for_function("document.querySelector('.loading-line').parentElement.matches('.p-6')")
    assert _box(line) == for_the_code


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
        on_listing(page, row.name)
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
    page, undecided: Batch, review: str
) -> None:
    page.goto(review)
    held = undecided.rows[4].name
    for row in undecided.rows:
        on_listing(page, row.name)
        looked_at(page)
        if row.name == held:
            page.keyboard.press("f")
        page.keyboard.press("Enter")

    expect(page).to_have_url(f"{review}/end")
    expect(page.get_by_role("heading", name="9 approved, 1 listing flagged")).to_be_visible()
    expected = {row.name: "approved" for row in undecided.rows} | {held: "flagged"}
    has_decided(page, review, expected)


def test_enter_held_down_or_pressed_twice_approves_one_listing(
    page, undecided: Batch, review: str
) -> None:
    first, second, third = undecided.rows[:3]
    page.goto(review)
    on_listing(page, first.name)
    looked_at(page)
    for _ in range(40):
        page.keyboard.down("Enter")
        page.wait_for_timeout(50)
    page.keyboard.up("Enter")
    on_listing(page, second.name)
    has_decided(page, review, {first.name: "approved"})

    looked_at(page)
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    on_listing(page, third.name)
    has_decided(page, review, {first.name: "approved", second.name: "approved"})


def test_a_click_leaves_enter_with_the_main_button(page, undecided: Batch, review: str) -> None:
    page.goto(review)
    on_listing(page, undecided.rows[0].name)
    looked_at(page)
    page.get_by_role("button", name=re.compile("^Look at")).last.click()
    page.keyboard.press("Enter")
    on_listing(page, undecided.rows[1].name)
    looked_at(page)
    # The second click of a double click lands on the next listing.
    page.get_by_role("button", name="Approve and next").dblclick()
    on_listing(page, undecided.rows[2].name)
    looked_at(page)
    assert page.evaluate("document.activeElement.closest('button')") is None
    page.keyboard.press("Enter")
    on_listing(page, undecided.rows[3].name)


def test_an_approval_shows_before_its_answer_and_is_put_back_when_refused(
    page, undecided: Batch, review: str
) -> None:
    first, second = undecided.rows[:2]
    held: list[Route] = []
    page.route("**/reviewed", partial(_hold, held))
    page.goto(review)
    on_listing(page, first.name)
    looked_at(page)
    page.keyboard.press("Enter")
    on_listing(page, second.name)
    ticked = strip(page).get_by_role("button", name=f"{named(first.name)}, approved")
    count = page.get_by_role("button", name="of 10 approved")
    expect(ticked).to_be_visible()
    expect(count).to_contain_text("1 of 10 approved")
    assert len(held) == 1
    assert decided(page, review) == {}

    held[0].fulfill(status=409, json={"detail": "It is being deployed."})
    expect(page.get_by_role("alert")).to_contain_text(
        f"{named(first.name)} wasn't approved. It is being deployed."
    )
    expect(ticked).to_have_count(0)
    expect(count).to_contain_text("0 of 10 approved")
    on_listing(page, second.name)
    page.get_by_role("button", name="Go back").click()
    on_listing(page, first.name)


def test_the_keys_belong_to_the_page_only_while_nothing_else_has_them(
    page, undecided: Batch, review: str
) -> None:
    page.goto(review)
    on_listing(page, undecided.rows[0].name)
    looked_at(page)

    def nothing_happened() -> None:
        page.wait_for_timeout(100)
        on_listing(page, undecided.rows[0].name)
        assert decided(page, review) == {}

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
    looked_at(page)
    for key in keys:
        page.keyboard.press(key)
    nothing_happened()
    page.keyboard.press("Escape")
    expect(whole).to_have_count(0)

    page.keyboard.press("f")
    expect(page.get_by_role("button", name="Flagged", exact=True)).to_be_visible()


def _listing(workspace_root: Path, name: str) -> dict[str, Any]:
    file = workspace_root / "listings" / name / "listing.yaml"
    listing: dict[str, Any] = yaml.safe_load(file.read_text(encoding="utf-8"))
    return listing


def _in_the_file(page: Page, workspace_root: Path, name: str, expected: dict[str, object]) -> None:
    """Its price and its words, once the write has got there."""
    for _ in range(50):
        listing = _listing(workspace_root, name)
        words = {**listing["etsy"]["description"], **listing["etsy"]}
        held = {key: {**words, **listing}.get(key) for key in expected}
        if held == expected:
            return
        page.wait_for_timeout(100)
    assert held == expected


def _edit(workspace_root: Path, name: str, patch: dict[str, Any]) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    refused = edit_listing(workspace, name, patch, batches=BatchStore(workspace))
    assert refused is None, refused


OWN_TEXT = "Printed to order, with a note of its own."


@pytest.fixture
def differing(undecided: Batch, workspace_root: Path) -> str:
    """The second listing, whose price and description aren't the batch's."""
    name = undecided.rows[1].name
    lead = _listing(workspace_root, name)["etsy"]["description"]["lead"]
    description = {"lead": lead, "ref": None, "text": OWN_TEXT}
    _edit(workspace_root, name, {"pricing_plan": SALE_PLAN, "etsy": {"description": description}})
    return name


@pytest.mark.parametrize("by", ["key", "press"])
@pytest.mark.parametrize(
    ("answer", "text", "plan"), [("Use", None, STANDARD_PLAN), ("Keep", OWN_TEXT, SALE_PLAN)]
)
def test_what_is_not_the_batchs_is_asked_one_part_at_a_time(
    page: Page,
    *,
    undecided: Batch,
    differing: str,
    review: str,
    workspace_root: Path,
    by: str,
    answer: str,
    text: str | None,
    plan: str,
) -> None:
    page.goto(f"{review}/{undecided.rows[1].id}")
    on_listing(page, differing)

    def settle(question: Locator) -> None:
        """Twice, as a double press does."""
        if by == "press":
            question.get_by_role("button", name=re.compile(f"^{answer} ")).dblclick()
            return
        for _ in range(2):
            page.keyboard.press({"Use": "1", "Keep": "2"}[answer])

    for part in ("description", "price"):
        looked_at(page)
        question = page.get_by_role("group", name=f"Which {part}?")
        expect(page.get_by_role("group", name=re.compile("^Which"))).to_have_count(1)
        page.keyboard.press("Enter")
        expect(question).to_be_visible()
        settle(question)
        expect(question).to_have_count(0)
    expect(page.get_by_role("button", name="Approve and next")).to_be_visible()
    on_listing(page, differing)
    _in_the_file(page, workspace_root, differing, {"pricing_plan": plan, "text": text})

    # Not at once, where a third press on the question would land.
    page.wait_for_timeout(500)
    page.get_by_role("button", name="Undo").click()
    expect(page.get_by_role("group", name="Which price?")).to_be_visible()
    _in_the_file(page, workspace_root, differing, {"pricing_plan": SALE_PLAN, "text": text})


def test_another_garment_is_kept_or_changed_in_the_full_editor(
    page: Page, undecided: Batch, differing: str, review: str, workspace_root: Path
) -> None:
    profiles = workspace_root / "garment-profiles"
    light = yaml.safe_load((profiles / f"{GARMENT}.yaml").read_text(encoding="utf-8"))
    light["blueprint"] = "Bella+Canvas 3001"
    (profiles / "light-tee.yaml").write_text(yaml.safe_dump(light), encoding="utf-8")
    _edit(workspace_root, differing, {"garment_profile": "light-tee"})
    page.goto(f"{review}/{undecided.rows[1].id}")
    on_listing(page, differing)
    garment = page.get_by_role("group", name="Which garment?")
    expect(garment.get_by_role("link", name="Full editor")).to_be_visible()
    page.wait_for_timeout(500)
    page.keyboard.press("1")
    page.wait_for_timeout(500)
    page.keyboard.press("2")
    price = page.get_by_role("group", name="Which price?")
    expect(price.get_by_role("button")).to_have_count(1)
    expect(price.get_by_role("button")).to_have_accessible_name(re.compile("^Keep Launch sale"))
    page.wait_for_timeout(500)
    price.get_by_role("link", name="Full editor").click()
    expect(page).to_have_url(re.compile(f"/listings/{differing}"))


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_the_question_and_the_note_over_it_are_whole(
    page: Page, undecided: Batch, differing: str, review: str, size: tuple[int, int]
) -> None:
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.goto(f"{review}/{undecided.rows[0].id}")
    on_listing(page, undecided.rows[0].name)
    looked_at(page)
    page.keyboard.press("Enter")
    on_listing(page, differing)
    note = _box(page.get_by_text(f"{named(undecided.rows[0].name)} approved"))
    question = page.get_by_role("group", name="Which description?")
    editor = _box(page.get_by_role("link", name="Full editor", exact=True))
    asked = _box(question)
    assert editor["x"] + editor["width"] < asked["x"]
    assert asked["x"] + asked["width"] <= size[0]
    assert note["y"] + note["height"] <= asked["y"]
    assert question.evaluate(TRUNCATED) == []
    assert page.evaluate(CUT) == []

    # And so is what was kept: in the setup line, and beside its Undo.
    for part in ("description", "price"):
        looked_at(page)
        page.keyboard.press("2")
        expect(page.get_by_role("group", name=f"Which {part}?")).to_have_count(0)
    kept = page.locator("main footer").get_by_text("Launch sale kept")
    expect(kept).to_be_visible()
    assert kept.evaluate(IS_CUT) is False
    assert page.evaluate(CUT) == []


def test_a_part_of_the_setup_shows_its_file_and_opens_where_it_is_chosen(
    page: Page, batch: Batch, review: str
) -> None:
    page.set_viewport_size({"width": 1440, "height": 720})
    name = batch.rows[0].name
    page.goto(f"{review}/{batch.rows[0].id}")
    on_listing(page, name)
    part = page.get_by_role("list", name="Made with").get_by_role("link", name="Description")
    file = page.get_by_text(DESCRIPTION, exact=True)
    expect(file).to_be_hidden()
    part.hover()
    expect(file).to_be_visible()

    part.click()
    expect(page).to_have_url(re.compile(f"/listings/{name}/details"))
    expect(page.get_by_label("Description Body")).to_be_in_viewport()
    page.go_back()
    on_listing(page, name)
    page.mouse.move(0, 0)
    expect(file).to_be_hidden()


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_a_price_that_costs_the_same_and_what_waits_are_told_apart(
    page: Page, undecided: Batch, review: str, workspace_root: Path, size: tuple[int, int]
) -> None:
    own, flagged = undecided.rows[1], undecided.rows[2]
    _edit(workspace_root, own.name, {"price_overrides": {"crimson": {"S": "25.99 USD"}}})
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.goto(f"{review}/{own.id}")
    on_listing(page, own.name)
    question = page.get_by_role("group", name="Which price?")
    prices = "$24.99 to $29.99"
    names = [f"Use Standard tee, {prices}", f"Keep Colour prices, {prices}"]
    for name in names:
        expect(question.get_by_role("button", name=name, exact=True)).to_be_visible()
    assert question.evaluate(TRUNCATED) == []
    assert page.evaluate(CUT) == []

    count = page.get_by_role("button", name="approved", expanded=False)
    before = _box(count), _box(strip(page))

    def waits(words: str) -> None:
        says = count.get_by_text(words, exact=True)
        expect(says).to_be_visible()
        assert says.evaluate(IS_CUT) is False
        assert (_box(count), _box(strip(page))) == before

    waits("1 price to check")
    page.goto(f"{review}/{flagged.id}")
    on_listing(page, flagged.name)
    page.keyboard.press("f")
    waits("1 flagged, 1 to check")
    has_decided(page, review, {flagged.name: "flagged"})
    _edit(workspace_root, undecided.rows[3].name, {"etsy": {"title": ""}})
    page.reload()
    waits("3 need a look")
    page.keyboard.press("f")
    waits("1 to check, 1 not ready")


def _field(page: Page, name: str) -> Locator:
    return page.get_by_role("textbox", name=name, exact=True)


def _heading(page: Page) -> Locator:
    return page.locator("main section h2").first


def test_a_title_and_a_lead_are_written_where_they_stand(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    name = undecided.rows[0].name
    file = workspace_root / "listings" / name / "listing.yaml"
    before = file.read_text(encoding="utf-8")
    etsy = _listing(workspace_root, name)["etsy"]
    title = etsy["title"]
    page.goto(review)
    on_listing(page, name)

    # A press puts the cursor where it is.
    _field(page, "Title").click(position={"x": 160, "y": 18})
    page.keyboard.type("@")
    typed = _field(page, "Title").input_value()
    assert typed.replace("@", "") == title
    assert 3 < typed.index("@") < len(title) - 10
    page.keyboard.press("Escape")
    expect(_heading(page)).to_have_text(title)
    page.wait_for_timeout(300)
    assert file.read_text(encoding="utf-8") == before

    _field(page, "Title").click()
    page.keyboard.press("End")
    page.keyboard.type(", jfk1z Gift")
    page.keyboard.press("Enter")
    expect(page.locator("main section").get_by_title("Saved")).to_have_count(1)
    _field(page, "Lead").fill("A lead of\ntwo lines.")
    page.get_by_role("group", name="The image").click()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    _in_the_file(page, workspace_root, name, {"lead": "A lead of two lines.", "ref": DESCRIPTION})
    assert _listing(workspace_root, name)["etsy"]["title"] != title
    assert _listing(workspace_root, name)["etsy"]["tags"] == etsy["tags"]
    on_listing(page, name)
    assert decided(page, review) == {}


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_nothing_moves_while_a_title_grows(
    page: Page, undecided: Batch, review: str, size: tuple[int, int]
) -> None:
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.goto(review)
    on_listing(page, undecided.rows[0].name)
    looked_at(page)
    boxes = """() => [...document.querySelectorAll('main *')]
        .filter(el => !el.closest('h2, svg') && !el.closest('div:has(> textarea)')
          && !el.closest('main footer > div'))
        .map(el => { const box = el.getBoundingClientRect();
          return [el.tagName, box.x, box.y, box.width, box.height].join(' '); })"""
    title = _field(page, "Title")
    title.fill("One line")
    page.keyboard.press("Enter")
    expect(page.get_by_title("Saved")).to_have_count(1)
    title.click()
    before = page.evaluate(boxes)
    low = _box(title)["height"]
    title.press_sequentially(", and Another Good Part of It" * 4)
    assert _box(title)["height"] > low * 1.4
    # The words under the field, and what they are pushed by, come after.
    assert page.evaluate(boxes) == before
    assert page.evaluate(SCROLLS) == []
    page.keyboard.press("Enter")
    expect(page.get_by_title("Saved")).to_have_count(1)
    images = [_box(page.get_by_role("group", name="The image")), _box(strip(page))]
    page.get_by_role("button", name=re.compile("^Look at")).last.click()
    assert [_box(page.get_by_role("group", name="The image")), _box(strip(page))] == images


def test_going_on_saves_what_was_written_first(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    first, second, third = undecided.rows[:3]
    held: list[Route] = []
    page.goto(review)
    on_listing(page, first.name)
    looked_at(page)
    page.route("**/words", partial(_hold, held))
    _field(page, "Title").fill("Better Shirt")
    page.keyboard.press("Enter")
    page.keyboard.press("j")
    page.wait_for_timeout(500)
    on_listing(page, first.name)
    assert len(held) == 1
    held.pop().continue_()
    on_listing(page, second.name)
    _in_the_file(page, workspace_root, first.name, {"title": "Better Shirt"})

    # Pressed with the field still open, and refused.
    looked_at(page)
    _field(page, "Title").fill("Best Shirt")
    page.get_by_role("button", name="Approve and next").click()
    page.wait_for_timeout(100)
    held.pop().fulfill(status=422, json={"detail": "The file can't be written."})
    expect(page.get_by_role("alert")).to_have_text("Not saved. The file can't be written.")
    expect(_field(page, "Title")).to_have_value("Best Shirt")
    on_listing(page, second.name)
    assert decided(page, review) == {}
    asked: list[str] = []

    def stay(dialog: Dialog) -> None:
        asked.append(dialog.type)
        dialog.dismiss()

    page.once("dialog", stay)
    page.close(run_before_unload=True)
    page.wait_for_timeout(300)
    assert asked == ["beforeunload"]

    page.unroute("**/words")
    page.get_by_role("button", name="Approve and next").click()
    on_listing(page, third.name)
    _in_the_file(page, workspace_root, second.name, {"title": "Best Shirt"})
    has_decided(page, review, {second.name: "approved"})


def test_the_browsers_back_saves_first(
    page: Page, undecided: Batch, review: str, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/batches/{undecided.id}")
    page.get_by_role("link", name="Review 10 listings").click()
    on_listing(page, undecided.rows[0].name)
    _field(page, "Title").fill("Better Shirt")
    page.go_back()
    expect(page).to_have_url(f"{calibrator_server}/batches/{undecided.id}")
    _in_the_file(page, workspace_root, undecided.rows[0].name, {"title": "Better Shirt"})


def _without_a_title(workspace_root: Path, rows: Iterable[BatchRow]) -> None:
    for row in rows:
        etsy = _listing(workspace_root, row.name)["etsy"]
        _edit(workspace_root, row.name, {"etsy": {**etsy, "title": ""}})


def test_a_listing_without_a_title_is_written_and_approved(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    first, second = undecided.rows[:2]
    _without_a_title(workspace_root, (first, second))
    page.goto(review)
    on_listing(page, first.name)
    looked_at(page)
    page.keyboard.press("Enter")
    expect(_field(page, "Title")).to_be_focused()
    page.keyboard.type("Written Here")
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    page.keyboard.press("Enter")
    on_listing(page, second.name)
    looked_at(page)
    expect(page.get_by_role("button", name="Write a title first")).to_be_visible()
    page.get_by_role("button", name="Skip for now").click()
    on_listing(page, undecided.rows[2].name)
    has_decided(page, review, {first.name: "approved"})
    _in_the_file(page, workspace_root, first.name, {"title": "Written Here"})


def test_a_batch_without_titles_is_looked_at_and_skipped_up_to_the_last_screen(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    _without_a_title(workspace_root, undecided.rows)
    page.goto(review)
    for row in undecided.rows:
        on_listing(page, row.name)
        looked_at(page)
        expect(page.get_by_role("button", name="Write a title first")).to_be_visible()
        page.get_by_role("button", name="Skip for now").click()
    expect(page).to_have_url(f"{review}/end")
    expect(page.get_by_role("heading", name="10 can't go to Etsy")).to_be_visible()
    page.goto(review)
    on_listing(page, undecided.rows[0].name)


def test_a_refresh_leaves_the_cursor_and_what_is_typed(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    name = undecided.rows[0].name
    page.goto(review)
    on_listing(page, name)
    title = _field(page, "Title")
    title.fill("Half a thought")
    title.evaluate("it => it.setSelectionRange(4, 6)")
    etsy = _listing(workspace_root, name)["etsy"]
    description = {**etsy["description"], "lead": "Another lead."}
    changed = {**etsy, "title": "From elsewhere", "description": description}
    _edit(workspace_root, name, {"etsy": changed})
    page.evaluate("dispatchEvent(new Event('focus'))")
    expect(_field(page, "Lead")).to_have_value("Another lead.")
    expect(title).to_be_focused()
    expect(title).to_have_value("Half a thought")
    assert title.evaluate("it => [it.selectionStart, it.selectionEnd]") == [4, 6]


def test_tags_are_taken_out_and_added(
    page: Page, undecided: Batch, review: str, workspace_root: Path
) -> None:
    name = undecided.rows[0].name
    before = _listing(workspace_root, name)["etsy"]["tags"]
    page.goto(review)
    on_listing(page, name)
    looked_at(page)
    page.get_by_role("button", name=f"{len(before)} tags").click()
    panel = page.get_by_role("dialog", name="Tags")
    expect(panel).to_contain_text("13 of 13. Take one out to add another.")
    foot = _box(page.locator("main footer"))
    assert _box(panel)["y"] + _box(panel)["height"] == pytest.approx(foot["y"], abs=1)

    # By keyboard, which goes on from tag to tag.
    first = panel.get_by_role("button", name=f"Remove {before[0]}", exact=True)
    first.focus()
    page.keyboard.press("Enter")
    second = panel.get_by_role("button", name=f"Remove {before[1]}", exact=True)
    expect(second).to_be_focused()
    page.keyboard.press("Enter")
    expect(second).to_have_count(0)
    field = panel.get_by_role("textbox", name="Add a tag")
    field.fill(before[2].upper())
    page.keyboard.press("Enter")
    expect(panel.get_by_role("alert")).to_contain_text("is already there")
    field.fill("moon gift")
    page.keyboard.press("Enter")
    expect(field).to_have_value("")
    field.fill("left in the field")
    # The press beside the panel adds that, closes it, and approves nothing.
    page.get_by_role("button", name="Approve and next").click()
    expect(panel).to_have_count(0)
    on_listing(page, name)
    expect(page.get_by_role("button", name="13 tags")).to_be_visible()
    _in_the_file(
        page, workspace_root, name, {"tags": [*before[2:], "moon gift", "left in the field"]}
    )
    assert decided(page, review) == {}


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
    on_listing(page, askew.rows[4].name)
    page.wait_for_function(PICTURES_SHOWN)
    wall = page.get_by_role("region", name="Images")
    left = page.get_by_role("group", name="The image")
    page.keyboard.press("z")
    _settled(page)
    for name in ASKEW:
        tile = wall.get_by_role("button", name=f"Look at {named(name).capitalize()}")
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
            re.compile(named(name).capitalize())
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
    on_listing(page, batch.rows[4].name)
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
    on_listing(page, undecided.rows[0].name)
    looked_at(page)
    left = page.get_by_role("group", name="The image")
    dialog = page.get_by_role("dialog")
    before = decided(page, review)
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
    on_listing(page, undecided.rows[0].name)
    assert decided(page, review) == before


def test_a_video_plays_in_one_place_at_a_time(page, batch: Batch, review: str) -> None:
    """Each one there is keeps one of the six connections a page has."""
    page.goto(f"{review}/{batch.rows[0].id}")
    on_listing(page, batch.rows[0].name)
    looked_at(page)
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
    on_listing(page, batch.rows[1].name)
    expect(clip).to_have_count(0)
    assert page.evaluate("() => window.clips.filter(it => it.src && !it.isConnected).length") == 0
    assert page.evaluate("() => window.clips.length") >= 5


def answer_with(page, change: Callable[[dict[str, Any]], None]) -> None:
    """Has the review's answer come with each of its images put through `change`."""

    def fulfil(route) -> None:
        answer = route.fetch()
        body = answer.json()
        for listing in body["listings"]:
            for image in listing["images"]:
                change(image)
        route.fulfill(response=answer, json=body)

    page.route("**/api/batches/*/review", fulfil)


def test_a_video_every_listing_has_plays_too(page, batch: Batch, review: str) -> None:
    """The server calls one `shared`, as it does the size guide, and not a video."""

    def share(image: dict[str, Any]) -> None:
        if image["kind"] == "video":
            image["kind"] = "shared"

    answer_with(page, share)
    page.goto(f"{review}/{batch.rows[0].id}")
    on_listing(page, batch.rows[0].name)
    looked_at(page)
    page.get_by_role("region", name="Images").get_by_role(
        "button", name=re.compile("clip", re.IGNORECASE)
    ).click()
    expect(page.get_by_role("dialog").locator("video")).to_have_count(1)
    page.wait_for_function(
        "() => { const it = document.querySelector('video'); return it && it.currentTime > 0; }"
    )
    expect(page.get_by_text("Didn't load")).to_have_count(0)


def test_long_names_of_shared_images_leave_room_for_the_rest(
    page, batch: Batch, review: str
) -> None:
    def rename(image: dict[str, Any]) -> None:
        if image["kind"] in ("shared", "video"):
            image.update(kind="shared", label=f"{image['label']} for a shirt with a long name")

    answer_with(page, rename)
    page.goto(f"{review}/{batch.rows[0].id}")
    on_listing(page, batch.rows[0].name)
    images = page.get_by_role("region", name="Images")
    zoom = images.get_by_role("button", name="Zoom all prints").bounding_box()
    heading = images.get_by_role("heading").bounding_box()
    place = images.bounding_box()
    assert zoom["x"] + zoom["width"] <= place["x"] + place["width"] + 8
    assert heading["height"] < 30
