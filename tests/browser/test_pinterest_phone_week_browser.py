"""The Pinterest week on a phone at 390 x 844, on the simulator's seeded week (plan, PR 7; P5): the
list, a handle drag that gives the pins the slots in order, and a pin's page whose picture a
swipe pages through, against the real server and renders."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from tests.support.mobile import swipe
from tests.support.pinterest import seeded_simulator_options

pytestmark = pytest.mark.browser


@pytest.fixture
def app_options(workspace_root: Path, tmp_path: Path) -> dict[str, Any]:
    return seeded_simulator_options(workspace_root, tmp_path)


def _slot_pins(page, url: str) -> list[str | None]:
    week = page.request.get(f"{url}/api/pinterest/weeks/current").json()
    return [None if slot["pin"] is None else slot["pin"]["id"] for slot in week["slots"]]


def _centre(locator) -> tuple[float, float]:
    box = locator.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def _until(done, page, timeout_ms: int = 5000) -> None:
    for _ in range(timeout_ms // 100):
        if done():
            return
        page.wait_for_timeout(100)
    assert done()


def _rows(page):
    return page.get_by_role("list", name="The week's pins").get_by_role("listitem")


def test_the_phone_week_reorders_by_handle_and_pages_through_a_pin_s_page(
    phone_page, calibrator_server: str, expect
) -> None:
    page = phone_page
    assert page.viewport_size == {"width": 390, "height": 844}
    page.goto(f"{calibrator_server}/pinterest")

    expect(_rows(page)).to_have_count(7)
    expect(_rows(page).nth(0).get_by_text(re.compile(r"^Mon \w{3} \d+ · 8 pm$"))).to_be_visible()
    first, second, third, *rest = _slot_pins(page, calibrator_server)

    # Monday's handle dragged until its card's centre is past Wednesday's: it lands third.
    start = _centre(_rows(page).nth(0).get_by_title("Drag to another day"))
    target = _centre(_rows(page).nth(2).get_by_role("button", name=re.compile(r"^Open ")))
    swipe(page, start, (start[0], target[1] + 10), steps=20)
    # One move per slot stepped over (each a swap with its neighbour), then the server holds it.
    _until(lambda: _slot_pins(page, calibrator_server) == [second, third, first, *rest], page)
    # The days stayed in their slots; Monday's card now sits under Wednesday's.
    expect(_rows(page).nth(0).get_by_text(re.compile(r"^Mon \w{3} \d+ · 8 pm$"))).to_be_visible()
    expect(_rows(page).nth(2).get_by_text(re.compile(r"^Wed \w{3} \d+ · 8 pm$"))).to_be_visible()

    _rows(page).nth(1).get_by_role("button", name=re.compile(r"^Open Tue ")).click()
    pin_page = page.get_by_role("dialog", name=re.compile(r"^Tue \w{3} \d+ · 2 of 7$"))
    expect(pin_page).to_be_visible()
    expect(pin_page.get_by_text("Why this pin")).to_be_visible()
    expect(pin_page.get_by_role("button", name="Skip")).to_be_visible()
    expect(pin_page.get_by_role("button", name="More actions")).to_be_visible()

    picture = _centre(pin_page.locator(".pd-pic"))
    swipe(page, (picture[0] + 140, picture[1]), (picture[0] - 140, picture[1]))
    expect(page.get_by_role("dialog", name=re.compile(r"^Wed \w{3} \d+ · 3 of 7$"))).to_be_visible()
