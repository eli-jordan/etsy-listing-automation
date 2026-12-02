"""The seller's orders API, ``/api/orders`` (technical design, *UI*; interactions, *Custom
orders page* and *The order page*; plan PR 10). Every status change goes through the
transition table; no route sends on Etsy or touches Printify."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.orders import Order, OrderStore, Variant, Version, transitions
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients

RECEIPT = 4270811257
OTHER = 4270811300
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
MODEL = "nano-banana-2.1"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
        },
    )
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return TestClient(create_app(workspace, clients=FakeClients().factories()))


def _order(store: OrderStore, receipt: int = RECEIPT, *, at: datetime = NOW) -> None:
    order = Order(
        receipt=receipt,
        listing=LISTING,
        ordered_at=at,
        buyer_first_name="Ana",
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(store, order, at=at)


def _with_versions(store: OrderStore, receipt: int = RECEIPT, count: int = 2) -> None:
    """An order at Pick a proof with ``count`` candidates, as a generate run leaves it."""
    transitions.run_requested(store, receipt, job="photo-check", at=NOW)
    transitions.photo_checked(store, receipt, problem=None, at=NOW)
    versions = [Version(id=f"v{n}", model=MODEL, made_at=NOW) for n in range(1, count + 1)]
    store.update(receipt, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, receipt, at=NOW)


def test_the_list_carries_each_order_with_its_presentation_and_the_needs_you_count(
    store: OrderStore, client: TestClient
) -> None:
    _order(store, RECEIPT)
    _with_versions(store, RECEIPT)
    _order(store, OTHER, at=NOW + timedelta(hours=1))

    response = client.get("/api/orders")

    assert response.status_code == 200
    body = response.json()
    assert body["needs_you"] == 1
    rows = {row["receipt"]: row for row in body["orders"]}
    assert (rows[RECEIPT]["label"], rows[RECEIPT]["group"]) == ("Pick a proof", "needs_you")
    assert (rows[OTHER]["label"], rows[OTHER]["group"]) == ("Generating", "waiting")
    assert rows[RECEIPT]["next"] == "Pick the design for Ana's proof"
    assert (rows[RECEIPT]["listing"], rows[RECEIPT]["variant"]) == (
        LISTING,
        {"colour": "Black", "size": "L"},
    )


def test_the_order_page_carries_its_versions_timeline_and_next_card(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.get(f"/api/orders/{RECEIPT}")

    assert response.status_code == 200
    body = response.json()
    assert body["order"]["status"] == "awaiting_review"
    assert [v["id"] for v in body["order"]["versions"]] == ["v1", "v2"]
    shown = body["presentation"]
    assert (shown["label"], shown["stage"], shown["stage_warning"]) == ("Pick a proof", 1, False)
    assert shown["next"]["primary"] == {
        "label": "Send proof for approval",
        "does": "etsy",
        "message": "proof",
    }
    assert body["stages"] == ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"]
    triggers = [e["payload"]["trigger"] for e in body["timeline"] if e["kind"] == "status"]
    assert triggers == ["intake", "run_requested", "photo_checked", "run_finished"]


def test_an_unknown_order_is_404(client: TestClient) -> None:
    response = client.get(f"/api/orders/{RECEIPT}")

    assert response.status_code == 404
    assert str(RECEIPT) in response.json()["detail"]
