"""Admin → Notifications and the Dashboard's card through the built SPA and the real API.

Wiring only: the desktop's state, a switch and the roll-up time reaching ``settings.yaml``, and
no card outside the Home Screen app. Each push state, turning on and off and the card's
conditions are Vitest's (``NotificationsSection.test.tsx``, ``usePush.test.tsx``,
``TurnOnCard.test.tsx``): a headless browser can't be a Home Screen app or reach Apple.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.workspace.workspace import Workspace

from tests.support.clients import FakeClients

pytestmark = pytest.mark.browser

DESKTOP_STATE = (
    "Notifications go to the installed Listings app. Install it from your browser (the install"
    " icon in Chrome's address bar), or add it to an iPhone's Home Screen, then turn them on"
    " from there."
)


@pytest.fixture
def app_options(fake_clients: FakeClients) -> dict[str, Any]:
    return {"clients": fake_clients.factories()}


def is_save(response) -> bool:
    return response.url.endswith("/api/admin/settings") and response.request.method == "PATCH"


def saved_notifications(workspace_root: Path) -> dict[str, Any]:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    return (yaml.safe_load(path.read_bytes()) or {}).get("notifications", {})


def test_the_desktop_section_saves_a_switch_and_the_roll_up_time_and_shows_no_card(
    page, expect, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/admin")
    page.get_by_role("link", name="Notifications").click()
    section = page.get_by_role("region", name="Notifications")
    expect(section.get_by_text(DESKTOP_STATE)).to_be_visible()
    expect(section.get_by_text("No device has notifications on yet.")).to_be_visible()
    expect(section.get_by_role("button", name="Turn on notifications")).to_have_count(0)

    with page.expect_response(is_save):
        section.get_by_role("switch", name="Follow-ups due").click()
    assert saved_notifications(workspace_root) == {"follow_ups": False}

    time = section.get_by_label("Roll-up time")
    time.fill("07:30")
    with page.expect_response(is_save):
        time.blur()
    assert saved_notifications(workspace_root) == {"follow_ups": False, "rollup_time": "07:30"}

    _assert_no_dashboard_card(page, expect, calibrator_server)


def test_no_card_on_the_phone_dashboard_outside_the_home_screen_app(
    phone_page, expect, calibrator_server: str
) -> None:
    _assert_no_dashboard_card(phone_page, expect, calibrator_server)


def _assert_no_dashboard_card(page, expect, calibrator_server: str) -> None:
    page.goto(calibrator_server)
    expect(page.locator(".stat-row")).to_be_visible()
    expect(page.get_by_role("heading", name="Know when an order needs you")).to_have_count(0)
