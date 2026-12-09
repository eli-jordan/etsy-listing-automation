"""Admin AI providers through the built SPA, real settings API and fixture files (PR 5).

settings.yaml starts in the retired CLI shape, so the page also proves those rows load as
their T3 Code entries and save back in the new shape.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.config.settings import Settings
from etsy_listings.core.workspace.workspace import Workspace

pytestmark = pytest.mark.browser

SOURCE = """\
batch_ai:
  concurrency: 2  # kept through provider edits
ai:
  providers:
    - name: claude
      model: claude-opus-5-5
      effort: high
    - name: codex
      model: gpt-6.1-sol
    - name: grok
      enabled: false
      model: grok-4.4
"""


@pytest.fixture
def expect(browser_type):
    from playwright.sync_api import expect as playwright_expect

    return playwright_expect


def open_settings(page, base: str) -> None:
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{base}/admin")
    page.get_by_role("link", name="Settings settings.yaml").click()


def is_save(response) -> bool:
    return response.url.endswith("/api/admin/settings") and response.request.method == "PATCH"


def test_keyboard_reorder_and_toggles_save_the_ordered_list_and_keep_unlisted_choices(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    path.write_text(SOURCE, encoding="utf-8")
    open_settings(page, calibrator_server)
    expect(page.get_by_role("combobox", name="Claude reasoning")).to_have_value("high")

    with page.expect_response(is_save):
        page.get_by_role("button", name="Move Codex. Use the up and down arrow keys.").press(
            "ArrowUp"
        )
    expect(
        page.get_by_role("button", name="Move Codex. Use the up and down arrow keys.")
    ).to_be_focused()
    providers = Settings.load(path).ai.providers
    assert [(p.name, p.model) for p in providers] == [
        ("codex", "gpt-6.1-sol"),
        ("claudeAgent", "claude-opus-5-5"),
        ("cursor", "grok-4.4"),
    ]
    assert providers[1].options == {"effort": "high"}
    assert "options:" in path.read_text(encoding="utf-8")
    assert "# kept through provider edits" in path.read_text(encoding="utf-8")

    with page.expect_response(is_save):
        page.get_by_role("button", name="Grok is off. Turn it on").click()
    grok = Settings.load(path).ai.providers[2]
    assert (grok.enabled, grok.model) == (True, "grok-4.4")
    expect(page.get_by_role("combobox", name="Grok model")).to_have_value("grok-4.4")
    expect(page.get_by_text("grok-4.4 isn't in this list.", exact=False)).to_be_visible()

    for name in ["Codex is step 1. Turn it off", "Claude is step 1. Turn it off"]:
        with page.expect_response(is_save):
            page.get_by_role("button", name=name).click()
    page.get_by_role("button", name="Grok is step 1. Turn it off").click()
    expect(page.get_by_text("At least one provider stays on")).to_be_visible()
    assert [p.enabled for p in Settings.load(path).ai.providers] == [False, False, True]


def test_yaml_source_refusal_keeps_the_attempt_and_explains_the_correction(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    source = (
        b"ai:\n  providers: [{<<: {name: codex}, model: old}, "
        b"{name: claude, enabled: false}, {name: grok, enabled: false}]\n"
    )
    path.write_bytes(source)
    open_settings(page, calibrator_server)
    model = page.get_by_role("combobox", name="Codex model")
    expect(model).to_have_value("old")
    with page.expect_response(is_save) as refused:
        model.select_option("gpt-6.2-astra")
        model.press("Tab")
    assert refused.value.status == 422
    reason = refused.value.json()["field_errors"]["__root__"]
    assert "Edit this value in the file, then reload Settings." in reason
    expect(page.get_by_role("status").filter(has_text="Edit this value")).to_contain_text(reason)
    expect(model).to_have_value("gpt-6.2-astra")
    assert path.read_bytes() == source
    for width in (1280, 1024):
        page.set_viewport_size({"width": width, "height": 800})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
