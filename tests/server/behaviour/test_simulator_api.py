"""The buyer simulator's server: a fake buyer checks out, the order is taken in at once, either
side writes in the conversation, and a tester skips ahead on the reply clock. A server that
isn't a simulator answers none of it."""

from __future__ import annotations

import io
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB, custom_design_jobs
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.application.simulator.clients import simulator_clients
from etsy_listings.core.application.simulator.state import SimulatorState
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.orders import OrderStore, Version, transitions
from etsy_listings.core.orders.ship_by import moved
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support.builders import FIXTURE_LISTING
from tests.support.clients import FakeClients
from tests.support.simulator import deployed_custom_listing

BASE = "http://localhost:8100"
FIRST = 9_000_000_001
PAGE = "<!doctype html><title>Buyer simulator</title>"


def _photo() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (320, 240), (150, 110, 70)).save(out, "PNG")
    return out.getvalue()


def _only(*names: str):
    def jobs(workspace: Workspace, clients: ClientFactories) -> Sequence[TimedJob]:
        return [job for job in custom_design_jobs(workspace, clients) if job.name in names]

    return jobs


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return deployed_custom_listing(workspace_root)


@pytest.fixture
def client(workspace: Workspace, tmp_path: Path) -> Iterator[TestClient]:
    page = tmp_path / "simulator.html"
    page.write_text(PAGE, encoding="utf-8")
    app = create_app(
        workspace,
        clients=simulator_clients(workspace.root, BASE),
        timed_jobs=_only(RECEIPTS_JOB, "deadlines"),
        simulator=SimulatorMode(base_url=BASE, page=page),
    )
    with TestClient(app) as served:
        yield served


