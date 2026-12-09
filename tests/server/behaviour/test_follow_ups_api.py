"""Order follow-ups over HTTP: the Orders page's rows for them, the order page's routes, and
the extension's routes for an order the app follows up, regular or custom. Nothing here sends
on Etsy."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB, custom_design_jobs
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.follow_up_jobs import follow_up_jobs
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient
from etsy_listings.core.clients.etsy.models import MarketListing
from etsy_listings.core.clients.etsy.receipts import Receipt, ReceiptShipment, Transaction
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.conversations import ConversationStore, Entry, FollowUpRead, Message
from etsy_listings.core.follow_ups import FollowUp, ReplyTurn, SentOrSkipped
from etsy_listings.core.follow_ups.model import Item
from etsy_listings.core.orders import OrderStore, Parcel, transitions
from etsy_listings.core.orders.runs import AgentThread, save_order_thread
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import set_etsy_shop_id
from tests.support.clients import FakeClients
from tests.support.follow_ups import FollowUps
from tests.support.print_files import finishing_order, key_design

ETSY_SHOP = 67961328
RECEIPT = 4270000001
NOW = datetime.now(UTC)
BUILD = "1db59937-20261202200230"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, ETSY_SHOP)
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def market() -> FakeEtsyMarketClient:
    return FakeEtsyMarketClient()


@pytest.fixture
def fakes(market: FakeEtsyMarketClient) -> FakeClients:
    return FakeClients(etsy_market=market)


def _order_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    """The receipts job, which takes every order in (ADR-0070), and the follow-ups' jobs."""
    receipts = [job for job in custom_design_jobs(workspace, clients) if job.name == RECEIPTS_JOB]
    return (*receipts, *follow_up_jobs(workspace, clients))


@pytest.fixture
def client(workspace: Workspace, fakes: FakeClients, tmp_path: Path) -> TestClient:
    folder = tmp_path / "chrome"
    folder.mkdir()
    (folder / "build.json").write_bytes(json.dumps({"version": BUILD}).encode())
    app = create_app(
        workspace, clients=fakes.factories(), extension_dir=folder, timed_jobs=_order_jobs
    )
    return TestClient(app, headers={"X-Extension-Version": BUILD})


@pytest.fixture
def store(workspace: Workspace) -> FollowUps:
    return FollowUps(workspace)


def _shipped(store: FollowUps, receipt: int = RECEIPT, **fields: object) -> FollowUp:
    found = FollowUp(
        receipt=receipt,
        ordered_at=NOW - timedelta(days=3),
        buyer_first_name="Sam",
        shipped_at=NOW - timedelta(hours=2),
        **fields,
    )
    store.save(found)
    return found


def _checked_in(store: FollowUps, *replies: list[Entry], receipt: int = RECEIPT) -> FollowUp:
    for said in replies:
        ConversationStore(store.workspace).append(receipt, *said)
    return _shipped(
        store,
        receipt,
        delivered_at=NOW - timedelta(days=2),
        messages={
            "shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3)),
            "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
        },
        replies=[ReplyTurn(message_id="m1") for _ in replies],
    )


def _reply(reading: str | None = None) -> list[Entry]:
    """The buyer's reply in the conversation, with the AI's reading when it has one."""
    at = NOW - timedelta(hours=1)
    said: list[Entry] = [
        Message(message_id="m1", sender="buyer", text="Love it!", at=at, recorded_at=at)
    ]
    if reading is not None:
        read = {"at": at, "recorded_at": at, "messages": ["m1"], "by": "ai", "value": reading}
        said.append(FollowUpRead.model_validate(read))
    return said


def _page(client: TestClient, receipt: int = RECEIPT) -> dict:
    return client.get(f"/api/orders/{receipt}").json()


def _row(client: TestClient, receipt: int = RECEIPT) -> dict:
    """The order page's follow-up part."""
    return _page(client, receipt)["follow_up"]


def _listed(client: TestClient) -> dict[int, dict]:
    return {r["receipt"]: r for r in client.get("/api/orders").json()["orders"]}


# ---------------------------------------------------------------------------
# The Orders page


