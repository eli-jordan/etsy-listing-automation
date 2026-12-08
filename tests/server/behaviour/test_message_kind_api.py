"""*What was this message?* and *Not right?* on a seller message over HTTP (spec, *Messages the
app couldn't place*): the order page and the extension's needs-you list ask, and the seller's
answer moves the order as any send."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUpStore
from etsy_listings.core.orders import Order, OrderStore, ReceiptFields
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, ReplyTurn
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import set_follow_up_message

RECEIPT = 4270000001
NOW = datetime.now(UTC)
BUILD = "1db59937-20261202200230"
SAID = "Hope the parcel turned up safely, let me know how the shirt feels!"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_follow_up_message(workspace_root, "delivered", "Did it arrive?")
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace, tmp_path: Path) -> TestClient:
    folder = tmp_path / "chrome"
    folder.mkdir()
    (folder / "build.json").write_bytes(json.dumps({"version": BUILD}).encode())
    app = create_app(workspace, extension_dir=folder, timed_jobs=lambda *_: ())
    return TestClient(app, headers={"X-Extension-Version": BUILD})


def _unplaced(workspace: Workspace) -> None:
    """A delivered regular order whose seller message three turns couldn't place."""
    fields = ReceiptFields(
        receipt=RECEIPT,
        ordered_at=NOW - timedelta(days=9),
        buyer_first_name="Sam",
        shipped_at=NOW - timedelta(days=6),
        delivered_at=NOW - timedelta(days=1),
        replies=[
            ReplyTurn(
                message_id="s1",
                vocabulary="sent",
                read_attempts=MAX_READ_ATTEMPTS,
                kinds=["delivered", "review-request", "own_words"],
            )
        ],
    )
    OrderStore(workspace).save_order(Order(**dict(fields)))
    said = Message(message_id="s1", sender="seller", text=SAID, at=NOW, recorded_at=NOW)
    ConversationStore(workspace).append(RECEIPT, said)


def test_the_order_page_and_the_extension_ask_what_the_message_was(
    workspace: Workspace, client: TestClient
) -> None:
    _unplaced(workspace)

    row = client.get(f"/api/follow-ups/{RECEIPT}").json()
    assert row["asking"] == {
        "message_id": "s1",
        "text": SAID,
        "kinds": [
            {"kind": "delivered", "label": "Check-in"},
            {"kind": "review-request", "label": "Review request"},
            {"kind": "own_words", "label": "Your own words"},
        ],
    }
    waiting = client.get("/api/extension/needs-you").json()["orders"]
    assert [(o["receipt"], o["label"]) for o in waiting] == [(RECEIPT, "What was this message?")]


def test_the_sellers_answer_moves_the_order_and_not_right_offers_the_rest(
    workspace: Workspace, client: TestClient
) -> None:
    _unplaced(workspace)
    path = f"/api/orders/{RECEIPT}/messages/s1/kind"
    assert client.post(path, json={"kind": "proof"}).status_code == 422

    assert client.post(path, json={"kind": "delivered"}).status_code == 204

    assert FollowUpStore(workspace).require(RECEIPT).message("delivered").sent_at is not None
    row = client.get(f"/api/follow-ups/{RECEIPT}").json()
    assert row["asking"] is None
    [entry] = [e for e in row["entries"] if e["id"] == "s1"]
    assert entry["placed"] == {
        "kind": "delivered",
        "label": "Check-in",
        "by": "seller",
        "others": [
            {"kind": "review-request", "label": "Review request"},
            {"kind": "own_words", "label": "Your own words"},
        ],
    }
    assert client.get("/api/extension/needs-you").json()["orders"] == []


def test_a_message_that_isnt_the_sellers_is_missing(
    workspace: Workspace, client: TestClient
) -> None:
    _unplaced(workspace)
    answer = client.post(f"/api/orders/{RECEIPT}/messages/nope/kind", json={"kind": "own_words"})
    assert answer.status_code == 404
