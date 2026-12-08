"""Admin → Notifications' settings over HTTP (push notifications spec, *Settings*): the
``notifications`` section reads its defaults and saves through the settings PATCH."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _save(client: TestClient, changes: dict[str, object]) -> Response:
    revision = client.get("/api/admin/settings").json()["revision"]
    return client.patch("/api/admin/settings", json={"revision": revision, "changes": changes})


def test_every_kind_is_on_with_the_roll_up_at_ten(client: TestClient) -> None:
    notifications = client.get("/api/admin/settings").json()["notifications"]

    assert notifications == {
        "orders": True,
        "follow_ups": True,
        "alerts": True,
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


@pytest.mark.parametrize("time", ["24:00", "7:30", "10:60", "ten"])
def test_a_roll_up_time_that_isnt_24_hour_hh_mm_is_refused(client: TestClient, time: str) -> None:
    refused = _save(client, {"notifications": {"rollup_time": time}})

    assert refused.status_code == 422
    assert "notifications.rollup_time" in refused.json()["field_errors"]