def _stage(row: dict, name: str) -> tuple[str, str | None, datetime | None]:
    [found] = [s for s in row["stages"] if s["name"] == name]
    at = datetime.fromisoformat(found["at"]) if found["at"] else None
    return found["state"], found["note"], at


def test_a_regular_row_carries_its_stages_with_what_happened_and_when(
    client: TestClient, store: FollowUps
) -> None:
    shipped = _shipped(store, parcels=[Parcel(number="1Z9", carrier="UPS")])

    row = _listed(client)[RECEIPT]

    assert [s["name"] for s in row["stages"]] == [
        "Ordered",
        "Shipped",
        "Delivered",
        "Check-in",
        "Review",
    ]
    assert _stage(row, "Ordered") == ("done", "Paid", shipped.ordered_at)
    assert _stage(row, "Shipped") == ("done", "UPS", shipped.shipped_at)
    assert _stage(row, "Delivered") == ("now", None, None)


def test_regular_orders_list_with_the_message_due_and_count_as_needing_you(
    client: TestClient, store: FollowUps
) -> None:
    _shipped(store)
    _shipped(store, RECEIPT + 1, delivered_at=NOW - timedelta(days=2))
    _checked_in(store, _reply("unhappy"), receipt=RECEIPT + 2)
    _shipped(store)
    store.save(FollowUp(receipt=RECEIPT + 3, ordered_at=NOW, buyer_first_name="Lee"))

    shown = client.get("/api/orders").json()
    rows = _listed(client)

    assert shown["needs_you"] == 2
    shipped = rows[RECEIPT]
    assert (shipped["custom"], shipped["phase"], shipped["status"], shipped["group"]) == (
        False,
        "follow_ups",
        None,
        "needs_you",
    )
    assert (shipped["label"], shipped["tone"]) == ("Send shipped note", "accent")
    assert (shipped["follow_up"]["standing"], shipped["follow_up"]["due"]) == ("due", "shipped")
    assert shipped["follow_up"]["message"].startswith("Hi Sam,")
    assert rows[RECEIPT + 1]["label"] == "Send check-in"
    unhappy = rows[RECEIPT + 2]
    assert (unhappy["group"], unhappy["label"], unhappy["tone"], unhappy["next"]) == (
        "done",
        "Closed",
        "neutral",
        "Sam's reply isn't happy",
    )
    assert (unhappy["follow_up"]["standing"], unhappy["follow_up"]["reply_action"]) == (
        "closed",
        None,
    )
    waiting = rows[RECEIPT + 3]
    assert (waiting["group"], waiting["label"], waiting["follow_up"]["due"]) == (
        "waiting",
        "Waiting to ship",
        None,
    )


def test_a_custom_order_lists_by_its_follow_ups_once_it_ships(
    client: TestClient, store: FollowUps, workspace: Workspace
) -> None:
    orders = OrderStore(workspace)
    finishing_order(orders, RECEIPT, key_design())
    transitions.printify_status(orders, RECEIPT, status="on_hold", printify_order_id="p1", at=NOW)
    _shipped(store)
    before = _listed(client)[RECEIPT]
    page_before = client.get(f"/api/orders/{RECEIPT}").json()
    tracking = Parcel(carrier="USPS", number="9400")
    transitions.shipment(orders, RECEIPT, parcel=tracking, at=NOW)
    after = _listed(client)[RECEIPT]
    page_after = client.get(f"/api/orders/{RECEIPT}").json()

    assert (before["custom"], before["phase"], before["follow_up"]) == (True, "custom", None)
    assert (after["custom"], after["phase"], after["label"], after["group"]) == (
        True,
        "follow_ups",
        "Send shipped note",
        "needs_you",
    )
    assert (page_before["phase"], page_after["phase"]) == ("custom", "follow_ups")
    assert after["follow_up"]["due"] == "shipped"
    assert [s["name"] for s in before["stages"]][-1] == "Shipped"
    assert after["stages"] == page_after["stages"]
    assert [s["name"] for s in after["stages"]][4:] == [
        "Shipped",
        "Delivered",
        "Check-in",
        "Review",
    ]
    assert _stage(after, "Shipped")[:2] == ("done", "USPS")
    assert len(_listed(client)) == 1


