"""Admin → Custom designs → Design agent's provider balances over HTTP: the newest
``providers.json`` a design run's ``kie_designs.py order`` wrote, across order and samples runs,
and whether the workspace has a Kie key."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

BALANCES = "/api/admin/settings/provider-balances"


@pytest.fixture
def client(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.delenv("KIE_API_KEY", raising=False)
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _seen(folder: Path, at: str, kittl: int | None, kie: float | None) -> None:
    folder.mkdir(parents=True)
    record = {
        "seen_at": at,
        "kittl": None if kittl is None else {"remaining": kittl, "expires": "2026-12-21T09:00:00Z"},
        "kie": None if kie is None else {"credits": kie},
        "providers": ["kittl", "kie"],
        "reason": "Kittl stays first.",
    }
    (folder / "providers.json").write_bytes(json.dumps(record).encode())


def test_nothing_is_seen_before_any_run(client: TestClient) -> None:
    body = client.get(BALANCES).json()

    assert body == {"seen_at": None, "kittl": None, "kie_credits": None, "kie_key_set": False}


def test_the_newest_record_across_order_and_samples_runs_is_shown(
    client: TestClient, workspace_root: Path
) -> None:
    _seen(
        workspace_root / ".state" / "orders" / "3301" / "runs" / "3301-1",
        "2026-12-03T09:00:00Z",
        500,
        1900,
    )
    samples = workspace_root / "listings" / "take-a-hike" / "samples" / "runs" / "s-take-a-hike-2"
    (workspace_root / "listings" / "take-a-hike").mkdir(parents=True, exist_ok=True)
    _seen(samples, "2026-12-03T11:00:00Z", 412, None)
    broken = workspace_root / ".state" / "orders" / "3302" / "runs" / "3302-1"
    broken.mkdir(parents=True)
    (broken / "providers.json").write_bytes(b"{not json")

    body = client.get(BALANCES).json()

    assert body["seen_at"].startswith("2026-12-03T11:00:00")
    assert body["kittl"]["remaining"] == 412
    assert body["kittl"]["expires"].startswith("2026-12-21T09:00:00")
    assert body["kie_credits"] is None


def test_the_kie_key_is_seen_in_the_workspace_env(client: TestClient, workspace_root: Path) -> None:
    with (workspace_root / ".env").open("ab") as env:
        env.write(b"\nKIE_API_KEY=secret\n")

    assert client.get(BALANCES).json()["kie_key_set"] is True
