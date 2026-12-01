"""Adding designs to a batch over HTTP (Batches section spec, *Adding designs*,
*Refusals*): the staging route for an add, the fields the batch pages read to
reopen it, and that the existing staging routes serve an add session.

The rules behind each answer are tested through the operations in
``tests/core/behaviour/test_batch_adds.py``; these pin what the browser is told.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.batches import BatchStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png
from tests.support.clients import FakeClients


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    return workspace


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    """No lifespan, so no queue: a confirmed row stays queued."""
    provider = ChainProvider()
    return TestClient(
        create_app(
            workspace,
            seo_provider_factory=lambda _workspace, _ai: [provider],
            clients=FakeClients(etsy_market=seeded_market()).factories(),
        )
    )


def _files(*files: tuple[str, bytes]) -> list[tuple[str, tuple[str, bytes, str]]]:
    return [("files", (name, data, "image/png")) for name, data in files]


def _ok(response: Any) -> dict[str, Any]:
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _batch(client: TestClient, *files: tuple[str, bytes]) -> dict[str, Any]:
    staged = _ok(
        client.post(
            "/api/staging", data={"listing_template": LISTING_TEMPLATE}, files=_files(*files)
        )
    )
    return _ok(client.post(f"/api/staging/{staged['id']}/confirm"))


def _add(client: TestClient, batch_id: str, *files: tuple[str, bytes]) -> Any:
    return client.post(f"/api/batches/{batch_id}/staging", files=_files(*files))


class TestStageAnAdd:
    def test_an_add_answers_a_session_locked_to_the_batch(self, client: TestClient) -> None:
        batch = _batch(client, ("a.png", png(1)))

        staged = _ok(_add(client, batch["id"], ("b.png", png(2))))

        assert staged["id"] != batch["id"]
        assert (staged["batch"], staged["batch_label"]) == (batch["id"], batch["label"])
        assert staged["listing_template"] == LISTING_TEMPLATE
        assert [(r["name"], r["state"]) for r in staged["rows"]] == [("b", "ready")]
        assert _ok(client.get(f"/api/staging/{staged['id']}")) == staged

    def test_a_new_batch_s_session_names_no_batch(self, client: TestClient) -> None:
        staged = _ok(
            client.post(
                "/api/staging",
                data={"listing_template": LISTING_TEMPLATE},
                files=_files(("a.png", png(1))),
            )
        )
        assert (staged["batch"], staged["batch_label"]) == (None, None)

    def test_too_many_designs_is_a_422_and_an_unknown_batch_a_404(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        batch = _batch(client, ("a.png", png(1)))

        refused = _add(client, batch["id"], *[(f"d{n}.png", png(n)) for n in range(10, 36)])
        missing = _add(client, "0123abcd", ("b.png", png(2)))

        assert refused.status_code == 422
        assert refused.json()["detail"]["message"] == "This upload has 26 PNGs."
        assert missing.status_code == 404
        assert workspace.staging_ids() == []

    def test_a_second_add_is_a_409_and_the_batch_names_the_pending_one(
        self, client: TestClient
    ) -> None:
        batch = _batch(client, ("a.png", png(1)))
        pending = _ok(_add(client, batch["id"], ("b.png", png(2))))

        refused = _add(client, batch["id"], ("c.png", png(3)))

        assert refused.status_code == 409
        assert _ok(client.get(f"/api/batches/{batch['id']}"))["pending_add"] == pending["id"]
        listed = client.get("/api/batches").json()
        assert [(e["kind"], e["id"], e["pending_add"]) for e in listed] == [
            ("batch", batch["id"], pending["id"])
        ]

    def test_a_design_already_in_the_batch_names_its_listing_and_blocks_confirm(
        self, client: TestClient
    ) -> None:
        batch = _batch(client, ("a.png", png(1)))
        staged = _ok(_add(client, batch["id"], ("again.png", png(1)), ("b.png", png(2))))

        assert [(r["state"], r["message"], r["in_batch"]) for r in staged["rows"]] == [
            ("invalid", "Already in this batch as a.", "a"),
            ("ready", None, None),
        ]
        assert client.post(f"/api/staging/{staged['id']}/confirm").status_code == 409


class TestEditAndConfirmAnAdd:
    def test_a_label_edit_is_refused_and_other_edits_apply(self, client: TestClient) -> None:
        batch = _batch(client, ("a.png", png(1)))
        staged = _ok(_add(client, batch["id"], ("b.png", png(2)), ("c.png", png(3))))
        first, second = (row["id"] for row in staged["rows"])

        relabel = client.patch(f"/api/staging/{staged['id']}", json={"label": "Autumn"})
        edited = _ok(
            client.patch(
                f"/api/staging/{staged['id']}", json={"names": {first: "bee"}, "remove": [second]}
            )
        )

        assert relabel.status_code == 422
        assert [row["name"] for row in edited["rows"]] == ["bee"]
        assert edited["label"] == batch["label"]

    def test_confirm_answers_the_grown_batch_and_the_add_is_gone(self, client: TestClient) -> None:
        batch = _batch(client, ("a.png", png(1)))
        staged = _ok(_add(client, batch["id"], ("b.png", png(2))))

        added = _ok(client.post(f"/api/staging/{staged['id']}/confirm"))

        assert (added["id"], added["label"], added["created_at"]) == (
            batch["id"],
            batch["label"],
            batch["created_at"],
        )
        assert [(r["name"], r["creation"], r["ai"]) for r in added["rows"]] == [
            ("a", "created", "queued"),
            ("b", "created", "queued"),
        ]
        assert added["pending_add"] is None
        assert client.get(f"/api/staging/{staged['id']}").status_code == 404
        assert client.post(f"/api/staging/{staged['id']}/confirm").status_code == 404

    def test_deleting_the_batch_removes_its_add(self, client: TestClient) -> None:
        batch = _batch(client, ("a.png", png(1)))
        staged = _ok(_add(client, batch["id"], ("b.png", png(2))))

        assert client.delete(f"/api/batches/{batch['id']}").status_code == 204

        assert client.get(f"/api/staging/{staged['id']}").status_code == 404
        assert client.get("/api/batches").json() == []

    def test_a_confirm_after_the_batch_record_went_is_a_409(
        self, client: TestClient, workspace: Workspace
    ) -> None:
        batch = _batch(client, ("a.png", png(1)))
        staged = _ok(_add(client, batch["id"], ("b.png", png(2))))
        BatchStore(workspace).remove(batch["id"])

        refused = client.post(f"/api/staging/{staged['id']}/confirm")

        assert refused.status_code == 409
        assert "no longer exists" in refused.json()["detail"]
        assert workspace.listing_names() == ["a", "take-a-hike"]
