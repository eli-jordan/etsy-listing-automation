"""Order follow-ups over HTTP: the Follow-ups page's routes, and the extension's routes for an
order the app follows up, stock or custom. Nothing here sends on Etsy."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.follow_up_jobs import follow_up_jobs
from etsy_listings.core.clients.etsy.receipts import Receipt, ReceiptShipment, Transaction
from etsy_listings.core.follow_ups import FollowUp, FollowUpStore, Reply, SentOrSkipped
from etsy_listings.core.orders import Order, OrderStore, Variant, transitions
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, set_etsy_shop_id
from tests.support.clients import FakeClients

ETSY_SHOP = 67961328
RECEIPT = 4270000001
NOW = datetime.now(UTC)
BUILD = "1db59937-20261202200230"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, ETSY_SHOP)
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def fakes() -> FakeClients:
    return FakeClients()


@pytest.fixture
def client(workspace: Workspace, fakes: FakeClients, tmp_path: Path) -> TestClient:
    folder = tmp_path / "chrome"
    folder.mkdir()
    (folder / "build.json").write_bytes(json.dumps({"version": BUILD}).encode())
    app = create_app(
        workspace, clients=fakes.factories(), extension_dir=folder, timed_jobs=follow_up_jobs
    )
    return TestClient(app, headers={"X-Extension-Version": BUILD})


@pytest.fixture
def store(workspace: Workspace) -> FollowUpStore:
    return FollowUpStore(workspace)


def _shipped(store: FollowUpStore, receipt: int = RECEIPT, **fields: object) -> FollowUp:
    found = FollowUp(
        receipt=receipt,
        ordered_at=NOW - timedelta(days=3),
        buyer_first_name="Sam",
        shipped_at=NOW - timedelta(hours=2),
        **fields,
    )
    store.save(found)
    return found


def _checked_in(store: FollowUpStore, *replies: Reply) -> FollowUp:
    return _shipped(
        store,
        delivered_at=NOW - timedelta(days=2),
        messages={
            "shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3)),
            "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
        },
        replies=list(replies),
    )


def _reply(reading: str | None = None) -> Reply:
    return Reply(message_id="m1", text="Love it!", at=NOW - timedelta(hours=1), reading=reading)


def _row(client: TestClient, receipt: int = RECEIPT) -> dict:
    return next(
        r for r in client.get("/api/follow-ups").json()["follow_ups"] if r["receipt"] == receipt
    )


# ---------------------------------------------------------------------------
# The Follow-ups page


def test_the_list_counts_what_to_send_and_drafts_it(
    client: TestClient, store: FollowUpStore
) -> None:
    """Oldest due first: the check-in due since yesterday before the shipment of two hours ago."""
    _shipped(store)
    _shipped(store, RECEIPT + 1, delivered_at=NOW - timedelta(days=2))
    checked_in = _checked_in(store, _reply("unhappy"))
    store.save(checked_in.model_copy(update={"receipt": RECEIPT + 2}))
    _shipped(store)

    shown = client.get("/api/follow-ups").json()

    assert (shown["to_send"], shown["needs_you"]) == (2, 1)
    assert [(r["receipt"], r["due"]) for r in shown["follow_ups"]] == [
        (RECEIPT + 1, "delivered"),
        (RECEIPT, "shipped"),
        (RECEIPT + 2, None),
    ]
    first = shown["follow_ups"][1]
    assert first["label"] == "Send shipped"
    assert first["message"].startswith("Hi Sam,")
    assert [s["title"] for s in first["steps"]] == [
        "Shipped",
        "Delivered check-in",
        "Review request",
    ]
    unhappy = _row(client, RECEIPT + 2)
    assert (unhappy["reply_action"], unhappy["reply"]["text"]) == ("reply", "Love it!")


def test_check_now_reads_etsy(client: TestClient, fakes: FakeClients) -> None:
    shipment = ReceiptShipment(
        carrier_name="USPS",
        tracking_code="9400",
        shipment_notification_timestamp=int(NOW.timestamp()),
    )
    fakes.etsy_receipts.seed_receipt(
        ETSY_SHOP,
        Receipt(
            receipt_id=RECEIPT,
            status="Completed",
            is_paid=True,
            is_shipped=True,
            name="Sam Rivera",
            created_timestamp=int((NOW - timedelta(days=2)).timestamp()),
            updated_timestamp=int(NOW.timestamp()),
            transactions=(Transaction(transaction_id=1, title="Duck Tee, Gift"),),
            shipments=(shipment,),
        ),
    )

    shown = client.post("/api/follow-ups/sync").json()

    [row] = shown["follow_ups"]
    assert (row["receipt"], row["due"], row["product"]) == (RECEIPT, "shipped", "Duck Tee")
    assert row["parcels"] == [
        {
            "number": "9400",
            "carrier": "USPS",
            "url": "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400",
        }
    ]
    assert shown["sync_error"] is None
    assert shown["synced_at"] is not None


def test_a_server_without_the_follow_ups_job_cannot_check(workspace: Workspace) -> None:
    client = TestClient(create_app(workspace, clients=FakeClients().factories()))

    assert client.post("/api/follow-ups/sync").status_code == 503


def test_skipping_and_undoing(client: TestClient, store: FollowUpStore) -> None:
    _shipped(store)

    skipped = client.post(f"/api/follow-ups/{RECEIPT}/skip", json={"kind": "shipped"})
    assert skipped.status_code == 200
    assert _row(client)["group"] == "waiting"

    client.post(f"/api/follow-ups/{RECEIPT}/unskip", json={"kind": "shipped"})
    assert _row(client)["due"] == "shipped"


def test_marking_sent_by_hand(client: TestClient, store: FollowUpStore) -> None:
    _shipped(store)

    client.post(f"/api/follow-ups/{RECEIPT}/sent", json={"kind": "shipped"})

    assert store.require(RECEIPT).message("shipped").sent_at is not None
    assert _row(client)["label"] == "On the way"


def test_the_sellers_reading_queues_the_review_request(
    client: TestClient, store: FollowUpStore
) -> None:
    _checked_in(store, _reply("unclear"))

    shown = client.post(f"/api/follow-ups/{RECEIPT}/reading", json={"reading": "happy"})

    row = next(r for r in shown.json()["follow_ups"] if r["receipt"] == RECEIPT)
    assert (row["due"], row["reply"]["read_by"]) == ("review-request", "seller")
    assert "review" in row["message"]


def test_a_handled_reply_is_done(client: TestClient, store: FollowUpStore) -> None:
    _checked_in(store, _reply("unhappy"))

    client.post(f"/api/follow-ups/{RECEIPT}/handled")

    assert (_row(client)["group"], _row(client)["label"]) == ("done", "Handled")


def test_refusals_and_unknown_orders(client: TestClient, store: FollowUpStore) -> None:
    _shipped(store)

    assert client.post(f"/api/follow-ups/{RECEIPT}/handled").status_code == 422
    assert client.post("/api/follow-ups/1/skip", json={"kind": "shipped"}).status_code == 404


def test_the_messages_tab_gets_defaults_placeholders_and_a_sample(client: TestClient) -> None:
    shown = client.get("/api/follow-ups/messages").json()

    assert [t["kind"] for t in shown["templates"]] == ["shipped", "delivered", "review-request"]
    assert "{tracking_url}" in shown["templates"][0]["default_text"]
    assert {"name": "signature", "label": "Your name"} in shown["placeholders"]
    assert shown["sample"]["shop_name"] == "TakeAHikeTees"


def test_the_messages_are_saved_through_settings(client: TestClient) -> None:
    revision = client.get("/api/admin/settings").json()["revision"]

    saved = client.patch(
        "/api/admin/settings",
        json={
            "revision": revision,
            "changes": {
                "follow_ups": {
                    "signature": "Eli",
                    "delivered": {"after_days": 2, "text": "Hi {buyer_first_name}"},
                }
            },
        },
    )
    refused = client.patch(
        "/api/admin/settings",
        json={
            "revision": saved.json()["revision"],
            "changes": {"follow_ups": {"shipped": {"text": "{oops}"}}},
        },
    )

    assert saved.status_code == 200, saved.text
    assert saved.json()["follow_ups"]["delivered"] == {
        "send": True,
        "text": "Hi {buyer_first_name}",
        "after_days": 2,
    }
    assert refused.status_code == 422


# ---------------------------------------------------------------------------
# The extension, on a followed-up order


def test_the_panel_offers_the_handed_off_follow_up(
    client: TestClient, store: FollowUpStore
) -> None:
    _shipped(store)

    shown = client.get(f"/api/extension/orders/{RECEIPT}", params={"message": "shipped"}).json()

    assert (shown["status"], shown["state"], shown["label"]) == (
        None,
        "message_ready",
        "Shipped ready",
    )
    assert shown["message"]["kind"] == "shipped"
    assert shown["message"]["text"].startswith("Hi Sam,")
    assert (shown["next"], shown["order_url"], shown["group"]) == (
        "Send the shipped",
        f"/follow-ups?order={RECEIPT}",
        "needs_you",
    )


def test_the_panel_offers_the_due_follow_up_without_a_hand_off(
    client: TestClient, store: FollowUpStore
) -> None:
    _checked_in(store, _reply("happy"))

    shown = client.get(f"/api/extension/orders/{RECEIPT}").json()

    assert shown["message"]["kind"] == "review-request"


def test_the_panel_shows_a_reply_that_needs_the_seller(
    client: TestClient, store: FollowUpStore
) -> None:
    _checked_in(store, _reply("unhappy"))

    shown = client.get(f"/api/extension/orders/{RECEIPT}").json()

    assert (shown["state"], shown["message"]) == ("reply_captured", None)
    assert shown["reply"]["classification"] == "unhappy"
    assert "yourself" in shown["reply"]["action"]


def test_a_receipt_neither_custom_nor_followed_is_404(client: TestClient) -> None:
    assert client.get("/api/extension/orders/1").status_code == 404
    capture = client.post("/api/extension/messages", json={"receipt": 1, "messages": []})
    assert capture.status_code == 404
    sent = client.post(
        "/api/extension/sent", json={"receipt": 1, "message_id": "e1", "kind": None, "text": "Hi"}
    )
    assert sent.status_code == 404


def test_a_reply_captured_on_a_stock_order_is_recorded(
    client: TestClient, store: FollowUpStore
) -> None:
    _checked_in(store)
    message = {"id": "m9", "sender": "buyer", "text": "It's great", "at": NOW.isoformat()}

    captured = client.post(
        "/api/extension/messages", json={"receipt": RECEIPT, "messages": [message]}
    )

    assert captured.json()["recorded"] == ["m9"]
    assert store.require(RECEIPT).replies[-1].text == "It's great"


def test_a_follow_up_sent_on_etsy_is_marked_sent(client: TestClient, store: FollowUpStore) -> None:
    _shipped(store)
    body = {
        "receipt": RECEIPT,
        "message_id": "e1",
        "kind": "shipped",
        "text": "Hi Sam",
        "at": NOW.isoformat(),
    }

    sent = client.post("/api/extension/sent", json=body)

    assert sent.json() == {"status": None, "proof": None, "duplicate": False}
    assert store.require(RECEIPT).message("shipped") == SentOrSkipped(sent_at=NOW, message_id="e1")


def test_the_sellers_own_message_on_a_stock_order_changes_nothing(
    client: TestClient, store: FollowUpStore
) -> None:
    before = _shipped(store)

    sent = client.post(
        "/api/extension/sent",
        json={"receipt": RECEIPT, "message_id": "e1", "kind": None, "text": "Hi"},
    )

    assert sent.status_code == 200
    assert store.require(RECEIPT) == before


def test_the_popup_lists_follow_ups_with_the_message_to_hand_off(
    client: TestClient, store: FollowUpStore
) -> None:
    _shipped(store)

    shown = client.get("/api/extension/needs-you").json()

    assert shown["orders"] == [
        {
            "receipt": RECEIPT,
            "buyer_first_name": "Sam",
            "label": "Send shipped",
            "message": "shipped",
        }
    ]


@pytest.fixture
def custom_order(workspace_root: Path, workspace: Workspace) -> OrderStore:
    """A custom order that has shipped, so it has nothing of its own to send."""
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    orders = OrderStore(workspace)
    order = Order(
        receipt=RECEIPT,
        listing=LISTING,
        ordered_at=NOW - timedelta(days=5),
        buyer_first_name="Sam",
        variant=Variant(colour="Black", size="L"),
    )
    transitions.intake(orders, order, at=order.ordered_at)
    return orders


def test_a_custom_order_shows_its_own_panel_unless_a_follow_up_is_due_or_handed_off(
    client: TestClient, store: FollowUpStore, custom_order: OrderStore
) -> None:
    _shipped(store, custom=True, messages={"shipped": SentOrSkipped(sent_at=NOW)})
    own = client.get(f"/api/extension/orders/{RECEIPT}").json()
    handed = client.get(f"/api/extension/orders/{RECEIPT}", params={"message": "delivered"}).json()
    store.update(RECEIPT, lambda f: f.model_copy(update={"messages": {}}))
    due = client.get(f"/api/extension/orders/{RECEIPT}").json()

    assert (own["status"], own["order_url"]) == ("paid", f"/orders/{RECEIPT}")
    assert (handed["status"], handed["message"]["kind"]) == (None, "delivered")
    assert due["message"]["kind"] == "shipped"