def _buy(client: TestClient, **fields: str) -> int:
    form = {
        "listing": FIXTURE_LISTING,
        "buyer": "Maya Reyes",
        "country": "GB",
        "colour": "Black",
        "size": "M",
        "answers": '{"name": "Biscuit"}',
        "note": "A birthday present!",
        "photo_question": "photo",
        **fields,
    }
    response = client.post(
        "/api/simulator/purchases",
        data=form,
        files={"photo": ("biscuit.png", _photo(), "image/png")},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["taken_in"] is True
    return int(body["receipt"])


def test_the_app_points_its_etsy_links_at_the_simulator_where_it_was_opened(
    client: TestClient,
) -> None:
    """A phone on the network opens the simulator by the computer's address, not localhost."""
    shown = client.get("/api/app-config", headers={"host": "192.168.1.20:8100"}).json()

    assert shown == {
        "etsy_url": "http://192.168.1.20:8100",
        "simulator": True,
        "telemetry": False,
    }


def test_the_extension_hears_this_app_is_a_simulator_whose_pages_stand_in_for_etsy(
    client: TestClient,
) -> None:
    assert client.get("/api/extension/version").json()["simulator"] is True


def test_lists_the_deployed_custom_listings_a_buyer_can_buy(client: TestClient) -> None:
    [listing] = client.get("/api/simulator/listings").json()

    assert listing["name"] == FIXTURE_LISTING
    assert {(v["colour"], v["size"]) for v in listing["variants"]} == {
        ("Black", "S"),
        ("Black", "M"),
        ("White", "M"),
    }
    assert [(q["id"], q["type"], q["required"]) for q in listing["questions"]] == [
        ("photo", "photo", True),
        ("name", "text", False),
    ]


def test_a_purchase_is_taken_in_at_once_with_its_photo_answers_and_note(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client)

    assert receipt == FIRST
    order = OrderStore(workspace).require_custom(receipt)
    assert order.listing == FIXTURE_LISTING
    assert (order.variant.colour, order.variant.size) == ("Black", "M")
    assert order.answers == {"photo": "photo/1.jpg", "name": "Biscuit"}
    assert OrderStore(workspace).require(receipt).buyer_first_name == "Maya"
    assert order.status == "photo_check"
    photo = workspace.order_dir(receipt) / "photo" / "1.jpg"
    assert Image.open(photo).format == "JPEG"
    [note] = ConversationStore(workspace).load(receipt).messages()
    assert (note.at_checkout, note.text) == (True, "A birthday present!")

    [row] = client.get("/api/simulator").json()["conversations"]
    assert row["receipt"] == receipt
    assert row["buyer"] == "Maya Reyes"
    assert row["last_message"] == "A birthday present!"
    assert row["order"]["status"] == "photo_check"
    assert datetime.fromisoformat(row["ship_by"]) == OrderStore(workspace).require(receipt).ship_by


def test_refuses_a_variant_the_listing_does_not_offer(client: TestClient) -> None:
    response = client.post(
        "/api/simulator/purchases",
        data={
            "listing": FIXTURE_LISTING,
            "buyer": "Maya",
            "country": "GB",
            "colour": "White",
            "size": "S",
        },
    )
    assert response.status_code == 422
    assert "White in S" in response.json()["detail"]


def test_the_buyer_and_the_seller_write_in_the_conversation(client: TestClient) -> None:
    receipt = _buy(client)
    url = f"/api/simulator/conversations/{receipt}"

    sent = client.post(
        f"{url}/messages",
        data={"sender": "buyer", "text": "Here's a better photo"},
        files={"files": ("better.png", _photo(), "image/png")},
    )
    assert sent.status_code == 200, sent.text
    [file] = sent.json()["files"]
    assert client.get(file["url"]).content == _photo()
    assert client.get(url).json()["unread"] is True

    client.post(f"{url}/messages", data={"sender": "seller", "text": "Thanks, Maya!"})
    conversation = client.get(url).json()
    assert [(m["sender"], m["text"]) for m in conversation["messages"]] == [
        ("buyer", "Here's a better photo"),
        ("seller", "Thanks, Maya!"),
    ]
    assert conversation["unread"] is False

    assert client.post(f"{url}/messages", data={"sender": "buyer", "text": " "}).status_code == 422


def test_update_ship_by_date_moves_etsys_date_and_sends_the_note(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client)
    [row] = client.get("/api/simulator").json()["conversations"]
    to = datetime.fromisoformat(row["ship_by"]) + timedelta(days=7)

    answer = client.post(
        f"/api/simulator/conversations/{receipt}/ship-by",
        json={"to": to.isoformat(), "note": "Your order ships a week later."},
    )

    assert answer.status_code == 200, answer.text
    last = client.get(f"/api/simulator/conversations/{receipt}").json()["messages"][-1]
    assert (last["sender"], last["text"]) == ("seller", "Your order ships a week later.")
    [stored] = SimulatorState(workspace.root).read().receipts
    assert {t["expected_ship_date"] for t in stored["transactions"]} == {int(to.timestamp())}


def test_the_inbox_shows_the_ship_by_date_the_seller_moved_to(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client)
    store = OrderStore(workspace)
    original = store.require(receipt).ship_by
    assert original is not None
    to = original + timedelta(days=5)
    store.update(
        receipt,
        lambda o: o.model_copy(update={"ship_by_change": moved(o, to, datetime.now(UTC))}),
    )

    [row] = client.get("/api/simulator").json()["conversations"]

    assert datetime.fromisoformat(row["ship_by"]) == to


def test_marks_conversations_read_and_unread_as_the_inbox_toolbar_does(client: TestClient) -> None:
    receipt = _buy(client)
    url = f"/api/simulator/conversations/{receipt}"

    client.post("/api/simulator/conversations/mark", json={"receipts": [receipt], "unread": True})
    assert client.get(url).json()["unread"] is True
    client.post("/api/simulator/conversations/mark", json={"receipts": [receipt], "unread": False})
    assert client.get(url).json()["unread"] is False


def test_skipping_ahead_drafts_the_reminder_then_prints_anyway(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client)
    url = f"/api/simulator/conversations/{receipt}/skip-deadline"
    assert client.post(url).status_code == 422

    _send_a_proof(workspace, receipt)
    first = client.post(url).json()
    assert first == {"deadline": "reminder", "ran": True}
    assert OrderStore(workspace).require_custom(receipt).status == "silent"

    second = client.post(url).json()
    assert second == {"deadline": "print_anyway", "ran": True}
    assert OrderStore(workspace).require_custom(receipt).status == "approved"


def _send_a_proof(workspace: Workspace, receipt: int) -> None:
    store = OrderStore(workspace)
    now = datetime.now(UTC)
    transitions.photo_checked(store, receipt, problem=None, at=now)
    version = Version(id="v1", model="nano-banana-2.1", made_at=now)
    store.update_custom(receipt, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, receipt, at=now)
    transitions.version_picked(store, receipt, version="v1", at=now)
    transitions.proof_sent(store, receipt, at=now, settings=CustomDesignsSettings())


@pytest.mark.parametrize(
    "path",
    [
        "/messages",
        f"/messages/{FIRST}",
        f"/your/orders/sold?order_id={FIRST}",
        "/simulator/purchase",
    ],
)
def test_serves_its_pages_at_etsys_paths(client: TestClient, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    assert response.text == PAGE


def test_a_server_that_is_not_a_simulator_answers_none_of_it(workspace: Workspace) -> None:
    app = create_app(workspace, clients=FakeClients().factories())
    client = TestClient(app)

    assert client.get("/api/simulator").status_code == 404
    assert client.get("/api/simulator/conversations/1").status_code == 404
    assert "image" not in client.get("/simulator/uploads/00001.jpg").headers.get("content-type", "")
    assert client.get("/api/app-config").json() == {
        "etsy_url": "https://www.etsy.com",
        "simulator": False,
        "telemetry": False,
    }
