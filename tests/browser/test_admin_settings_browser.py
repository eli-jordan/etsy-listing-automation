"""Admin Settings through the built SPA, real API and fixture files (PR 4).

Wiring only: what the page reads from ``settings.yaml`` and what its
completed edits write there. The save queue's ordering, retry and conflict
rules are Vitest's (``useSaveQueue.test.ts``, ``SettingsPanel.test.tsx``);
revisions and conflicts over HTTP are
``tests/server/behaviour/test_workspace_settings_api.py``'s.
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.config.settings import Settings
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.clients import FakeClients

pytestmark = pytest.mark.browser


@pytest.fixture
def expect(browser_type):
    from playwright.sync_api import expect as playwright_expect

    return playwright_expect


@pytest.fixture
def app_options(fake_clients: FakeClients) -> dict[str, Any]:
    """Serve the app with in-memory Etsy and Printify clients."""
    return {"clients": fake_clients.factories()}


def capture(page, theme: str, state: str) -> None:
    if directory := os.environ.get("ADMIN_SETTINGS_SCREENSHOT_DIR"):
        target = Path(directory)
        target.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(target / f"app-{state}-{theme}.png"))


def open_settings(page, base: str, theme: str) -> None:
    page.set_viewport_size({"width": 1280, "height": 800})
    page.emulate_media(color_scheme=theme)
    page.goto(f"{base}/admin")
    page.get_by_role("link", name="Settings settings.yaml").click()


def is_save(response) -> bool:
    return response.url.endswith("/api/admin/settings") and response.request.method == "PATCH"


def test_reviewed_market_values_load_without_rewriting_relative_weights(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    source = (
        b"batch_ai:\n  concurrency: 2\nmarket_seo:\n  weights:\n"
        b"    reviews: 0.3\n    favourites_per_day: 0.35\n    search_rank: 0.2\n"
        b"    views_per_day: 0.1\n    shop_sales: 0.05\n    shop_rating: 0\n"
    )
    path.write_bytes(source)
    open_settings(page, calibrator_server, theme)
    expect(page.get_by_role("slider", name="Listings drafted at once")).to_have_value("2")
    expect(page.locator(".sp-legend__pct")).to_have_text(
        ["30%", "35%", "20%", "10%", "5%", "Not counted"]
    )
    assert path.read_bytes() == source
    capture(page, theme, "market")
    page.get_by_role("heading", name="Batch AI").scroll_into_view_if_needed()
    capture(page, theme, "batch")


def test_keyboard_edits_and_reset_persist_only_completed_changes(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    open_settings(page, calibrator_server, theme)
    slider = page.get_by_role("slider", name="Listings drafted at once")
    expect(slider).to_have_value("1")
    assert not path.exists()
    capture(page, theme, "defaults")
    with page.expect_response(is_save) as saved:
        slider.press("ArrowRight")
    assert saved.value.json()["concurrency"] == 2
    divider = page.get_by_role("separator", name="Between Reviews and Favourites per day")
    divider.focus()
    with page.expect_response(is_save):
        divider.press("Shift+ArrowRight")
    weights = Settings.load(path).market_seo.weights
    assert (weights.reviews, weights.favourites_per_day, weights.search_rank) == (35, 25, 20)
    expect(divider).to_be_focused()
    capture(page, theme, "keyboard")
    with page.expect_response(is_save):
        page.get_by_role("button", name="Reset to defaults").click()
    expect(page.get_by_role("button", name="Reset to defaults")).to_be_disabled()
    assert Settings.load(path).market_seo.weights.reviews == 30
    assert Settings.load(path).batch_ai.concurrency == 2
    capture(page, theme, "reset")


def test_relative_zero_shares_are_display_only_until_a_completed_pointer_edit(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    source = (
        b"# seller weights\nmarket_seo:\n  weights:\n    reviews: 0.3\n"
        b"    favourites_per_day: 0\n    search_rank: 0\n    views_per_day: 0.6\n"
        b"    shop_sales: 0.05\n    shop_rating: 0.05\n"
    )
    path.write_bytes(source)
    open_settings(page, calibrator_server, theme)
    expect(page.get_by_role("heading", name="Market SEO scoring")).to_be_visible()
    assert path.read_bytes() == source
    capture(page, theme, "zero")
    # AI providers sit above this panel; a pointer only reaches what is on screen.
    page.locator(".sp-weights").scroll_into_view_if_needed()
    bar = page.locator(".sp-weights").bounding_box()
    assert bar is not None
    x = bar["x"] + bar["width"] * 0.3
    y = bar["y"] + bar["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - bar["width"] * 0.1, y)
    assert path.read_bytes() == source
    with page.expect_response(is_save):
        page.mouse.up()
    weights = Settings.load(path).market_seo.weights
    assert (weights.reviews, weights.favourites_per_day, weights.search_rank) == (20, 10, 0)
    assert path.read_bytes().startswith(b"# seller weights\n")
    assert sum(weights.model_dump().values()) == 100
    capture(page, theme, "pointer")


def test_raising_the_step_raises_the_run_limit_in_the_same_save(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    """ADR-0057 through the built page: the floor, the raise and one write."""
    path = Workspace.discover(root_override=workspace_root).settings_file()
    open_settings(page, calibrator_server, theme)
    section = page.get_by_role("region", name="AI time limits")
    step = section.get_by_role("slider", name="Per step")
    run = section.get_by_role("slider", name="Whole run")
    expect(step).to_have_value("5")
    expect(run).to_have_value("20")
    expect(run).to_have_attribute("min", "15")
    section.evaluate("node => node.scrollIntoView({block: 'start'})")
    capture(page, theme, "limits")

    with page.expect_response(is_save) as saved:
        step.fill("10")
        step.blur()
    assert saved.value.ok

    expect(run).to_have_value("30")
    expect(run).to_have_attribute("min", "30")
    expect(section.get_by_role("status")).to_contain_text(
        "Run limit increased from 20 to 30 minutes to allow 3 providers × 10 minutes."
    )
    limits = Settings.load(path).ai
    assert (limits.step_limit_minutes, limits.run_limit_minutes) == (10, 30)
    section.evaluate("node => node.scrollIntoView({block: 'start'})")
    capture(page, theme, "raised")


def test_saving_narrower_template_limits_blocks_an_out_of_range_listing(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    """Template positions PR 5: Template rendering's sliders stay a draft,
    the confirmation names the listing the new limits block, Save writes
    only the changed leaf, and the editor then reports the position."""
    from etsy_listings.core.render.positions import Pose, compose

    from tests.support.builders import FIXTURE_LISTING, edit_listing

    workspace = Workspace.discover(root_override=workspace_root)
    box = compose(template_state(workspace, "flat-lay-01").require().bounding_box, Pose(scale=1.08))
    edit_listing(
        workspace_root,
        template_positions={"flat-lay-01": {"bounding_box": [p.model_dump() for p in box]}},
    )
    open_settings(page, calibrator_server, theme)
    page.get_by_role("link", name="Template rendering").click()
    expect(page.get_by_role("region", name="Template positions")).to_be_visible()
    capture(page, theme, "template-rendering")

    largest = page.get_by_role("slider", name="Largest")
    largest.focus()
    for _ in range(2):  # 110% -> 100%, one 5% step each
        largest.press("ArrowLeft")
    largest.blur()
    expect(page.get_by_text("100%", exact=True)).to_be_visible()
    assert not workspace.settings_file().exists()

    page.get_by_role("button", name="Review and save…").click()
    dialog = page.get_by_role("dialog", name="Save new limits?")
    expect(dialog).to_contain_text("Largest: 110% → 100%")
    expect(dialog).to_contain_text(f"{FIXTURE_LISTING}; they will block deploying until edited")
    capture(page, theme, "template-rendering-confirm")
    with page.expect_response(is_save):
        dialog.get_by_role("button", name="Save", exact=True).click()
    expect(dialog).to_be_hidden()
    expect(page.get_by_role("button", name="Review and save…")).to_be_disabled()
    assert workspace.settings_file().read_text() == "template_positions:\n  scale:\n    max: 1\n"
    assert Settings.load(workspace.settings_file()).template_positions.scale.max == 1.0

    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    expect(page.locator(".issues")).to_contain_text(
        "template_positions.flat-lay-01 scales the design to 1.08; the limit is 0.80–1.00"
    )


def test_widening_template_limits_names_the_marigold_template_to_refit(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    """Template positions PR 7b: a widened draft's confirmation names the
    positioned Marigold template whose evidence must grow, and reads
    "Refit 1 Marigold template?" / "Save and refit"."""
    from etsy_listings.core.render.positions import Pose, compose

    from tests.support.builders import edit_listing
    from tests.support.marigold import covered_small_print

    workspace = covered_small_print(workspace_root)
    box = compose(template_state(workspace, "tee").require().bounding_box, Pose(rotation=5))
    edit_listing(
        workspace_root,
        media=[{"template": "tee"}],
        template_positions={"tee": {"bounding_box": [p.model_dump() for p in box]}},
    )
    open_settings(page, calibrator_server, theme)
    page.get_by_role("link", name="Template rendering").click()
    tilt = page.get_by_role("slider", name="Tilt")
    tilt.focus()
    for _ in range(5):  # 15° -> 20°
        tilt.press("ArrowRight")
    tilt.blur()

    page.get_by_role("button", name="Review and save…").click()
    dialog = page.get_by_role("dialog", name="Refit 1 Marigold template?")
    expect(dialog).to_contain_text("Tilt: 15° → 20°")
    expect(dialog).to_contain_text("tee needs its preparation extended")
    expect(dialog.get_by_role("button", name="Save and refit")).to_be_enabled()
    capture(page, theme, "template-rendering-refit")


def test_the_custom_designs_section_saves_the_order_policy_and_the_kittl_reserve(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    """Through the built page: an Orders value and the Design agent's Kittl reserve land in
    ``settings.yaml``, and the balances the last design run recorded are shown."""
    path = Workspace.discover(root_override=workspace_root).settings_file()
    run = workspace_root / ".state" / "orders" / "3301" / "runs" / "3301-1"
    run.mkdir(parents=True)
    seen = {
        "seen_at": "2026-12-03T10:00:00+00:00",
        "kittl": {
            "remaining": 412,
            "expires": (datetime.now(UTC) + timedelta(days=18)).isoformat(),
        },
        "kie": {"credits": 1840},
        "providers": ["kittl", "kie"],
        "reason": "Kittl stays first.",
    }
    (run / "providers.json").write_bytes(json.dumps(seen).encode())
    open_settings(page, calibrator_server, theme)
    page.get_by_role("link", name="Custom designs").click()
    panel = page.get_by_role("region", name="Custom designs")
    expect(panel).to_contain_text("Buyer messages are set on each custom listing.")
    expect(panel).to_contain_text("3 to 7 business days")
    capture(page, theme, "custom-designs")

    reply = panel.get_by_role("textbox", name="Reply within, hours")
    with page.expect_response(is_save) as saved:
        reply.fill("12")
        reply.blur()
    assert saved.value.ok
    assert Settings.load(path).custom_designs.reply_within_hours == 12
    expect(panel).to_contain_text("After 12 hours, no reply")

    panel.get_by_role("tab", name="Design agent").click()
    # Kittl first by default, keeping 10 credits a day for the seller's own Kittl work.
    expect(panel.get_by_role("radio", name="Kittl, then Kie")).to_be_checked()
    kittl = panel.get_by_role("group", name="Kittl")
    expect(kittl).to_contain_text("412 credits left")
    expect(kittl).to_contain_text("seen in the last run")
    expect(panel.get_by_role("group", name="Kie")).to_contain_text("1,840 credits left")
    expect(panel.get_by_role("textbox", name="Spend per run, US dollars")).to_have_value("0.60")
    capture(page, theme, "custom-designs-agent")
    reserve = panel.get_by_role("textbox", name="Kittl credits kept a day")
    expect(reserve).to_have_value("10")
    with page.expect_response(is_save) as saved:
        reserve.fill("4")
        reserve.blur()
    assert saved.value.ok
    assert Settings.load(path).custom_designs.kittl_reserve_per_day == 4


def test_the_custom_designs_section_fits_a_phone(
    phone_page, expect, calibrator_server: str
) -> None:
    """Upright, the tabs and the cards fit the width: nothing scrolls sideways."""
    phone_page.goto(f"{calibrator_server}/admin?section=custom")
    panel = phone_page.get_by_role("region", name="Custom designs")
    expect(panel.get_by_role("textbox", name="Reply within, hours")).to_be_visible()
    panel.get_by_role("tab", name="Design agent").click()
    expect(panel.get_by_role("radio", name="Kie only")).to_be_visible()
    widths = phone_page.evaluate(
        "() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]"
    )
    assert widths[0] <= widths[1]


def test_the_custom_designs_panel_sets_up_the_t3_project(
    page,
    expect,
    calibrator_server: str,
    workspace_root: Path,
    theme: str,
) -> None:
    """On the Design agent tab: what the design runs' T3 project lacks, then Set up writes the
    skill link, the note on how runs find the repo and ``.claude/settings.json``'s env. The fake
    host has no ``t3``, which Set up can't fix, so that one gap stays."""
    open_settings(page, calibrator_server, theme)
    page.get_by_role("link", name="Custom designs").click()
    page.get_by_role("tab", name="Design agent").click()
    setup = page.get_by_role("region", name="T3 project")
    expect(setup).to_contain_text("AGENTS.md doesn't explain how design runs find the repo.")
    capture(page, theme, "t3-project-missing")

    setup.get_by_role("button", name="Set up").click()

    expect(setup.get_by_role("button", name="Set up")).to_have_count(0)
    expect(setup.get_by_role("listitem")).to_have_text(["The app can't find t3."])
    assert (workspace_root / ".claude" / "skills" / "custom-order-design" / "SKILL.md").is_file()
    assert "Each run's brief names REPO" in (workspace_root / "AGENTS.md").read_text(
        encoding="utf-8"
    )
    # settings.json is only written when the host has a command folder to put on PATH.
    settings = workspace_root / ".claude" / "settings.json"
    env = json.loads(settings.read_bytes())["env"] if settings.is_file() else {}
    assert "ETSY_LISTINGS_SERVER" not in env
    capture(page, theme, "t3-project-set-up")
