"""A custom listing through the listings API: its issues reach the editor on
the ``customisation`` tab, and its ``kind`` and ``custom:`` block come back
with the listing (customizable designs plan, PR 1)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import copy_listing
from tests.support.clients import FakeClients

CUSTOM: dict[str, Any] = {
    "brief": "A woodcut badge of the {subject}.",
    "style_reference": "custom/western-badge.webp",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
    "proof_mockup": {"template": "flat-lay-01"},
}


def _client(workspace_root: Path, fake_clients: FakeClients) -> TestClient:
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=fake_clients.factories()))


def _customisation_issues(client: TestClient) -> list[dict[str, Any]]:
    response = client.get("/api/listings/pet-badge")
    assert response.status_code == 200
    body = response.json()
    assert body["kind"] == "custom"
    assert body["custom"]["questions"][0]["fills"] == "subject"
    return [issue for issue in body["issues"] if issue["tab"] == "customisation"]


def test_a_missing_style_reference_is_a_customisation_issue(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)

    issues = _customisation_issues(_client(workspace_root, fake_clients))

    assert [(issue["where"], issue["severity"]) for issue in issues] == [
        ("Customisation › Style reference", "block")
    ]


def test_a_style_reference_in_the_workspace_satisfies_the_check(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)
    reference = workspace_root / "custom" / "western-badge.webp"
    reference.parent.mkdir()
    reference.write_bytes(b"an image")

    assert _customisation_issues(_client(workspace_root, fake_clients)) == []
