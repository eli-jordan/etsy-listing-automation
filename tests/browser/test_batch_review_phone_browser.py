"""Reviewing a batch on a phone: one listing after another with one thumb and one button, which
approves nothing that wasn't on the screen."""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Locator, Page, Request, Route, expect

from etsy_listings.core.batches import Batch

from tests.support.batch_review import seed_review_batch
from tests.support.batch_review_page import decided, has_decided, named
from tests.support.batch_review_phone import (
    DEVICES,
    NEVER_SEEN,
    WATCH,
    Device,
    assert_fits,
    has_home_bar,
    main_button,
    on_listing,
    see_every_image,
    stands_still,
)
from tests.support.browser import centre, drag, eventually, is_phone
from tests.support.builders import edit_listing, listing_file, offline_context
from tests.support.clip_powers import ClipPowers, ask_clip_powers
from tests.support.mobile import swipe
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

CAFE, TILES = "Woman at a cafe", "Man by blue tiles"
WAITS, HELD, ASKS = 3, 4, 9
"""The places of the first listing that waits, the one the walk holds back, and the one with another
price."""
FIRST_TILE = "Look at Folded with hat, Ivory"
APPROVES = re.compile("^Approve")


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    return seed_review_batch(workspace_root)


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {"context_factory": offline_context}


@pytest.fixture
def batch_page(batch: Batch, calibrator_server: str) -> str:
    return f"{calibrator_server}/batches/{batch.id}"


@pytest.fixture
def device(request: pytest.FixtureRequest) -> Device:
    return DEVICES[getattr(request, "param", "390")]


@pytest.fixture
def phone(device: Device, request: pytest.FixtureRequest) -> Iterator[Page]:
    browser = request.getfixturevalue("webkit_browser" if device.webkit else "browser_type")
    context = browser.new_context(**device.context)
    context.set_default_timeout(60_000)
    context.add_init_script(f"({WATCH})()")
    page = context.new_page()
    if device.home_bar:
        has_home_bar(page)
    yield page
    context.close()


@pytest.fixture
def starts(phone: Page) -> list[Any]:
    """The deploys the page has started."""
    asked: list[Any] = []

    def note(request: Request) -> None:
        if request.url.endswith("/api/runs") and request.method == "POST":
            asked.append(request.post_data_json)

    phone.on("request", note)
    return asked


def _box(locator: Locator) -> dict[str, float]:
    box = locator.bounding_box()
    assert box is not None
    return dict(box)


def _sheet(page: Page, name: str | re.Pattern[str] = "") -> Locator:
    return page.get_by_role("dialog", name=name) if name else page.get_by_role("dialog")


def _back_closes_it(page: Page) -> None:
    """A press right after that is meant for what was open, so it doesn't count."""
    page.go_back()
    expect(_sheet(page)).to_have_count(0)
    page.wait_for_function("!history.state?.phoneSheet")
    stands_still(page)


def _at(page: Page, batch_page: str, batch: Batch, place: int) -> str:
    """Opens the listing, by way of the batch's page. Answers the listing's address."""
    page.goto(batch_page)
    page.get_by_role("link", name=re.compile("^Review")).wait_for()
    here = f"{batch_page}/review/{batch.rows[place].id}"
    page.evaluate(
        # The router can't hold back a step to an entry without its `idx`.
        """to => {
          const { idx } = history.state;
          history.pushState({ usr: null, key: 'opened', idx: idx + 1 }, '', to);
          dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        }""",
        here,
    )
    on_listing(page, batch.rows[place].name)
    stands_still(page)
    return here


def _flag_from_the_wall(page: Page, name: str) -> None:
    """Opens the image large, flags it there and closes it by the button."""
    page.get_by_role("button", name=re.compile(f"^Look at {name}")).tap()
    large = _sheet(page, re.compile(f"^{name}"))
    large.get_by_role("button", name="Flag", exact=True).tap()
    expect(large.get_by_role("button", name="Flagged", exact=True)).to_be_visible()
    large.get_by_role("button", name="Done").tap()
    expect(large).to_have_count(0)