@pytest.mark.parametrize(
    ("etsy_title", "title"),
    [
        (
            "In The End It Doesn&#39;t Even Compile T-Shirt",
            "In The End It Doesn't Even Compile T-Shirt",
        ),
        ("R&amp;D &amp;amp; Debugging Tee", "R&D &amp; Debugging Tee"),
    ],
)
def test_saved_order_titles_show_as_plain_text(
    client: TestClient, store: FollowUps, etsy_title: str, title: str
) -> None:
    _shipped(store, items=[Item(transaction_id=1, title=f"{etsy_title}, Gift")])

    assert _listed(client)[RECEIPT]["listing"] == title
    shown = _row(client)
    assert shown["product"] == title
    assert shown["items"][0]["title"] == f"{title}, Gift"


def test_the_order_page_gets_the_follow_up_with_its_timeline(
    client: TestClient, store: FollowUps
) -> None:
    _checked_in(store, _reply("unhappy"))

    page = _page(client)
    shown = page["follow_up"]

    assert (shown["standing"], shown["group"], shown["label"], shown["tone"]) == (
        "closed",
        "done",
        "Closed",
        "neutral",
    )
    assert (shown["reply_action"], shown["reply"]["text"]) == (None, "Love it!")
    assert [s["title"] for s in shown["steps"]] == [
        "Shipped",
        "Delivered check-in",
        "Review request",
    ]
    assert (page["receipt"], page["phase"], page["custom"], page["ended"]) == (
        RECEIPT,
        "follow_ups",
        None,
        False,
    )
    assert [e["title"] for e in page["entries"]] == ["Ordered", "Delivered", "Shipped", None]
    assert len(page["timeline"]) == 3, "the order page's event stream picks up after its facts"
    reply = page["entries"][-1]
    assert (reply["id"], reply["who"], reply["message"], reply["reply_reading"]) == (
        "m1",
        "Sam",
        "Love it!",
        "unhappy",
    )
    assert [(s["name"], s["state"]) for s in page["stages"]] == [
        ("Ordered", "done"),
        ("Shipped", "done"),
        ("Delivered", "done"),
        ("Check-in", "done"),
        ("Review", "skipped"),
    ]
    assert client.get("/api/orders/1").status_code == 404


def test_sync_reads_etsy_for_follow_ups_too(client: TestClient, fakes: FakeClients) -> None:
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

    shown = client.post("/api/orders/sync").json()

    [listed] = shown["orders"]
    assert (listed["receipt"], listed["listing"]) == (RECEIPT, "Duck Tee")
    row = _row(client)
    assert (row["due"], row["product"]) == ("shipped", "Duck Tee")
    assert row["parcels"] == [
        {
            "number": "9400",
            "carrier": "USPS",
            "url": "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400",
        }
    ]
    assert shown["sync_error"] is None
    assert shown["synced_at"] is not None


def test_a_server_without_the_order_jobs_cannot_sync(workspace: Workspace) -> None:
    client = TestClient(create_app(workspace, clients=FakeClients().factories()))

    assert client.post("/api/orders/sync").status_code == 503


def test_sync_backfills_listing_images_for_existing_orders(
    client: TestClient, store: FollowUps, market: FakeEtsyMarketClient
) -> None:
    image = "https://i.etsystatic.com/il_570xN.123.jpg"
    market.seed_listing(MarketListing(listing_id=555, shop_id=ETSY_SHOP, image_url=image))
    first = Item(transaction_id=1, listing_id=555)
    missing = Item(transaction_id=2, listing_id=999)
    _shipped(store, items=[first, missing])
    _shipped(store, RECEIPT + 1, items=[first])

    shown = client.post("/api/orders/sync").json()

    assert [row["listing_image_url"] for row in shown["orders"]] == [image, image]
    assert [item["listing_image_url"] for item in _row(client)["items"]] == [image, None]
    assert market.count("listings_by_ids") == 1

    market.fail("listings_by_ids", EtsyApiError(503, error="temporarily unavailable"))
    assert client.post("/api/orders/sync").status_code == 200
    assert _listed(client)[RECEIPT]["listing_image_url"] == image


