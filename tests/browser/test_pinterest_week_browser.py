"""The Pinterest page's desktop week on the simulator's seeded week (plan, PR 6; P5): the list,
a drag that swaps two pins, and the panel's Details tab, against the real server and renders."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from tests.support.pinterest import seeded_simulator_options

pytestmark = pytest.mark.browser


@pytest.fixture
def app_options(workspace_root: Path, tmp_path: Path) -> dict[str, Any]:
    return seeded_simulator_options(workspace_root, tmp_path)


def _slot_pins(page, url: str) -> list[str | None]:
    week = page.request.get(f"{url}/api/pinterest/weeks/current").json()
    return [None if slot["pin"] is None else slot["pin"]["id"] for slot in week["slots"]]


def test_the_week_lists_its_slots_swaps_two_by_drag_and_shows_a_pin_s_details(
    page, calibrator_server: str, expect
) -> None:
    page.goto(f"{calibrator_server}/pinterest")

    expect(page.locator(".pad-row")).to_have_count(7)
    expect(
        page.get_by_text("Dec 28 – Jan 3 · Every day, 8 pm ET · 0 of 7 approved")
    ).to_be_visible()
    first, second, *rest = _slot_pins(page, calibrator_server)

    monday = page.get_by_role("button", name="Monday Dec 28:")
    with page.expect_response(lambda r: r.url.endswith("/move")) as moved:
        monday.drag_to(page.get_by_role("button", name="Tuesday Dec 29:"))

    assert moved.value.ok
    assert _slot_pins(page, calibrator_server) == [second, first, *rest]

    page.get_by_role("button", name="Tuesday Dec 29:").click()
    panel = page.get_by_role("complementary")
    expect(panel.get_by_text("To review · Tue Dec 29")).to_be_visible()
    panel.get_by_role("tab", name="Details").click()
    expect(panel.get_by_text("Why this pin")).to_be_visible()
    expect(panel.get_by_role("button", name="Change image")).to_be_visible()
    expect(panel.get_by_role("combobox", name="Board")).to_be_visible()
    expect(panel.get_by_text("Tue Dec 29, 8:00 pm ET")).to_be_visible()
    expect(panel.get_by_role("button", name="Tue Dec 29")).to_have_attribute("aria-pressed", "true")
