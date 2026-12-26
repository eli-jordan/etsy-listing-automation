"""The end of a review: what is held back is fixed on its last screen, and the rest goes on to the
page of today's deploy."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Locator, Page, Request, expect

from etsy_listings.core.batches import Batch

from tests.support.batch_review import seed_review_batch
from tests.support.batch_review_page import decided, has_decided, looked_at, named, on_listing
from tests.support.browser import drag, eventually, slide_to_adjust_position
from tests.support.builders import edit_listing, offline_context

pytestmark = pytest.mark.browser

CAFE, TILES = "Woman at a cafe", "Man by blue tiles"
HELD, ASKS = 4, 9
"""The place of the listing the tests hold back, and of the one with another price."""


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
def starts(page: Page) -> list[Any]:
    """The deploys the page has started."""
    asked: list[Any] = []

    def note(request: Request) -> None:
        if request.url.endswith("/api/runs") and request.method == "POST":
            asked.append(request.post_data_json)

    page.on("request", note)
    return asked


def _button(page: Page, name: str | re.Pattern[str]) -> Locator:
    return page.get_by_role("button", name=name, exact=True)


def _heading(page: Page, says: str) -> None:
    expect(page.get_by_role("heading", level=2)).to_have_text(says)


def _box(locator: Locator) -> dict[str, float]:
    box = locator.bounding_box()
    assert box is not None
    return dict(box)


def _write(page: Page, batch_page: str, row: str, what: str, body: dict[str, Any]) -> None:
    rows = batch_page.replace("/batches/", "/api/batches/") + "/rows"
    assert page.request.put(f"{rows}/{row}/{what}", data=body).ok


def _approve_all_but(page: Page, batch: Batch, batch_page: str, *places: int) -> None:
    for place, row in enumerate(batch.rows):
        _write(page, batch_page, row.id, "reviewed", {"reviewed": place not in places})


def test_a_batch_goes_from_its_page_through_the_review_to_the_deploy_page(
    page: Page, batch: Batch, batch_page: str, starts: list[Any]
) -> None:
    held, asks = batch.rows[HELD], batch.rows[ASKS]
    page.goto(batch_page)
    page.get_by_role("link", name="Review 7 listings").click()
    for row in batch.rows[3:ASKS]:
        on_listing(page, row.name)
        looked_at(page)
        if row is held:
            for name in (CAFE, TILES):
                page.get_by_role("button", name=re.compile(f"^Look at {name}")).click()
                page.keyboard.press("f")
        page.keyboard.press("Enter")
    on_listing(page, asks.name)
    looked_at(page)
    page.keyboard.press("2")
    page.wait_for_timeout(500)
    _button(page, "Approve and finish").dblclick()

    page.wait_for_url("**/review/end")
    _heading(page, "9 approved, 1 listing flagged")
    card = page.get_by_role("article", name=named(held.name))
    edited = card.get_by_role("group", name=re.compile(CAFE))
    before = edited.get_by_role("img").get_attribute("src")
    page.wait_for_timeout(500)
    edited.get_by_role("link", name="Edit this image").click()
    page.get_by_role("switch", name="Adjust position").click()
    print_box = _button(page, re.compile("^Design position"))
    print_box.wait_for(state="visible")
    drag(page, print_box, 14, 0, steps=8)
    page.get_by_role("link", name="Back to review").first.click()

    page.wait_for_url("**/review/end")
    expect(edited.get_by_text("Image changed")).to_be_visible()
    expect(edited.get_by_role("img")).not_to_have_attribute("src", before or "")
    looked_at(page)
    card.get_by_role("button", name="Remove flag").click()
    expect(card.get_by_text("Flag removed")).to_be_visible()
    looked_at(page)
    card.get_by_role("button", name="Approve").click()

    _heading(page, "All 10 approved")
    send = _button(page, "Send 10 drafts to Etsy")
    send.click()
    page.wait_for_timeout(300)
    assert starts == []
    approved = {row.name: "approved" for row in batch.rows}
    has_decided(page, f"{batch_page}/review", approved)
    page.wait_for_timeout(1000)
    send.dblclick()
    page.wait_for_url("**/listings/deploy/*")
    page.get_by_role("heading", name="Review batch changes").wait_for()
    for row in batch.rows:
        expect(page.get_by_text(row.name, exact=True).first).to_be_visible()
    assert starts == [{"kind": "plan", "scope": "batch", "batch_id": batch.id, "publish": False}]


def test_presses_meant_for_the_last_listing_send_nothing(
    page: Page, batch: Batch, batch_page: str, starts: list[Any]
) -> None:
    _approve_all_but(page, batch, batch_page, HELD)
    page.goto(f"{batch_page}/review")
    main = _button(page, "Approve and finish")
    main.wait_for()
    looked_at(page)
    place = _box(main)
    main.dblclick()
    _heading(page, "All 10 approved")
    assert _box(_button(page, "Send 10 drafts to Etsy")) == pytest.approx(place, abs=0.1)

    for _ in range(12):
        page.keyboard.press("Enter")
        page.wait_for_timeout(150)
    expect(page.get_by_text("Enter doesn't send.")).to_be_visible()
    page.keyboard.press("Tab")
    for _ in range(20):
        if page.evaluate("document.activeElement.textContent").startswith("Send"):
            break
        page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    expect(page.get_by_text("Press Space when you're ready.")).to_be_visible()
    expect(page).to_have_url(f"{batch_page}/review/end")
    assert starts == []
    page.keyboard.press("Space")
    page.wait_for_url("**/listings/deploy/*")


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_every_card_can_be_reached_and_the_screen_holds_still(
    page: Page, batch: Batch, batch_page: str, workspace_root: Path, size: tuple[int, int]
) -> None:
    """With each kind of trouble among them, one said at length."""
    width, height = size
    page.set_viewport_size({"width": width, "height": height})
    edit_listing(workspace_root, batch.rows[1].name, media=[])
    edit_listing(workspace_root, batch.rows[2].name, etsy={"title": "Too long " * 20})
    _approve_all_but(page, batch, batch_page, 1, 2, 3, HELD, ASKS)
    _write(page, batch_page, batch.rows[HELD].id, "flags", {"image": "./clip.mp4", "flagged": True})
    page.goto(f"{batch_page}/review/end")
    _heading(
        page, "5 approved, 1 listing flagged, 1 price to check, 2 can't go to Etsy, 1 to approve"
    )
    column = page.locator("div[data-more]")
    expect(column).to_have_count(1)
    room = _box(column)
    cards = page.get_by_role("article")
    expect(cards).to_have_count(5)
    for card in cards.all():
        card.scroll_into_view_if_needed()
        box = _box(card)
        assert box["x"] >= room["x"]
        assert box["x"] + box["width"] <= room["x"] + room["width"]
        assert card.evaluate("""card => [...card.querySelectorAll('a, button')]
            .every(one => one.scrollWidth <= one.clientWidth + 1)""")
    cards.last.get_by_role("link", name="See the listing").scroll_into_view_if_needed()
    expect(page.locator("div[data-more]")).to_have_count(0)
    # The clip a card shows is a still, and plays only once it is large.
    clip = page.get_by_role("article", name=named(batch.rows[HELD].name))
    clip.locator("canvas").wait_for()
    looked_at(page)
    clip.get_by_role("button", name="Clip, larger").click()
    expect(page.get_by_role("dialog").locator("video")).to_have_count(1)
    page.keyboard.press("Escape")
    assert page.evaluate("document.scrollingElement.scrollHeight") <= height
    foot = _box(page.locator("footer"))
    assert foot["y"] + foot["height"] == pytest.approx(height, abs=1)


def test_a_flag_is_taken_off_and_put_back_at_once_and_a_reload_keeps_what_was_done(
    page: Page, batch: Batch, batch_page: str
) -> None:
    held = batch.rows[HELD]
    _approve_all_but(page, batch, batch_page, HELD)
    image = {"image": "woman-at-a-cafe", "flagged": True}
    _write(page, batch_page, held.id, "flags", image)
    page.goto(f"{batch_page}/review/end")
    _button(page, "Remove flag").wait_for()
    looked_at(page)
    _button(page, "Remove flag").dblclick()
    expect(page.get_by_text("Flag removed")).to_be_visible()
    page.wait_for_timeout(500)
    _button(page, "Put the flag back").click()
    _button(page, "Remove flag").wait_for()
    review = f"{batch_page}/review"
    eventually(page, lambda: decided(page, review).get(held.name) == "flagged", "the flag")
    page.wait_for_timeout(500)
    _button(page, "Remove flag").click()
    page.get_by_text("Flag removed").wait_for()
    others = {row.name: "approved" for row in batch.rows if row is not held}
    has_decided(page, review, others)
    page.reload()
    expect(page.get_by_text("Nothing flagged")).to_be_visible()
    _heading(page, "9 approved, 1 to approve")


@pytest.mark.parametrize("size", [(1280, 720), (1440, 900)])
def test_the_mouse_reaches_a_flagged_images_tools_past_the_templates(
    page: Page, batch: Batch, batch_page: str, size: tuple[int, int]
) -> None:
    """The card's button lies over the editor's list of templates."""
    width, height = size
    page.set_viewport_size({"width": width, "height": height})
    _approve_all_but(page, batch, batch_page, HELD)
    image = {"image": "woman-at-a-cafe", "flagged": True}
    _write(page, batch_page, batch.rows[HELD].id, "flags", image)
    page.goto(f"{batch_page}/review/end")
    page.get_by_role("link", name="Edit this image").wait_for()
    looked_at(page)
    page.get_by_role("link", name="Edit this image").click()
    slide_to_adjust_position(page, "woman-at-a-cafe")


def test_tab_goes_through_a_card_from_its_top_to_its_bottom(
    page: Page, batch: Batch, batch_page: str
) -> None:
    """In a card with a question and an image that was just unflagged."""
    asks = batch.rows[ASKS]
    _approve_all_but(page, batch, batch_page, ASKS)
    image = {"image": "woman-at-a-cafe", "flagged": True}
    _write(page, batch_page, asks.id, "flags", image)
    page.goto(f"{batch_page}/review/end")
    card = page.get_by_role("article", name=named(asks.name))
    card.get_by_role("button", name="Remove flag").wait_for()
    looked_at(page)
    card.get_by_role("button", name="Remove flag").press("Space")
    expect(card.get_by_role("button", name="Put the flag back")).to_be_focused()

    card.focus()
    page.keyboard.press("Tab")
    tops = []
    while page.evaluate("document.activeElement.closest('article') !== null"):
        page.keyboard.press("Tab")
        focused = page.locator("article :focus")
        if focused.count():
            box = _box(focused)
            tops.append((round(box["y"]), round(box["x"])))
    assert len(tops) == 5
    assert tops == sorted(tops)


def test_the_batch_pages_buttons_stay_together_while_a_plan_waits(
    page: Page, batch: Batch, batch_page: str
) -> None:
    page.set_viewport_size({"width": 1280, "height": 720})
    _approve_all_but(page, batch, batch_page)
    body = {"kind": "plan", "scope": "batch", "batch_id": batch.id, "publish": False}
    runs = f"{batch_page.split('/batches/')[0]}/api/runs"
    run = page.request.post(runs, data=body).json()["id"]
    eventually(page, lambda: page.request.get(f"{runs}/{run}").json()["finished"], "the plan")
    page.goto(batch_page)
    plan = _button(page, "Plan ready · View changes →")
    plan.wait_for()
    review = page.get_by_role("link", name="Review", exact=True)
    deploy = _button(page, "Deploy approved (10)")
    boxes = [_box(one) for one in (plan, review, deploy)]
    assert len({box["y"] for box in boxes}) == 1
    strip = _box(page.locator(".bc-counts"))
    assert boxes[-1]["x"] + boxes[-1]["width"] > strip["x"] + strip["width"] - 20


def test_the_flagged_chip_opens_the_image(page: Page, batch: Batch, batch_page: str) -> None:
    held = batch.rows[HELD]
    _write(page, batch_page, held.id, "flags", {"image": "man-by-blue-tiles", "flagged": True})
    page.goto(batch_page)
    page.get_by_role("link", name="Flagged").click()
    page.wait_for_url(f"**/review/{held.id}?image=man-by-blue-tiles")
    left = page.get_by_role("group", name="The image")
    expect(left.get_by_role("img", name=re.compile(TILES))).to_be_visible()
    page.go_back()
    expect(page).to_have_url(batch_page)
