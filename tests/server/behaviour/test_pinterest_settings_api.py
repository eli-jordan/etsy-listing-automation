"""``pinterest.yaml`` over HTTP (technical design, *Configuration: pinterest.yaml*, *Review*'s
settings and occasions routes): defaults with no file, seeding on the first save, and saves
that keep the seller's comments (ADR-0055)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml
from fastapi.testclient import TestClient
from httpx import Response

from etsy_listings.core.config.pinterest import SEEDED_OCCASIONS, Shares
from etsy_listings.core.pinterest.adjust import AutoValues, MixShares, write_auto
from etsy_listings.core.pinterest.scenes import use_scene
from etsy_listings.core.workspace.workspace import Workspace


def test_with_no_file_the_settings_are_the_specs_defaults(
    client: TestClient, workspace_root: Path
) -> None:
    answer = client.get("/api/pinterest/settings")

    assert answer.status_code == 200, answer.text
    settings = answer.json()
    assert settings["revision"] == "absent"
    assert settings["schedule"]["pins_per_week"] == 7
    assert settings["schedule"]["post_at"] == "20:00"
    assert settings["balance"]["shares"] == {"seasonal": 60, "new": 20, "best": 20}
    assert settings["scenes"]["monthly_budget"] == 15
    assert not (workspace_root / "pinterest.yaml").exists()


def _save(client: TestClient, changes: dict[str, object]) -> Response:
    revision = client.get("/api/pinterest/settings").json()["revision"]
    return client.patch("/api/pinterest/settings", json=changes, headers={"If-Match": revision})


def _yaml(root: Path) -> dict[str, Any]:
    loaded = yaml.safe_load((root / "pinterest.yaml").read_bytes())
    assert isinstance(loaded, dict)
    return loaded


def test_the_first_save_writes_the_seeded_occasions_and_the_design_agent(
    client: TestClient, workspace_root: Path
) -> None:
    (workspace_root / "settings.yaml").write_bytes(
        b"custom_designs:\n  design_runs:\n    t3_project: shop-workspace\n"
        b"    provider: claudeAgent\n    model: claude-opus-5-5\n    options:\n"
        b"      effort: medium\n"
    )

    saved = _save(client, {"schedule": {"pins_per_week": 10}})

    assert saved.status_code == 200, saved.text
    assert saved.json()["schedule"]["pins_per_week"] == 10
    assert saved.json()["agent"] == {
        "t3_project": "shop-workspace",
        "provider": "claudeAgent",
        "model": "claude-opus-5-5",
        "options": {"effort": "medium"},
        "timeout_minutes": 60,
    }
    written = _yaml(workspace_root)
    assert written["schedule"]["pins_per_week"] == 10
    assert len(written["occasions"]) == len(SEEDED_OCCASIONS)
    assert written["occasions"][0]["name"] == "New Year's Eve"
    assert written["agent"]["provider"] == "claudeAgent"


def test_a_save_keeps_the_files_comments(client: TestClient, workspace_root: Path) -> None:
    (workspace_root / "pinterest.yaml").write_bytes(
        b"# The shop's Pinterest settings.\n"
        b"schedule:\n"
        b"  pins_per_week: 7  # one a day\n"
        b"  post_at: '20:00'\n"
        b"occasions:\n"
        b"  # Pi Day sells the geek shirts.\n"
        b"  - id: pi-day\n"
        b"    name: Pi Day\n"
        b"    rule: {kind: fixed, month: 3, day: 14}\n"
        b"    lead_days: 21  # three weeks\n"
    )

    saved = _save(client, {"schedule": {"post_at": "12:00"}})

    assert saved.status_code == 200, saved.text
    text = (workspace_root / "pinterest.yaml").read_text(encoding="utf-8")
    assert "# The shop's Pinterest settings." in text
    assert "pins_per_week: 7  # one a day" in text
    assert "# Pi Day sells the geek shirts." in text
    assert "lead_days: 21  # three weeks" in text
    assert _yaml(workspace_root)["schedule"]["post_at"] == "12:00"
    assert [o["id"] for o in _yaml(workspace_root)["occasions"]] == ["pi-day"]


def test_shares_that_dont_total_100_save_nothing(client: TestClient, workspace_root: Path) -> None:
    saved = _save(
        client, {"balance": {"auto": False, "shares": {"seasonal": 70, "new": 20, "best": 20}}}
    )

    assert saved.status_code == 422, saved.text
    assert "total 110%" in saved.json()["field_errors"]["balance.shares"]
    assert not (workspace_root / "pinterest.yaml").exists()


def test_a_save_against_an_old_revision_is_refused(client: TestClient) -> None:
    assert _save(client, {"scenes": {"monthly_budget": 20}}).status_code == 200

    stale = client.patch(
        "/api/pinterest/settings",
        json={"scenes": {"monthly_budget": 10}},
        headers={"If-Match": "absent"},
    )

    assert stale.status_code == 412, stale.text
    assert client.get("/api/pinterest/settings").json()["scenes"]["monthly_budget"] == 20


def test_a_second_pin_at_the_posting_time_saves_nothing(
    client: TestClient, workspace_root: Path
) -> None:
    saved = _save(client, {"schedule": {"post_at": "12:00"}})

    assert saved.status_code == 422, saved.text
    assert "own time" in saved.json()["field_errors"]["schedule.second_pin_at"]
    assert not (workspace_root / "pinterest.yaml").exists()


def test_the_settings_meter_the_month_s_ai_scenes(client: TestClient, workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    now = datetime.now(UTC)
    for _ in range(4):
        use_scene(workspace, now=now)

    scenes = client.get("/api/pinterest/settings").json()["scene_use"]

    assert (scenes["used"], scenes["left"]) == (4, 11)
    assert scenes["month"] == now.astimezone().strftime("%Y-%m")
    assert scenes["renews"].endswith("-01")


def test_the_settings_carry_auto_adjust_s_values_and_reasons(
    client: TestClient, workspace_root: Path
) -> None:
    assert client.get("/api/pinterest/settings").json()["automatic"] is None
    write_auto(
        Workspace.discover(root_override=workspace_root),
        AutoValues(
            at=datetime(2026, 12, 28, 14, tzinfo=UTC),
            clicks=40,
            shares=Shares(seasonal=55, new=25, best=20),
            balance_reason="Seasonal pins earned 2.6× the clicks of new listings in 8 weeks",
            mix=MixShares(app_made=57, scenes=29, videos=14),
            mix_reason="Videos earned 2× the clicks of AI scenes in 8 weeks",
        ),
    )
    _save(client, {"schedule": {"pins_per_week": 14}})

    automatic = client.get("/api/pinterest/settings").json()["automatic"]

    assert automatic["shares"] == {"seasonal": 55, "new": 25, "best": 20}
    assert automatic["balance_reason"].startswith("Seasonal pins earned 2.6×")
    # The mix's shares, as slots of this week's 14 pins.
    assert (automatic["scenes_per_week"], automatic["videos_per_week"]) == (4, 2)
    assert automatic["mix_reason"].startswith("Videos earned")
    assert automatic["at"].startswith("2026-12-28")
