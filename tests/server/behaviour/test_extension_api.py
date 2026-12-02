"""The Chrome extension's API, ``/api/extension`` (technical design, *Chrome extension*;
extension-updates.md; plan PR 14). The extension reports what it sees on Etsy Messages and
the app applies it through the transition table; nothing here sends on Etsy.

The built extension's folder is a temp dir: tests never read the seller's install."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import edit_listing
from tests.support.clients import FakeClients

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
BUILD = "1db59937-20261202200230"
"""``scripts/build_extension.py``'s stamp: ``<commit>[-dirty]-<UTC stamp>``."""
EXTENSION_ID = "gldimlijihppolajjcnaokplbapnimfj"
"""Pinned by the manifest's ``key`` (the skeleton's README)."""
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": [PHOTO], "proofs": [{"model": "nano-banana-2.1"}]},
    )
    return Workspace.discover(root_override=workspace_root)


def _built(folder: Path, version: str = BUILD) -> Path:
    """The install folder as the build leaves it: the manifest stamped, and ``build.json``."""
    folder.mkdir(parents=True, exist_ok=True)
    manifest = {"manifest_version": 3, "version": "0.0.1", "version_name": version}
    (folder / "manifest.json").write_bytes(json.dumps(manifest).encode())
    (folder / "build.json").write_bytes(json.dumps({"version": version}).encode())
    return folder


@pytest.fixture
def extension_dir(tmp_path: Path) -> Path:
    return _built(tmp_path / "browser-extension" / "chrome")


@pytest.fixture
def client(workspace: Workspace, extension_dir: Path) -> TestClient:
    app = create_app(workspace, clients=FakeClients().factories(), extension_dir=extension_dir)
    return TestClient(app, headers={"X-Extension-Version": BUILD})


def test_the_version_is_the_built_extensions_not_the_apps(
    client: TestClient, extension_dir: Path
) -> None:
    assert client.get("/api/extension/version").json() == {"version": BUILD}

    _built(extension_dir, "8ca9eb41-dirty-20261203090000")

    assert client.get("/api/extension/version").json() == {
        "version": "8ca9eb41-dirty-20261203090000"
    }


def test_the_version_falls_back_to_build_json_and_is_null_before_any_build(
    workspace: Workspace, tmp_path: Path
) -> None:
    folder = _built(tmp_path / "half")
    (folder / "manifest.json").unlink()
    missing = tmp_path / "never-built"

    half = TestClient(create_app(workspace, extension_dir=folder))
    none = TestClient(create_app(workspace, extension_dir=missing))

    assert half.get("/api/extension/version").json() == {"version": BUILD}
    assert none.get("/api/extension/version").json() == {"version": None}


def _health(**report: object) -> dict[str, object]:
    return {"page": "conversation", "messages": 3, "conversations": None, **report}


def test_a_request_from_another_build_is_refused_with_409(client: TestClient) -> None:
    """extension-updates.md, *No silent drift*: the extension reloads itself on a 409."""
    stale = client.post(
        "/api/extension/health",
        json=_health(),
        headers={"X-Extension-Version": "0443f52e-20261201080000"},
    )
    unstamped = TestClient(client.app).post("/api/extension/health", json=_health())

    assert stale.status_code == 409
    assert stale.json()["detail"] == {
        "message": "Extension out of date, reloading",
        "expected": BUILD,
        "got": "0443f52e-20261201080000",
    }
    assert unstamped.status_code == 409
    assert client.post("/api/extension/health", json=_health()).status_code == 200


def test_the_version_is_asked_without_the_header(client: TestClient) -> None:
    """The extension learns the version to reload to from this one call."""
    assert TestClient(client.app).get("/api/extension/version").status_code == 200


def test_the_pinned_extensions_origin_is_allowed_and_others_are_not(client: TestClient) -> None:
    def preflight(origin: str) -> dict[str, str]:
        return dict(
            client.options(
                "/api/extension/messages",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type,x-extension-version",
                },
            ).headers
        )

    allowed = preflight(f"chrome-extension://{EXTENSION_ID}")
    other = preflight("chrome-extension://aaaabbbbccccddddeeeeffffgggghhhh")

    assert allowed["access-control-allow-origin"] == f"chrome-extension://{EXTENSION_ID}"
    assert "x-extension-version" in allowed["access-control-allow-headers"].lower()
    assert "access-control-allow-origin" not in other


def test_a_capture_that_found_nothing_raises_an_alert(
    client: TestClient, workspace: Workspace
) -> None:
    """technical design, *Chrome extension*: zero messages captured, or an empty inbox, so a
    markup change cannot break capture silently (design.md)."""
    fine = client.post("/api/extension/health", json=_health()).json()
    empty = client.post("/api/extension/health", json=_health(messages=0)).json()
    inbox = client.post(
        "/api/extension/health", json=_health(page="inbox", messages=0, conversations=0)
    ).json()

    assert fine["alert"] is None
    assert "found no messages" in empty["alert"]
    assert "showed no conversations" in inbox["alert"]
    saved = json.loads((workspace.root / ".state" / "extension-health.json").read_bytes())
    assert saved["alert"] == inbox["alert"]
    assert saved["version"] == BUILD
