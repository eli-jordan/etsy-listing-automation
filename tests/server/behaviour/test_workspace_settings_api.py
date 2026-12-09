"""Settings HTTP contract over real revision-checked fixture files (Admin PR 4)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace


def test_missing_settings_are_defaults_until_a_save(
    client: TestClient, workspace_root: Path
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    body = client.get("/api/admin/settings").json()
    assert body["concurrency"] == 1
    assert (
        body["weights"]
        == body["default_weights"]
        == {
            "reviews": 30,
            "favourites_per_day": 30,
            "search_rank": 20,
            "views_per_day": 10,
            "shop_sales": 5,
            "shop_rating": 5,
        }
    )
    assert body["template_positions"] == {
        "scale": {"min": 0.8, "max": 1.1},
        "offset": 0.1,
        "rotation": 15,
    }
    assert (body["step_limit_minutes"], body["run_limit_minutes"]) == (5, 20)
    assert not path.exists()
    saved = client.patch(
        "/api/admin/settings", json={"concurrency": 3}, headers={"If-Match": body["revision"]}
    )
    assert saved.status_code == 200
    assert saved.json()["concurrency"] == 3
    assert saved.json()["revision"] != body["revision"]
    assert client.get("/api/admin/settings").json() == saved.json()


def test_each_save_returns_the_revision_the_next_save_names(
    client: TestClient, workspace_root: Path
) -> None:
    """The page threads revisions through its save queue: a missing file's
    `absent`, then each answer's. A revision a save has replaced conflicts."""
    path = Workspace.discover(root_override=workspace_root).settings_file()
    first = client.patch(
        "/api/admin/settings", json={"concurrency": 2}, headers={"If-Match": "absent"}
    )
    assert first.status_code == 200
    second = client.patch(
        "/api/admin/settings",
        json={"concurrency": 3},
        headers={"If-Match": first.json()["revision"]},
    )
    assert second.status_code == 200
    assert second.json()["revision"] != first.json()["revision"]
    written = path.read_bytes()

    stale = client.patch(
        "/api/admin/settings",
        json={"concurrency": 4},
        headers={"If-Match": first.json()["revision"]},
    )
    assert stale.status_code == 412
    assert path.read_bytes() == written
    assert client.get("/api/admin/settings").json()["concurrency"] == 3


def test_invalid_file_names_its_key_instead_of_returning_defaults(
    client: TestClient, workspace_root: Path
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    path.write_bytes(b"batch_ai:\n  concurency: 2\n")
    refused = client.get("/api/admin/settings")
    assert refused.status_code == 422
    assert "settings.yaml" in refused.json()["detail"]
    assert "batch_ai.concurency" in refused.json()["detail"]


def test_provider_rows_include_omitted_providers_and_save_preferences(client: TestClient) -> None:
    initial = client.get("/api/admin/settings").json()
    assert [p["name"] for p in initial["providers"]] == ["codex", "claude", "grok"]
    saved = client.patch(
        "/api/admin/settings",
        json={"providers": [{"name": "grok", "model": "old", "effort": "high"}]},
        headers={"If-Match": initial["revision"]},
    )
    assert saved.status_code == 200
    assert [(p["name"], p["enabled"]) for p in saved.json()["providers"]] == [
        ("grok", True),
        ("codex", False),
        ("claude", False),
    ]
    assert saved.json()["providers"][0]["model"] == "old"


@pytest.mark.parametrize(
    "source",
    [
        b"ai:\n  providers: [{<<: {name: codex}, model: old}]\n",
        b"ai:\n  providers:\n  - name: codex\n    model: &shared old\n    effort: *shared\n",
    ],
)
def test_unsupported_yaml_edit_is_an_actionable_refusal_and_keeps_source(
    client: TestClient, workspace_root: Path, source: bytes
) -> None:
    path = Workspace.discover(root_override=workspace_root).settings_file()
    path.write_bytes(source)
    initial = client.get("/api/admin/settings").json()
    saved = client.patch(
        "/api/admin/settings",
        json={
            "providers": [
                {"name": "codex", "model": "new", "effort": initial["providers"][0]["effort"]}
            ]
        },
        headers={"If-Match": initial["revision"]},
    )
    assert saved.status_code == 422
    assert saved.status_code == 422
    assert "settings.yaml" in saved.json()["detail"]
    assert "edit" in saved.json()["detail"].lower()
    assert "__root__" in saved.json()["field_errors"]
    assert path.read_bytes() == source


def test_model_discovery_reads_and_refreshes_without_changing_settings(client: TestClient) -> None:
    from etsy_listings.core.ai.discovery import ModelCatalogs

    class Discovery:
        def __init__(self):
            self.refreshes = []

        def read(self, *, refresh=False):
            self.refreshes.append(refresh)
            return ModelCatalogs()

    discovery = Discovery()
    client.app.state.services.model_discovery = discovery
    before = client.get("/api/admin/settings").json()
    assert client.get("/api/admin/settings/models").status_code == 200
    assert client.get("/api/admin/settings/models?refresh=true").status_code == 200
    assert discovery.refreshes == [False, True]
    assert client.get("/api/admin/settings").json() == before
