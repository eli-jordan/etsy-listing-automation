"""Reviewing a batch, and a batch's listings living on after it (batch plan
PR 5; spec *Review workflow*, *Cancellation and deletion* and *Error and
recovery rules*; UI doc §2 and §7; rename and delete hooks).

Everything goes through the app the seller drives -- the staging, batch,
listing and AI-run endpoints, with the batch queue running -- because what
these pin is how those surfaces meet: a listing renamed in the editor is
the one the summary opens, a listing deleted leaves its row, and deleting a
batch's record leaves every file it made. The provider is a
:class:`~tests.support.ai_runs.ChainProvider` over the in-memory market.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.design_backdrops import wait_for_measuring
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient
from etsy_listings.core.engine.run import plan_listings
from etsy_listings.core.engine.stages import STAGES
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market, wait_for
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png
from tests.support.builders import a_context
from tests.support.clients import FakeClients


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    return workspace


@pytest.fixture
def provider() -> ChainProvider:
    return ChainProvider()


@pytest.fixture
def client(workspace: Workspace, provider: ChainProvider) -> Iterator[TestClient]:
    """With the lifespan, so the batch queue drafts every row."""
    market = seeded_market()
    app = create_app(
        workspace,
        seo_provider_factory=lambda _workspace, _ai: [provider],
        clients=FakeClients(etsy_market=market).factories(),
    )
    with TestClient(app) as client:
        yield client


def _batch(client: TestClient, *names: str) -> str:
    staged = client.post(
        "/api/staging",
        data={"listing_template": LISTING_TEMPLATE},
        files=[("files", (f"{n}.png", png(i + 1), "image/png")) for i, n in enumerate(names)],
    )
    assert staged.status_code == 200, staged.text
    confirmed = client.post(f"/api/staging/{staged.json()['id']}/confirm")
    assert confirmed.status_code == 200, confirmed.text
    batch_id: str = confirmed.json()["id"]
    return batch_id


def _summary(client: TestClient, batch_id: str) -> dict[str, Any]:
    response = client.get(f"/api/batches/{batch_id}")
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _drafted(client: TestClient, batch_id: str) -> dict[str, Any]:
    wait_for(lambda: all(r["ai"] == "done" for r in _summary(client, batch_id)["rows"]))
    return _summary(client, batch_id)


def _generate_proposal(client: TestClient, listing: str) -> None:
    run = client.post("/api/ai/runs", json={"listing": listing})
    assert run.status_code == 202, run.text
    url = f"/api/ai/runs/{run.json()['id']}"
    wait_for(lambda: client.get(url).json()["phase"] in {"done", "failed"})
    assert client.get(url).json()["phase"] == "done"


def _status(client: TestClient, batch_id: str) -> str:
    entry = next(b for b in client.get("/api/batches").json() if b["id"] == batch_id)
    status: str = entry["status"]
    return status


def _review(client: TestClient, batch_id: str, row: str, *, reviewed: bool = True) -> Any:
    return client.put(f"/api/batches/{batch_id}/rows/{row}/reviewed", json={"reviewed": reviewed})


# ---------------------------------------------------------------- shop section


def _section(client: TestClient, listing: str) -> Any:
    return client.get(f"/api/listings/{listing}").json()["etsy"].get("section")


def test_one_section_moves_every_listing_the_batch_made(client: TestClient) -> None:
    batch_id = _batch(client, "night-hike-club", "dawn-swim-club")
    _drafted(client, batch_id)

    moved = client.put(f"/api/batches/{batch_id}/section", json={"section": "Outdoors"})
    assert moved.status_code == 200, moved.text
    names = ("night-hike-club", "dawn-swim-club")
    assert [_section(client, name) for name in names] == ["Outdoors", "Outdoors"]

    cleared = client.put(f"/api/batches/{batch_id}/section", json={"section": None})
    assert cleared.status_code == 200, cleared.text
    assert _section(client, "night-hike-club") is None


def test_a_listing_that_refuses_the_section_leaves_the_rest_moved(
    client: TestClient, workspace: Workspace
) -> None:
    batch_id = _batch(client, "night-hike-club", "dawn-swim-club")
    _drafted(client, batch_id)
    broken = workspace.listing_file("night-hike-club")
    broken.write_text(broken.read_text(encoding="utf-8") + "colors: 7\n", encoding="utf-8")

    moved = client.put(f"/api/batches/{batch_id}/section", json={"section": "Outdoors"})

    assert moved.status_code == 409
    assert "night-hike-club" in moved.json()["detail"]
    assert _section(client, "dawn-swim-club") == "Outdoors"


# ---------------------------------------------------------------- review


def test_a_later_edit_or_a_regenerated_proposal_leaves_reviewed_alone(
    client: TestClient, workspace: Workspace
) -> None:
    """Spec, *Review workflow*: Reviewed is the seller's judgement, and
    nothing else resets it."""
    batch_id = _batch(client, "night-hike-club")
    row = _drafted(client, batch_id)["rows"][0]["id"]
    _review(client, batch_id, row)
    _generate_proposal(client, "night-hike-club")
    before = ProposalStore(workspace).load("night-hike-club")

    patched = client.patch("/api/listings/night-hike-club", json={"brief": "Rewritten brief."})
    assert patched.status_code == 200, patched.text
    _generate_proposal(client, "night-hike-club")

    after = ProposalStore(workspace).load("night-hike-club")
    assert before is not None
    assert after is not None
    assert after.generated_at != before.generated_at or after.snapshot != before.snapshot
    assert _summary(client, batch_id)["rows"][0]["reviewed"] is True
    assert _status(client, batch_id) == "complete"


def test_plan_reads_the_same_whether_a_listing_is_reviewed_or_not(
    client: TestClient, workspace_root: Path
) -> None:
    """Review is advisory (spec, *Review workflow*): ``plan`` -- and
    ``apply``, which runs the plan it makes -- never reads it."""
    batch_id = _batch(client, "night-hike-club")
    row = _drafted(client, batch_id)["rows"][0]["id"]

    def plan() -> object:
        context = a_context(workspace_root, printify=FakePrintifyClient([]))  # type: ignore[arg-type]
        return plan_listings(context, ["night-hike-club"], STAGES).outcomes

    unreviewed = plan()
    _review(client, batch_id, row)

    assert plan() == unreviewed


# --------------------------------------------------------------- rename


def test_a_renamed_listing_is_the_one_its_row_opens_and_its_proposal_follows(
    client: TestClient, workspace: Workspace
) -> None:
    batch_id = _batch(client, "night-hike-club", "cedar-trail")
    _drafted(client, batch_id)
    _generate_proposal(client, "night-hike-club")

    renamed = client.post(
        "/api/listings/night-hike-club/rename", json={"new_name": "night-hike-crew"}
    )
    assert renamed.status_code == 200, renamed.text

    row = _summary(client, batch_id)["rows"][0]
    assert (row["name"], row["proposal"]) == ("night-hike-crew", "ready")
    assert client.get(f"/api/listings/{row['name']}").status_code == 200
    assert ProposalStore(workspace).load("night-hike-club") is None
    membership = client.get("/api/listings/night-hike-crew/batch").json()
    assert (membership["batch_id"], membership["row_id"]) == (batch_id, row["id"])


# --------------------------------------------------------------- delete


def test_deleting_a_listing_cancels_its_run_and_leaves_a_deleted_row(
    client: TestClient, provider: ChainProvider
) -> None:
    gate = provider.gate("brief")
    batch_id = _batch(client, "night-hike-club", "cedar-trail")
    wait_for(provider.started["brief"].is_set)

    # The queued row first: deleted while the other still holds the one
    # slot, so the queue never starts it. The running one is stopped.
    assert client.delete("/api/listings/cedar-trail").status_code == 204
    assert client.delete("/api/listings/night-hike-club").status_code == 204

    wait_for(lambda: provider.cancelled == ["brief"])
    wait_for(lambda: _summary(client, batch_id)["rows"][0]["ai"] == "cancelled")
    rows = _summary(client, batch_id)["rows"]
    assert [(r["deleted"], r["ai"], r["reviewable"]) for r in rows] == [
        (True, "cancelled", False),
        (True, "cancelled", False),
    ]
    # Nothing brings a deleted listing's work back.
    gate.set()
    client.post(f"/api/batches/{batch_id}/resume")
    assert [r["ai"] for r in _summary(client, batch_id)["rows"]] == ["cancelled", "cancelled"]
    assert provider.count("brief") == 1
    assert _review(client, batch_id, rows[0]["id"]).status_code == 409


# ---------------------------------------------------------- delete batch


def test_deleting_a_batch_record_leaves_every_file_it_made(
    client: TestClient, workspace: Workspace
) -> None:
    batch_id = _batch(client, "night-hike-club")
    _drafted(client, batch_id)
    _generate_proposal(client, "night-hike-club")
    listing = workspace.listing_file("night-hike-club").read_bytes()

    assert client.delete(f"/api/batches/{batch_id}").status_code == 204

    assert client.get(f"/api/batches/{batch_id}").status_code == 404
    assert all(b["id"] != batch_id for b in client.get("/api/batches").json())
    assert workspace.listing_file("night-hike-club").read_bytes() == listing
    assert workspace.load_listing("night-hike-club").brief != ""
    assert workspace.design_file("night-hike-club").is_file()
    assert ProposalStore(workspace).load("night-hike-club") is not None
    assert client.get("/api/listings/night-hike-club/batch").json() is None


# ------------------------------------------------------------ cache cleared


def test_clearing_the_cache_keeps_the_batches_and_the_workspace(
    client: TestClient, workspace: Workspace
) -> None:
    """Listing templates, designs, listings and accepted copy are the workspace's; a confirmed
    batch and its Reviewed flags are the app's records in ``.state/`` (ADR-0071, which amends
    the spec's acceptance criterion 10); only staging is cache."""
    batch_id = _batch(client, "night-hike-club")
    row = _drafted(client, batch_id)["rows"][0]["id"]
    _review(client, batch_id, row)
    client.post(
        "/api/staging",
        data={"listing_template": LISTING_TEMPLATE},
        files=[("files", ("lake-loop.png", png(9), "image/png"))],
    )
    accepted = client.patch(
        "/api/listings/night-hike-club", json={"etsy": {"title": "Night Hike Club Tee"}}
    )
    assert accepted.status_code == 200, accepted.text
    assert client.app.state.services.scene_warmer.wait_idle(timeout=30)  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp
    assert client.app.state.services.ai.queue.wait_idle(timeout=30)  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp
    wait_for_measuring()

    remove_tree(workspace.cache())

    (kept_batch,) = client.get("/api/batches").json()
    assert kept_batch["id"] == batch_id
    assert _summary(client, batch_id)["rows"][0]["reviewed"] is True
    assert workspace.listing_template_names() == [LISTING_TEMPLATE]
    assert workspace.design_file("night-hike-club").is_file()
    kept = workspace.load_listing("night-hike-club")
    assert kept.etsy.title == "Night Hike Club Tee"
    assert kept.brief != ""


def test_a_listing_removed_outside_the_app_does_not_break_its_batch_summary(
    client: TestClient, workspace: Workspace
) -> None:
    batch_id = _batch(client, "missing-tee")
    row = _drafted(client, batch_id)["rows"][0]
    _generate_proposal(client, row["name"])
    store = ProposalStore(workspace)
    cached = store.load(row["name"])
    assert cached is not None
    workspace.listing_file(row["name"]).unlink()

    summary = _summary(client, batch_id)

    assert summary["rows"][0]["proposal"] is None
    assert summary["rows"][0]["lead_picture"] is None
    assert store.load(row["name"]) == cached


def test_batch_detail_includes_lead_picture_for_open_rows(
    client: TestClient,
) -> None:
    batch_id = _batch(client, "night-hike-club")
    summary = _drafted(client, batch_id)
    row = summary["rows"][0]
    detail = client.get(f"/api/listings/{row['name']}").json()

    lead = row["lead_picture"]
    assert lead is not None
    assert lead["entry"] == detail["media"][0]
    entry_id = lead["entry"]["id"]
    assert lead["versions"] == detail["picture_versions"][entry_id]
