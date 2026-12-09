"""The listings API's design map: a malformed map is a field error that writes nothing, and a
light/dark pair, empty or partial, survives a reload. Competing writes are
``test_listing_operations.py``'s ``TestCompetingWrites``."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

NAME = "take-a-hike"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return TestClient(create_app(workspace))


def _listing(workspace: Workspace, name: str = NAME) -> dict[str, Any]:
    loaded: dict[str, Any] = yaml.safe_load(
        workspace.listing_file(name).read_text(encoding="utf-8")
    )
    return loaded


class TestDesignMap:
    def test_a_malformed_map_is_a_field_error_and_writes_nothing(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        before = _listing(workspace)
        body = client.patch(
            f"/api/listings/{NAME}",
            json={"design": {"default": "designs/a.png", "on-dark": "designs/b.png"}},
        ).json()

        assert "default cannot be combined" in body["field_errors"]["design"]
        assert _listing(workspace) == before

    def test_an_empty_light_dark_pair_survives_a_reload(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        """Acceptance 3: the mode with no files chosen yet is recorded by its
        two ``null`` keys, and a GET hands them back as they were written."""
        pair = {"on-light": None, "on-dark": None}

        body = client.patch(f"/api/listings/{NAME}", json={"design": pair}).json()

        assert body["field_errors"] == {}
        assert _listing(workspace)["design"] == pair
        assert client.get(f"/api/listings/{NAME}").json()["design"] == pair

    def test_a_partial_pair_survives_a_reload(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        pair = {"on-light": None, "on-dark": "designs/take-a-hike.png"}

        client.patch(f"/api/listings/{NAME}", json={"design": pair})

        assert client.get(f"/api/listings/{NAME}").json()["design"] == pair

    def test_a_malformed_map_answers_200_with_the_field_error(self, client: TestClient) -> None:
        response = client.patch(
            f"/api/listings/{NAME}", json={"design": {"moss": "designs/take-a-hike.png"}}
        )

        assert response.status_code == 200
        assert "no base design" in response.json()["field_errors"]["design"]
