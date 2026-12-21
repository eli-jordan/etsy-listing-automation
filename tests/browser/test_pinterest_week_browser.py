"""The Pinterest page's desktop week on the simulator's seeded week (plan, PR 6; P5): the list,
a drag that swaps two pins, and the panel's Details tab, against the real server and renders."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support.builders import set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.listings import applied
from tests.support.pinterest import SynchronousPinRenders

pytestmark = pytest.mark.browser

SHOP_ID = 67961328
HIKE = 4630158848
MOCKUP = ".cache/renders/take-a-hike/flat-lay-01/moss.png"


@pytest.fixture
def app_options(workspace_root: Path, tmp_path: Path) -> dict[str, Any]:
    """The simulator with its seeded pin week (technical design, *Simulator and tests*)."""
    set_etsy_shop_id(workspace_root, SHOP_ID)
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    mockup = workspace_root / MOCKUP
    mockup.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (2048, 2048), (90, 110, 60)).save(mockup)
    page = tmp_path / "simulator.html"
    page.write_bytes(b"<!doctype html>")
    return {
        "clients": FakeClients(cli_host=ScriptedCliHost(installed={})).factories(),
        "simulator": SimulatorMode(base_url="http://localhost:8100", page=page, seed_pin_week=True),
        "pin_renders": SynchronousPinRenders(workspace),
    }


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