def test_skipping_and_undoing(client: TestClient, store: FollowUps) -> None:
    _shipped(store)

    skipped = client.post(f"/api/follow-ups/{RECEIPT}/skip", json={"kind": "shipped"})
    assert skipped.status_code == 200
    assert skipped.json()["follow_up"]["group"] == "waiting"
    assert skipped.json()["follow_up"]["steps"][0]["skipped"] == "seller"

    client.post(f"/api/follow-ups/{RECEIPT}/unskip", json={"kind": "shipped"})
    assert _row(client)["due"] == "shipped"


def test_marking_sent_by_hand(client: TestClient, store: FollowUps) -> None:
    _shipped(store)

    client.post(f"/api/follow-ups/{RECEIPT}/sent", json={"kind": "shipped"})

    sent = store.require(RECEIPT).message("shipped")
    assert sent.sent_at is not None
    [marked] = ConversationStore(store.workspace).load(RECEIPT).sends()
    assert (marked.kind, marked.how, marked.message_id) == ("shipped", "marked", None)
    assert (marked.text or "").startswith("Hi Sam,")
    page = _page(client)
    assert page["follow_up"]["label"] == "On the way"
    [entry] = [e for e in page["entries"] if e["kind"] == "seller_message"]
    assert (entry["tag"], entry["message"]) == ("Shipped note", marked.text)


def test_the_sellers_reading_queues_the_review_request(
    client: TestClient, store: FollowUps
) -> None:
    _checked_in(store, _reply("unclear"))

    shown = client.post(f"/api/follow-ups/{RECEIPT}/reading", json={"reading": "happy"})

    row = shown.json()["follow_up"]
    assert (row["due"], row["reply"]["read_by"]) == ("review-request", "seller")
    assert "review" in row["message"]


def test_the_seller_can_prepare_a_review_request_while_waiting(
    client: TestClient, store: FollowUps
) -> None:
    _checked_in(store)
    route = f"/api/follow-ups/{RECEIPT}/prepare-review-request"
    panel = f"/api/extension/orders/{RECEIPT}?message=review-request"
    assert _listed(client)[RECEIPT]["follow_up"]["can_prepare_review_request"] is True
    assert client.get(panel).json()["message"] is None

    prepared = client.post(route)
    assert prepared.status_code == 200
    row = prepared.json()["follow_up"]
    assert row["due"] == "review-request"
    assert row["message"].startswith("Hi Sam,")
    assert row["reply"] is None
    assert client.get(panel).json()["message"]["kind"] == "review-request"
    assert client.post(route).json()["follow_up"]["due_since"] == row["due_since"]
    assert not store.require(RECEIPT).message("review-request").settled

    message = {"id": "m9", "sender": "buyer", "text": "It hasn't arrived.", "at": NOW.isoformat()}
    client.post("/api/extension/messages", json={"receipt": RECEIPT, "messages": [message]})
    assert _row(client)["due"] is None
    assert client.get(panel).json()["message"] is None
    assert client.post(route).status_code == 422


def test_a_t3_turn_records_its_reading_and_the_row_links_its_thread(
    client: TestClient, store: FollowUps
) -> None:
    _checked_in(store, _reply())
    thread = AgentThread(thread_id="t-1", link="http://t3/t-1")
    save_order_thread(store.workspace, RECEIPT, thread)

    read = client.post(
        f"/api/follow-ups/{RECEIPT}/agent-reading",
        json={"message_id": "m1", "reading": "unhappy", "note": "too small"},
    )
    missing = client.post(
        f"/api/follow-ups/{RECEIPT}/agent-reading",
        json={"message_id": "nope", "reading": "happy"},
    )

    assert read.status_code == 200, read.text
    row = read.json()["follow_up"]
    assert (row["standing"], row["thread_link"]) == ("closed", "http://t3/t-1")
    assert row["reply"]["read_by"] == "ai"
    assert missing.status_code == 404