def _move_the_print(page: Page, device: Device) -> None:
    """On the image's own page of the editor, by a finger where the browser has one."""
    page.get_by_role("button", name="Adjust position").tap()
    print_box = page.get_by_role("button", name=re.compile("^Design position"))
    print_box.wait_for(state="visible")
    page.wait_for_function("document.getAnimations().every(one => one.playState !== 'running')")
    print_box.scroll_into_view_if_needed()
    if device.webkit:
        drag(page, print_box, 30, 0, steps=8)
    else:
        x, y = centre(print_box)
        swipe(page, (x, y), (x + 30, y))
    page.get_by_role("button", name="Done").click()


def _mend_what_is_flagged(page: Page, device: Device, held: Locator) -> None:
    """From the last screen: one image in the editor, and the other is fine on second look."""
    edited = held.get_by_role("group", name=re.compile(CAFE))
    edited.get_by_role("link", name="Edit this image").tap()
    # A window of 768 px has the review's phone layout and the editor's desktop one.
    is_phones = is_phone(page)
    if is_phones:
        _move_the_print(page, device)
    back = page.get_by_role("button", name="Back to review")
    back.or_(page.get_by_role("link", name="Back to review")).first.click()
    page.wait_for_url("**/review/end")
    held.get_by_role("button", name="Remove flag").first.wait_for()
    if is_phones:
        expect(edited.get_by_text("Image changed")).to_be_visible()
    for _ in range(held.get_by_role("button", name="Remove flag").count()):
        stands_still(page)
        held.get_by_role("button", name="Remove flag").first.tap()
    expect(held.get_by_role("button", name="Remove flag")).to_have_count(0)
    stands_still(page)
    # Its images were all seen, before the editor.
    held.get_by_role("button", name="Approve").tap()


def _hold_back(page: Page) -> None:
    for name in (CAFE, TILES):
        _flag_from_the_wall(page, name)
    stands_still(page)
    main_button(page).filter(has_text="Next").tap()


def _keep_its_price(page: Page) -> None:
    page.get_by_role("button", name=re.compile("^Keep")).tap()
    stands_still(page)
    main_button(page).filter(has_text="Approve and finish").tap()


def _approve(page: Page) -> None:
    main_button(page).filter(has_text="Approve and next").tap()


@pytest.mark.parametrize("device", list(DEVICES), indirect=True)
def test_a_batch_goes_from_its_page_through_the_review_to_the_deploy_page(
    phone: Page,
    device: Device,
    batch: Batch,
    batch_page: str,
    starts: list[Any],
) -> None:
    page, held = phone, batch.rows[HELD]
    decisions = {HELD: _hold_back, ASKS: _keep_its_price}
    page.goto(batch_page)
    page.get_by_role("link", name="Review 7 listings").tap()
    for place, row in enumerate(batch.rows[WAITS:], start=WAITS):
        on_listing(page, row.name)
        assert see_every_image(page, device.home_bar) > 0
        assert page.evaluate(NEVER_SEEN) == []
        decisions.get(place, _approve)(page)

    page.wait_for_url("**/review/end")
    heading = page.get_by_role("heading", level=2)
    expect(heading).to_have_text("9 approved, 1 listing flagged")
    stands_still(page)
    assert_fits(page, device.home_bar)
    _mend_what_is_flagged(page, device, page.get_by_role("article", name=named(held.name)))

    expect(heading).to_have_text("All 10 approved")
    has_decided(page, f"{batch_page}/review", {row.name: "approved" for row in batch.rows})
    # Sooner a press on it may have been meant for the last approval.
    page.wait_for_timeout(1000)
    assert_fits(page, device.home_bar)
    assert starts == []
    main_button(page).filter(has_text="Send 10 drafts to Etsy").tap()
    page.wait_for_url("**/listings/deploy/*")
    page.get_by_role("heading", name="Review batch changes").wait_for()
    assert starts == [{"kind": "plan", "scope": "batch", "batch_id": batch.id, "publish": False}]


