"""Admin → Notifications' settings over HTTP (push notifications spec, *Settings*): the
``notifications`` section reads its defaults and saves through the settings PATCH."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from httpx import Response


def _save(client: TestClient, changes: dict[str, object]) -> Response:
    revision = client.get("/api/admin/settings").json()["revision"]
    return client.patch("/api/admin/settings", json=changes, headers={"If-Match": revision})


def test_every_kind_is_on_with_the_roll_up_at_ten(client: TestClient) -> None:
    notifications = client.get("/api/admin/settings").json()["notifications"]

    assert notifications == {
        "orders": True,
        "follow_ups": True,
        "alerts": True,
        "pinterest": True,
        "rollup": True,
        "rollup_time": "10:00",
    }


def test_a_switch_and_the_roll_up_time_save(client: TestClient, workspace_root: Path) -> None:
    saved = _save(client, {"notifications": {"follow_ups": False, "rollup_time": "07:30"}})

    assert saved.status_code == 200, saved.text
    notifications = client.get("/api/admin/settings").json()["notifications"]
    assert (notifications["follow_ups"], notifications["rollup_time"]) == (False, "07:30")
    assert notifications["orders"] is True
    text = (workspace_root / "settings.yaml").read_text(encoding="utf-8")
    assert "follow_ups: false" in text
    assert "orders:" not in text
