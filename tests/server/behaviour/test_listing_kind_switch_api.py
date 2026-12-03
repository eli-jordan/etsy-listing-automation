"""The listing editor's design switch through the listings API: ``kind`` changes with a
PATCH, turning custom off keeps the ``custom:`` block and the samples, and once the
listing deployed as its kind the detail says it is locked (ADR-0064)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.engine.stages.etsy_draft import EtsyDraftStage
from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, a_lock, edit_listing
from tests.support.clients import FakeClients
from tests.support.workspace_files import read_workspace_yaml

URL = f"/api/listings/{FIXTURE_LISTING}"
CUSTOM: dict[str, Any] = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
}


@pytest.fixture
def client(workspace_root: Path, fake_clients: FakeClients) -> TestClient:
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=fake_clients.factories()))


def _written(root: Path) -> dict[str, Any]:
    document: dict[str, Any] = read_workspace_yaml(
        root / "listings" / FIXTURE_LISTING / "listing.yaml"
    )
    return document


def _patch(client: TestClient, patch: dict[str, Any]) -> dict[str, Any]:
    response = client.patch(URL, json=patch)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    assert body["field_errors"] == {}
    return body


def test_designed_per_order_starts_the_default_proofs(
    client: TestClient, workspace_root: Path
) -> None:
    body = _patch(client, {"kind": "custom", "custom": {}})

    assert body["kind"] == "custom"
    assert [p["model"] for p in body["custom"]["proofs"]] == ["nano-banana-2.1", "gpt-image-2"]
    assert _written(workspace_root)["kind"] == "custom"


def test_one_design_file_keeps_the_custom_block_and_the_samples(
    client: TestClient, workspace_root: Path
) -> None:
    edit_listing(workspace_root, kind="custom", custom=CUSTOM)
    sample = workspace_root / "listings" / FIXTURE_LISTING / "samples" / "s1" / "sample.json"
    sample.parent.mkdir(parents=True)
    sample.write_bytes(b"{}")

    body = _patch(client, {"kind": "stock"})

    assert body["kind"] == "stock"
    assert body["custom"]["brief"] == CUSTOM["brief"]
    assert [i for i in body["issues"] if i["tab"] == "customisation"] == []
    written = _written(workspace_root)
    assert (written["kind"], written["custom"]) == ("stock", CUSTOM)
    assert sample.is_file()


def test_a_draft_that_kept_its_custom_block_has_no_customisation_issue(
    client: TestClient,
) -> None:
    draft = client.get("/api/listing-draft", params={"kind": "custom"}).json()
    document = {"kind": "stock", "custom": draft["custom"]}

    body = client.post("/api/listing-draft", json={"document": document}).json()

    assert body["kind"] == "stock"
    assert [i for i in body["issues"] if i["tab"] == "customisation"] == []


def test_a_listing_never_deployed_can_switch(client: TestClient) -> None:
    body = client.get(URL).json()

    assert (body["kind_locked"], body["kind_lock_reason"]) == (False, None)


def test_the_unsaved_draft_can_switch(client: TestClient) -> None:
    assert client.get("/api/listing-draft").json()["kind_locked"] is False


def _deployed(root: Path, **lock: Any) -> None:
    a_lock(**lock).write(root / "listings" / FIXTURE_LISTING / "state.lock.json")


def test_a_stock_deploy_locks_one_design_file(client: TestClient, workspace_root: Path) -> None:
    _deployed(workspace_root, remote={PRODUCT_ID_KEY: "p-1"})

    body = client.get(URL).json()

    assert body["kind_locked"] is True
    assert "Make a new listing to design per order" in body["kind_lock_reason"]


def test_a_custom_deploy_locks_designed_per_order(client: TestClient, workspace_root: Path) -> None:
    edit_listing(workspace_root, kind="custom", custom=CUSTOM)
    _deployed(workspace_root, applied={EtsyDraftStage.name: {}})

    body = client.get(URL).json()

    assert body["kind_locked"] is True
    assert "Make a new listing for one design file" in body["kind_lock_reason"]


def test_a_listing_switched_off_its_deployed_kind_can_switch_back(
    client: TestClient, workspace_root: Path
) -> None:
    """The deploy refuses it (``kind_switch_refused``), so the switch stays open to undo."""
    edit_listing(workspace_root, kind="custom", custom=CUSTOM)
    _deployed(workspace_root, remote={PRODUCT_ID_KEY: "p-1"})

    assert client.get(URL).json()["kind_locked"] is False