def test_scrolling_by_hand_past_images_that_are_on_their_way_doesnt_count(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page, held, is_held = phone, [], True

    def hold(route: Route) -> None:
        if is_held and route.request.resource_type == "image":
            held.append(route)
        else:
            route.fallback()

    page.route("**/api/**", hold)
    page.goto(f"{batch_page}/review/{batch.rows[WAITS].id}")
    main_button(page).wait_for()
    # Thrown to the end at once, and back up before anything has come.
    for start, end in ((640, 100), (640, 60), (640, 60), (200, 700), (200, 760), (200, 760)):
        swipe(page, (200, start), (200, end), steps=3)
        page.wait_for_timeout(250)
    page.wait_for_function("document.querySelector('main [data-page]').scrollTop === 0")
    is_held = False
    for route in held:
        route.continue_()
    stands_still(page)
    expect(main_button(page)).not_to_have_text(APPROVES)
    assert page.evaluate(NEVER_SEEN) != []

    for _ in range(12):
        # The page wants more of an image than `NEVER_SEEN` does, so its button says when to stop.
        if main_button(page).filter(has_text=APPROVES).count():
            break
        swipe(page, (200, 600), (200, 350))
        page.wait_for_timeout(400)
    expect(main_button(page)).to_have_text("Approve and next")
    assert page.evaluate(NEVER_SEEN) == []


SLIDE_STANDS = """() => [...document.querySelectorAll('[data-stage] img')].every(i => i.complete)
  && document.getAnimations().every(one => one.playState !== 'running')"""


def test_images_swiped_through_large_have_been_seen(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    page.get_by_role("button", name=re.compile(", larger$")).tap()
    large = _sheet(page)
    rail = large.get_by_role("group", name="All images").get_by_role("button")
    names = set()
    rail.first.tap()
    expect(rail.first).to_have_attribute("aria-current", "true")
    for left in range(rail.count(), 0, -1):
        name = large.get_attribute("aria-label") or ""
        names.add(name)
        page.wait_for_function(SLIDE_STANDS)
        if left > 1:
            swipe(page, (330, 380), (60, 380), steps=6)
            expect(large).not_to_have_accessible_name(name)
    assert len(names) == rail.count()
    large.get_by_role("button", name="Done").click()
    expect(main_button(page)).to_have_text("Approve and next")


@pytest.mark.parametrize("device", ["390", "sideways", "iphone"], indirect=True)
def test_a_listing_with_one_image_asks_only_for_words_that_do_not_fit(
    phone: Page, device: Device, batch: Batch, batch_page: str, workspace_root: Path
) -> None:
    name = batch.rows[WAITS].name
    media = read_workspace_yaml(listing_file(workspace_root, name))["media"]
    edit_listing(workspace_root, name, media=media[:1])
    _at(phone, batch_page, batch, WAITS)
    fits = device.height > device.width
    expect(main_button(phone)).to_have_text("Approve and next" if fits else "Read the rest")
    assert see_every_image(phone, device.home_bar) == (0 if fits else 1)
    for name in ("Title", "Lead"):
        field = _box(phone.get_by_role("textbox", name=name))
        assert field["y"] >= _box(phone.locator("main header"))["y"]
        assert field["y"] + field["height"] <= _box(phone.locator("main footer"))["y"]
    expect(main_button(phone)).to_have_text("Approve and next")


ON_CANVAS = """canvas => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const { width, height } = canvas.getBoundingClientRect();
  const pixels = { clear: 0, black: 0, lit: 0 };
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 255) pixels.clear += 1;
    else pixels[data[at] + data[at + 1] + data[at + 2] > 60 ? 'lit' : 'black'] += 1;
  }
  return { shown: [width, height], size: [canvas.width, canvas.height], ...pixels };
}"""


def _has_a_frame(place: Locator) -> None:
    """A clip's still is there, and at least half of it is neither clear nor black."""
    still = place.locator("canvas")
    still.wait_for()
    on = still.evaluate(ON_CANVAS)
    assert min(on["shown"]) > 60, f"{on}"
    assert on["lit"] > on["clear"] + on["black"], f"{on}"


RETRY = re.compile("^Retry")


def _rests(place: Locator) -> None:
    """The clip itself is there, paused where its still would be, with nothing to try again."""
    clip = place.locator("video")
    clip.wait_for()
    page = place.page
    page.wait_for_function("clip => clip.readyState >= 2", arg=clip.element_handle())
    assert clip.evaluate("clip => clip.paused && clip.currentTime") == 0.5
    expect(place.locator("canvas")).to_have_count(0)
    expect(page.get_by_role("button", name=RETRY)).to_have_count(0)


def _is_large(large: Locator, powers: ClipPowers) -> None:
    """The clip is open large and plays, over its still where the browser gives one."""
    page, stage = large.page, large.locator("[data-stage]")
    if powers.draws:
        _has_a_frame(stage)
    else:
        expect(stage.locator("canvas")).to_have_count(0)
    clip = stage.locator("video").element_handle()
    page.wait_for_function("clip => clip.readyState >= 2", arg=clip)
    expect(page.get_by_role("button", name=RETRY)).to_have_count(0)
    if powers.loops:
        page.wait_for_function("clip => clip.currentTime > 0.6", arg=clip)


@pytest.fixture(scope="session")
def known_powers() -> dict[bool, ClipPowers]:
    return {}


@pytest.fixture
def clip_powers(
    phone: Page,
    device: Device,
    batch: Batch,
    calibrator_server: str,
    known_powers: dict[bool, ClipPowers],
) -> ClipPowers:
    """Asked once of each browser."""
    if device.webkit not in known_powers:
        clip = f"/api/files/listings/{batch.rows[WAITS].name}/clip.mp4"
        known_powers[device.webkit] = ask_clip_powers(
            phone.context, calibrator_server, clip, webkit=device.webkit
        )
    return known_powers[device.webkit]


@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_a_clip_is_there_on_the_wall_large_and_on_a_card(
    phone: Page, batch: Batch, batch_page: str, clip_powers: ClipPowers
) -> None:
    page = phone
    is_there = _has_a_frame if clip_powers.draws else _rests
    _at(page, batch_page, batch, WAITS)
    tile = page.get_by_role("button", name=re.compile("^Look at .*Clip"))
    tile.scroll_into_view_if_needed()
    is_there(tile)
    tile.tap()
    large = _sheet(page)
    _is_large(large, clip_powers)
    large.get_by_role("button", name=re.compile("^Flag")).tap()
    large.get_by_role("button", name="Done").tap()
    stands_still(page)
    page.goto(f"{batch_page}/review/end")
    is_there(page.get_by_role("article", name=named(batch.rows[WAITS].name)))


FRAMES_COME_LATE = """times => {
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  let missed = 0;
  CanvasRenderingContext2D.prototype.drawImage = function (of, ...where) {
    if (of instanceof HTMLVideoElement && missed++ < times) return;
    draw.call(this, of, ...where);
  };
}"""
"""A clip's frame isn't there the first `times` that a page draws it."""


@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_a_clip_whose_frame_comes_late_shows_it(
    phone: Page, batch: Batch, batch_page: str, clip_powers: ClipPowers
) -> None:
    if not clip_powers.draws:
        pytest.skip("this browser never gives a frame of a paused clip to draw")
    phone.add_init_script(f"({FRAMES_COME_LATE})(3)")
    _at(phone, batch_page, batch, WAITS)
    tile = phone.get_by_role("button", name=re.compile("^Look at .*Clip"))
    tile.scroll_into_view_if_needed()
    _has_a_frame(tile)


@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_a_listing_is_approved_on_a_phone_that_never_draws_its_clip(
    phone: Page, device: Device, batch: Batch, batch_page: str, clip_powers: ClipPowers
) -> None:
    page = phone
    page.add_init_script(f"({FRAMES_COME_LATE})(Infinity)")
    _at(page, batch_page, batch, WAITS)
    tile = page.get_by_role("button", name=re.compile("^Look at .*Clip"))
    tile.scroll_into_view_if_needed()
    _rests(tile)
    tile.tap()
    _is_large(_sheet(page), replace(clip_powers, draws=False))
    _sheet(page).get_by_role("button", name="Done").tap()
    stands_still(page)
    see_every_image(page, device.home_bar)
    expect(main_button(page)).to_have_text("Approve and next")


def _type_a_title_in_the_editor(page: Page) -> None:
    page.get_by_role("link", name="Full editor").tap()
    page.get_by_role("link", name=re.compile("^Listing details")).tap()
    title = page.get_by_role("textbox", name="Title")
    title.tap()
    title.fill("Typed a moment ago")


def _go_back_at_once(page: Page, way: str) -> None:
    page.go_back()
    back = page.get_by_role("button", name="Back to review")
    back.wait_for()
    if way == "Back to review":
        back.tap()
    else:
        page.go_back()


@pytest.mark.parametrize("way", ["Back to review", "the phone's Back"])
@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_what_was_typed_last_in_the_editor_is_saved_and_shows_in_the_review(
    phone: Page, batch: Batch, batch_page: str, workspace_root: Path, way: str
) -> None:
    page = phone
    name = batch.rows[WAITS].name
    here = _at(page, batch_page, batch, WAITS)
    _type_a_title_in_the_editor(page)
    _go_back_at_once(page, way)

    on_listing(page, name)
    assert page.get_by_role("textbox", name="Title").input_value() == "Typed a moment ago"
    expect(page).to_have_url(re.compile(re.escape(here)))
    saved = read_workspace_yaml(listing_file(workspace_root, name))
    assert saved["etsy"]["title"] == "Typed a moment ago"


@pytest.mark.parametrize("way", ["Back to review", "the phone's Back"])
def test_the_editor_stays_until_what_was_typed_last_is_saved(
    phone: Page, batch: Batch, batch_page: str, way: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    held: list[Route] = []

    def hold_saves(route: Route) -> None:
        if route.request.method == "PATCH":
            held.append(route)
        else:
            route.continue_()

    page.route(f"**/api/listings/{batch.rows[WAITS].name}", hold_saves)
    _type_a_title_in_the_editor(page)
    _go_back_at_once(page, way)
    eventually(page, lambda: len(held) == 1, "the save")
    page.wait_for_timeout(300)
    expect(page.get_by_role("button", name="Back to review")).to_be_visible()
    held[0].continue_()
    on_listing(page, batch.rows[WAITS].name)


@pytest.mark.parametrize("closes", ["Done", "beside"])
@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_a_tag_that_cannot_be_added_is_told_before_the_tags_close(
    phone: Page, batch: Batch, batch_page: str, closes: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    page.get_by_role("button", name="13 tags").tap()
    sheet = _sheet(page)
    sheet.get_by_role("button", name=re.compile("^Remove ")).first.tap()
    field = sheet.get_by_role("textbox", name="Add a tag")
    field.tap()
    too_long = "a tag that is longer than Etsy takes"
    field.fill(too_long)

    def close() -> None:
        if closes == "Done":
            sheet.get_by_role("button", name="Done").tap()
        else:
            page.touchscreen.tap(20, 20)

    close()
    expect(sheet.get_by_role("alert")).to_be_in_viewport()
    expect(field).to_have_value(too_long)
    close()
    expect(sheet).to_have_count(0)


def test_a_listing_without_a_title_shows_its_images_once_it_has_one(
    phone: Page, device: Device, batch: Batch, batch_page: str, workspace_root: Path
) -> None:
    page = phone
    waiting = [batch.rows[WAITS], batch.rows[WAITS + 1]]
    for row in waiting:
        etsy = read_workspace_yaml(listing_file(workspace_root, row.name))["etsy"]
        edit_listing(workspace_root, row.name, etsy={**etsy, "title": ""})
    page.goto(f"{batch_page}/review")
    on_listing(page, waiting[0].name)
    stands_still(page)
    main_button(page).filter(has_text="Write a title first").tap()
    title = page.get_by_role("textbox", name="Title")
    expect(title).to_be_focused()
    page.keyboard.type("Written here")
    main_button(page).tap()
    expect(title).not_to_be_focused()
    assert see_every_image(page, device.home_bar) > 0
    assert page.evaluate(NEVER_SEEN) == []
    main_button(page).filter(has_text="Approve and next").tap()
    on_listing(page, waiting[1].name)
    stands_still(page)
    expect(main_button(page)).to_have_text("Write a title first")
    page.get_by_role("button", name="Skip for now").tap()
    on_listing(page, batch.rows[WAITS + 2].name)
    assert waiting[0].name in decided(page, f"{batch_page}/review")


@pytest.mark.parametrize("device", ["390", "iphone"], indirect=True)
def test_back_closes_what_is_open_and_then_leaves_the_review(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page = phone
    here = _at(page, batch_page, batch, WAITS)
    page.get_by_role("button", name=re.compile(r"of 10 approved")).tap()
    _sheet(page).get_by_role("button", name=re.compile("Lake Days")).wait_for()
    _back_closes_it(page)

    page.get_by_role("button", name="13 tags").tap()
    _sheet(page).get_by_text("13 of 13").wait_for()
    _back_closes_it(page)

    page.get_by_role("button", name=re.compile(", larger$")).tap()
    _sheet(page).get_by_role("button", name="Done").wait_for()
    _back_closes_it(page)
    expect(page).to_have_url(here)

    page.get_by_role("group", name="The image").get_by_role("link", name="Edit").tap()
    page.get_by_role("button", name="Back to review").click()
    page.wait_for_url(re.compile(re.escape(here)))
    on_listing(page, batch.rows[WAITS].name)
    stands_still(page)
    page.go_back()
    expect(page).to_have_url(batch_page)


def test_going_to_another_listing_from_the_sheet_keeps_back_on_the_batch(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    page.get_by_role("button", name=re.compile(r"of 10 approved")).tap()
    _sheet(page).get_by_role("button", name=re.compile("Lake Days")).tap()
    page.wait_for_url(f"**/review/{batch.rows[6].id}")
    on_listing(page, batch.rows[6].name)
    stands_still(page)
    page.go_back()
    expect(page).to_have_url(batch_page)


KEYBOARD = """() => {
  const real = visualViewport;
  const fake = new EventTarget();
  Object.assign(fake, { width: real.width, height: innerHeight, offsetTop: 0, offsetLeft: 0,
    pageTop: 0, pageLeft: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true });
  window.keyboardIsUp = height => {
    Object.assign(fake, { height: innerHeight - height });
    fake.dispatchEvent(new Event('resize'));
  };
}"""
"""A keyboard as the page hears of it: Playwright has none."""


@pytest.mark.parametrize("device", ["360", "sideways", "iphone"], indirect=True)
def test_a_title_keeps_its_size_and_its_lines_while_it_is_written(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    title = page.get_by_role("textbox", name="Title")
    read = page.locator("h2").filter(has_text=title.input_value())
    size = "each => getComputedStyle(each).fontSize"
    height = _box(title)["height"]
    title.tap()
    expect(title).to_be_focused()
    assert title.evaluate(size) == read.evaluate(size)
    assert abs(_box(title)["height"] - height) < 2


@pytest.mark.parametrize("device", ["360", "sideways", "iphone"], indirect=True)
def test_a_field_stays_in_view_over_the_keyboard(
    phone: Page, device: Device, batch: Batch, batch_page: str
) -> None:
    page = phone
    page.add_init_script(f"({KEYBOARD})()")
    page.goto(f"{batch_page}/review/{batch.rows[WAITS].id}")
    on_listing(page, batch.rows[WAITS].name)
    stands_still(page)
    lead = page.get_by_role("textbox", name=re.compile("description|lead", re.IGNORECASE))
    lead.scroll_into_view_if_needed()
    lead.tap()
    taken = 200 if device.width > device.height else 336
    expect(lead).to_be_focused()
    page.evaluate("height => keyboardIsUp(height)", taken)
    left = device.height - taken
    page.wait_for_function(
        "left => document.querySelector('main [data-main]').getBoundingClientRect().bottom <= left",
        arg=left,
    )
    # A long lead may go on under the button.
    assert _box(lead)["y"] + 40 <= _box(main_button(page))["y"]
    assert _box(main_button(page))["y"] + _box(main_button(page))["height"] <= left
    # A smaller one makes an iPhone zoom in on the field.
    assert lead.evaluate("each => parseFloat(getComputedStyle(each).fontSize)") >= 16
    page.evaluate("keyboardIsUp(0)")
    assert _box(main_button(page))["y"] > left


def test_a_thumb_that_taps_fast_approves_only_what_it_has_seen(
    phone: Page, batch: Batch, batch_page: str
) -> None:
    page = phone
    _at(page, batch_page, batch, WAITS)
    box = _box(main_button(page))
    x, y = box["x"] + box["width"] * 0.7, box["y"] + box["height"] / 2
    third = batch.rows[WAITS + 2]
    for _ in range(400):
        if page.url.endswith(third.id):
            break
        page.touchscreen.tap(x, y)
        page.wait_for_timeout(60)
    on_listing(page, third.name)
    page.locator("main [aria-label^='Look at']").first.wait_for()
    stands_still(page)
    approved = decided(page, f"{batch_page}/review")
    done = [row.id for row in batch.rows[WAITS:] if row.name in approved]
    assert done, "none of the taps counted"
    seen = page.evaluate("rows => rows.map(row => [...(window.wasSeen[row] ?? [])])", done)
    tiles = page.locator("main [aria-label^='Look at']")
    # But for the first one, which is on the listing's first screen.
    names = {tile.get_attribute("aria-label") for tile in tiles.all()} - {FIRST_TILE}
    assert all(names <= set(each) for each in seen), seen


def test_a_phone_that_is_turned_keeps_what_is_open(
    phone: Page, device: Device, batch: Batch, batch_page: str
) -> None:
    page = phone
    here = _at(page, batch_page, batch, WAITS)
    for opens, inside in (
        (re.compile("of 10 approved"), re.compile("Lake Days")),
        (re.compile(", larger$"), "Done"),
    ):
        page.set_viewport_size({"width": 390, "height": 844})
        page.get_by_role("button", name=opens).tap()
        button = _sheet(page).get_by_role("button", name=inside)
        button.wait_for()
        page.set_viewport_size({"width": 844, "height": 390})
        button.scroll_into_view_if_needed()
        expect(button).to_be_in_viewport()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        _back_closes_it(page)
        assert_fits(page, device.home_bar)
    expect(page).to_have_url(here)


def test_a_refused_approval_says_so_over_the_button(
    phone: Page, device: Device, batch: Batch, batch_page: str
) -> None:
    page, row = phone, batch.rows[WAITS]
    _at(page, batch_page, batch, WAITS)
    see_every_image(page, device.home_bar)
    page.route("**/reviewed", lambda route: route.fulfill(status=500))
    main_button(page).tap()
    on_listing(page, batch.rows[WAITS + 1].name)
    expect(page.get_by_role("alert")).to_contain_text(named(row.name))
    assert_fits(page, device.home_bar)
    assert row.name not in decided(page, f"{batch_page}/review")