def test_refusals_and_unknown_orders(client: TestClient, store: FollowUps) -> None:
    _shipped(store)

    reading = client.post(f"/api/follow-ups/{RECEIPT}/reading", json={"reading": "happy"})
    assert reading.status_code == 422
    assert client.post("/api/follow-ups/1/skip", json={"kind": "shipped"}).status_code == 404


def test_the_messages_tab_gets_defaults_and_placeholders(client: TestClient) -> None:
    shown = client.get("/api/follow-ups/messages").json()

    assert [t["kind"] for t in shown["templates"]] == ["shipped", "delivered", "review-request"]
    assert "{tracking_url}" in shown["templates"][0]["default_text"]
    assert {"name": "signature", "label": "Your name"} in shown["placeholders"]


def test_the_preview_fills_a_sample_order(client: TestClient) -> None:
    filled = client.post(
        "/api/follow-ups/messages/preview",
        json={"text": "Hi {buyer_first_name}\nSigned {signature}\nFrom {shop_name}"},
    )
    refused = client.post("/api/follow-ups/messages/preview", json={"text": "Hi {oops}"})

    assert filled.status_code == 200, filled.text
    assert filled.json() == {
        "lines": [
            [
                {"text": "Hi ", "placeholder": None},
                {"text": "Sam", "placeholder": "buyer_first_name"},
            ],
            [
                {"text": "From ", "placeholder": None},
                {"text": "TakeAHikeTees", "placeholder": "shop_name"},
            ],
        ],
        "dropped": 1,
    }
    assert refused.status_code == 422
    assert "{oops}" in refused.json()["detail"]


def test_the_messages_take_their_text_from_common_copy_files(
    client: TestClient, workspace: Workspace
) -> None:
    shown = client.get("/api/follow-ups/messages").json()
    [shipped] = [f for f in shown["files"] if f["ref"] == shown["templates"][0]["default_ref"]]

    saved = client.put(
        "/api/follow-ups/files",
        json={"ref": shipped["ref"], "text": "On its way: {tracking_url}", "revision": "absent"},
    )
    stale = client.put(
        "/api/follow-ups/files",
        json={"ref": shipped["ref"], "text": "Again", "revision": "absent"},
    )
    missing = client.put(
        "/api/follow-ups/files",
        json={"ref": "common-copy/follow_up_messages/gone.md", "text": "Hi", "revision": "absent"},
    )
    made = client.post("/api/follow-ups/files", json={"kind": "shipped", "text": "Hi {oops}"})
    created = client.post("/api/follow-ups/files", json={"kind": "shipped", "text": "Hi there"})

    assert shipped["ref"] == "common-copy/follow_up_messages/shipped.md"
    assert shipped["kinds"] == ["shipped"]
    assert saved.status_code == 200, saved.text
    file = workspace.root / "common-copy" / "follow_up_messages" / "shipped.md"
    assert file.read_text(encoding="utf-8").endswith("---\nOn its way: {tracking_url}\n")
    assert stale.status_code == 412
    assert missing.status_code == 404
    assert made.status_code == 422
    assert created.json()["ref"] == "common-copy/follow_up_messages/shipped-2.md"
    refs = [f["ref"] for f in client.get("/api/follow-ups/messages").json()["files"]]
    assert "common-copy/follow_up_messages/shipped-2.md" in refs


def test_the_send_switches_and_the_delay_are_saved_through_settings(client: TestClient) -> None:
    revision = client.get("/api/admin/settings").json()["revision"]

    saved = client.patch(
        "/api/admin/settings",
        json={
            "revision": revision,
            "changes": {
                "follow_ups": {
                    "signature": "Eli",
                    "delivered": {"after_days": 2},
                    "shipped": {"ref": "common-copy/follow_up_messages/shipped-2.md"},
                }
            },
        },
    )

    assert saved.status_code == 200, saved.text
    assert saved.json()["follow_ups"]["delivered"] == {"send": True, "ref": None, "after_days": 2}
    assert saved.json()["follow_ups"]["shipped"]["ref"].endswith("shipped-2.md")


# ---------------------------------------------------------------------------
# The extension, on a followed-up order


def test_the_panel_offers_the_handed_off_follow_up(client: TestClient, store: FollowUps) -> None:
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
        f"/orders/{RECEIPT}",
        "needs_you",
    )


