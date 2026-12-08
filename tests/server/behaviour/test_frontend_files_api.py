"""The built SPA's files: the web app manifest and Home Screen icons that Vite
copies from public/ are served at the root, so an iPhone can add the app to its
Home Screen; every other path still falls back to index.html."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app as app_module
from etsy_listings.server.api.app import create_app

from tests.support.clients import FakeClients

MANIFEST = b'{"name": "Listings", "display": "standalone"}'
ICON = b"\x89PNG\r\n\x1a\nnot really a png"


@pytest.fixture
def client(
    tmp_path: Path, workspace_root: Path, fake_clients: FakeClients, monkeypatch: pytest.MonkeyPatch
) -> TestClient:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_bytes(b"<html>the app</html>")
    (dist / "simulator.html").write_bytes(b"<html>the simulator</html>")
    (dist / "manifest.webmanifest").write_bytes(MANIFEST)
    (dist / "apple-touch-icon.png").write_bytes(ICON)
    monkeypatch.setattr(app_module, "FRONTEND_DIST", dist)
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=fake_clients.factories()))


def test_the_manifest_is_served_as_a_web_app_manifest(client: TestClient) -> None:
    response = client.get("/manifest.webmanifest")

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/manifest+json"
    assert response.content == MANIFEST


def test_a_home_screen_icon_is_served_as_itself(client: TestClient) -> None:
    response = client.get("/apple-touch-icon.png")

    assert response.headers["content-type"] == "image/png"
    assert response.content == ICON


@pytest.mark.parametrize(
    "path", ["/", "/orders/1234", "/simulator.html", "/index.html", "/icons/a.png"]
)
def test_anything_else_is_the_app(client: TestClient, path: str) -> None:
    response = client.get(path)

    assert response.status_code == 200
    assert response.content == b"<html>the app</html>"


def test_an_unknown_api_path_is_still_a_404(client: TestClient) -> None:
    assert client.get("/api/nothing-here").status_code == 404
