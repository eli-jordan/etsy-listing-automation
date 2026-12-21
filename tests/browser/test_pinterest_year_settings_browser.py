"""This Year and Settings through the built SPA, the real API and a fixture workspace (plan,
PR 8): an occasion and a schedule change saved to ``pinterest.yaml`` and read back after a
reload. The forms' rules are Vitest's (``Year.test.tsx``, ``Settings.test.tsx``); the routes'
are ``tests/server/behaviour/test_pinterest_occasions_api.py``'s."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

pytestmark = pytest.mark.browser


def is_write(path: str, method: str):
    return lambda response: path in response.url and response.request.method == method


def test_an_occasion_and_a_schedule_change_save_and_survive_a_reload(
    page, expect, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/pinterest/year")
    page.get_by_role("button", name="Add occasion").click()
    form = page.get_by_role("dialog", name="Add occasion")
    form.get_by_role("textbox", name="Name").fill("Pi Day")
    form.get_by_role("combobox", name="Month").select_option("March")
    form.get_by_role("spinbutton", name="Day").fill("14")
    with page.expect_response(is_write("/api/pinterest/occasions/pi-day", "PUT")):
        form.get_by_role("button", name="Add").click()

    page.goto(f"{calibrator_server}/pinterest/settings")
    with page.expect_response(is_write("/api/pinterest/settings", "PATCH")):
        page.get_by_role("combobox", name="Post at").select_option("12:00 pm ET")

    page.reload()
    expect(page.get_by_role("combobox", name="Post at")).to_have_value("12:00")
    page.get_by_role("tab", name="This Year").click()
    pi_day = page.get_by_role("listitem").filter(has_text="Pi Day")
    expect(pi_day).to_contain_text("Mar 14 · 30 days' lead")

    saved = yaml.safe_load((workspace_root / "pinterest.yaml").read_text(encoding="utf-8"))
    assert saved["schedule"]["post_at"] == "12:00"
    assert saved["schedule"]["second_pin_at"] == "20:00"
    assert any(o["id"] == "pi-day" for o in saved["occasions"])