def test_a_receipt_neither_custom_nor_followed_is_404(client: TestClient) -> None:
    assert client.get("/api/extension/orders/1").status_code == 404
    capture = client.post("/api/extension/messages", json={"receipt": 1, "messages": []})
    assert capture.status_code == 404
    sent = client.post(
        "/api/extension/sent", json={"receipt": 1, "message_id": "e1", "kind": None, "text": "Hi"}
    )
    assert sent.status_code == 404


def test_a_reply_captured_on_a_stock_order_is_recorded(
    client: TestClient, store: FollowUps
) -> None:
    _checked_in(store)
    message = {"id": "m9", "sender": "buyer", "text": "It's great", "at": NOW.isoformat()}

    captured = client.post(
        "/api/extension/messages",
        json={"receipt": RECEIPT, "messages": [message], "conversation_id": 1489203317},
    )

    assert captured.json()["recorded"] == ["m9"]
    assert store.require(RECEIPT).replies[-1].message_id == "m9"
    assert ConversationStore(store.workspace).load(RECEIPT).messages()[-1].text == "It's great"
    assert store.require(RECEIPT).conversation_id == 1489203317


def test_a_follow_up_sent_on_etsy_is_marked_sent(client: TestClient, store: FollowUps) -> None:
    _shipped(store)
    inserted = client.get(f"/api/extension/orders/{RECEIPT}?message=shipped").json()["message"]
    body = {
        "receipt": RECEIPT,
        "message_id": "e1",
        "kind": "shipped",
        "text": inserted["text"],
        "at": NOW.isoformat(),
    }

    sent = client.post("/api/extension/sent", json=body)

    assert sent.json() == {"status": None, "proof": None, "duplicate": False}
    assert store.require(RECEIPT).message("shipped") == SentOrSkipped(sent_at=NOW, message_id="e1")
    said = ConversationStore(store.workspace).load(RECEIPT)
    assert [(m.message_id, m.text) for m in said.messages()] == [("e1", inserted["text"])]
    assert [(s.kind, s.message_id, s.how) for s in said.sends()] == [("shipped", "e1", "extension")]


def test_the_popup_lists_follow_ups_with_the_message_to_hand_off(
    client: TestClient, store: FollowUps
) -> None:
    _shipped(store)

    shown = client.get("/api/extension/needs-you").json()

    assert shown["orders"] == [
        {
            "receipt": RECEIPT,
            "buyer_first_name": "Sam",
            "label": "Send shipped note",
            "message": "shipped",
        }
    ]


def test_a_reply_to_a_shipped_custom_orders_check_in_is_read_by_its_follow_up(
    client: TestClient, store: FollowUps, workspace: Workspace
) -> None:
    orders = OrderStore(workspace)
    finishing_order(orders, RECEIPT, key_design())
    transitions.printify_status(orders, RECEIPT, status="on_hold", printify_order_id="p1", at=NOW)
    transitions.shipment(orders, RECEIPT, parcel=Parcel(carrier="USPS", number="9400"), at=NOW)
    _shipped(
        store,
        delivered_at=NOW - timedelta(days=2),
        messages={
            "shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3)),
            "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
        },
    )
    message = {"id": "m9", "sender": "buyer", "text": "Love it!", "at": NOW.isoformat()}

    captured = client.post(
        "/api/extension/messages", json={"receipt": RECEIPT, "messages": [message]}
    )
    reading = {"message_id": "m9", "reading": "happy", "note": "Pleased"}
    client.post(f"/api/follow-ups/{RECEIPT}/agent-reading", json=reading)
    shown = client.get(f"/api/extension/orders/{RECEIPT}").json()

    assert (captured.json()["recorded"], captured.json()["classify_run"]) == (["m9"], None)
    assert ConversationStore(workspace).load(RECEIPT).known("m9")
    assert not [e for e in orders.events(RECEIPT) if "Love it!" in e.model_dump_json()]
    assert (shown["status"], shown["state"]) == ("shipped", "message_ready")
    assert shown["message"]["kind"] == "review-request"
