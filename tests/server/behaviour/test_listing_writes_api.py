"""The listings API's design map: a malformed map is a field error that writes nothing, and a
light/dark pair, empty or partial, survives a reload. Competing writes are
``test_listing_operations.py``'s ``TestCompetingWrites``."""

from __future__ import annotations

from typing import Any

import yaml
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace

NAME = "take-a-hike"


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


class TestListingFields:
    """Layer editor technical design, *API*: fields travel in the listing PATCH."""

    def test_fields_are_saved_in_order_and_sent_back(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        fields = {
            "tagline": {"label": "Tagline", "kind": "text", "value": "Long live {listing.name}"},
            "accent": {"label": "Accent", "kind": "colour", "value": "#7a4fd6"},
        }

        body = client.patch(f"/api/listings/{NAME}", json={"fields": fields}).json()

        assert body["fields"] == fields
        assert list(_listing(workspace)["fields"]) == ["tagline", "accent"]

    def test_a_field_of_an_unknown_kind_is_a_field_error(self, client: TestClient) -> None:
        body = client.patch(
            f"/api/listings/{NAME}",
            json={"fields": {"tagline": {"label": "T", "kind": "sparkle", "value": ""}}},
        ).json()

        assert any(key.startswith("fields") for key in body["field_errors"])
