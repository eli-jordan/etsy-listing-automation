"""A gift's two names and the ship-by date over the API: what the order page and the Orders list
show, and how the app and the extension record a date moved on Etsy."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.follow_ups import FollowUp
from etsy_listings.core.orders.model import PrintifyShip
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.follow_ups import FollowUps

RECEIPT = 4271500002
NOW = datetime.now(UTC).replace(microsecond=0)
DUE = NOW + timedelta(hours=20)
ESTIMATE = NOW + timedelta(days=4)
PAGE = f"/api/orders/{RECEIPT}"
EXTENSION = f"/api/extension/orders/{RECEIPT}/ship-by"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace, tmp_path: Path) -> TestClient:
    FollowUps(workspace).save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=NOW - timedelta(days=5),
            buyer_first_name="Judy",
            buyer_name="Judy Rivera",
            buyer_name_looked_up=True,
            recipient_name="Monica Bell",
            is_gift=True,
            ship_by=DUE,
            printify_ship=PrintifyShip(status="in-production", ships_at=ESTIMATE),
        )
    )
    return TestClient(create_app(workspace, extension_dir=tmp_path))


def _row(client: TestClient) -> dict[str, object]:
    [row] = client.get("/api/orders").json()["orders"]
    return dict(row)


def test_the_list_and_the_page_name_the_etsy_buyer_and_the_recipient(
    client: TestClient,
) -> None:
    names = {"buyer": "Judy Rivera", "recipient": "Monica Bell"}

    assert _row(client)["people"] == names
    assert client.get(PAGE).json()["people"] == names


@pytest.mark.parametrize(
    ("known", "buyer"),
    [
        ({"buyer_name_looked_up": False, "is_gift": False}, "Judy"),
        ({"buyer_name_looked_up": False, "is_gift": True}, None),
        ({"buyer_name_looked_up": True, "is_gift": True}, "Judy"),
    ],
)
def test_a_gift_calls_nobody_the_buyer_until_etsy_names_them(
    client: TestClient, workspace: Workspace, known: dict[str, bool], buyer: str | None
) -> None:
    OrderStore(workspace).update(
        RECEIPT, lambda o: o.model_copy(update={"buyer_name": None, **known})
    )

    assert _row(client)["people"] == {"buyer": buyer, "recipient": "Monica Bell"}


def test_an_order_at_risk_offers_only_dates_after_printifys_estimate(client: TestClient) -> None:
    shown = client.get(PAGE).json()

    assert shown["next_step"]["kind"] == "ship_by"
    ship_by = shown["ship_by"]
    assert ship_by["risk"].startswith("Printify expects to ship it on")
    assert ship_by["can_extend"]
    assert all(datetime.fromisoformat(d) > ESTIMATE for d in ship_by["dates"])
    assert ship_by["suggested"] in ship_by["dates"]
    row = _row(client)
    assert row["ship_by_risk"] == ship_by["risk"]
    assert row["printify_ships_at"] == ship_by["printify_ships_at"]


def test_the_seller_says_they_moved_the_date_on_etsy(client: TestClient) -> None:
    to = DUE + timedelta(days=7)

    moved = client.post(f"{PAGE}/ship-by", json={"to": to.isoformat()}).json()
    refused = client.post(f"{PAGE}/ship-by", json={"to": (DUE + timedelta(days=30)).isoformat()})

    assert datetime.fromisoformat(moved["ship_by"]["due"]) == to
    assert datetime.fromisoformat(moved["ship_by"]["moved_from"]) == DUE
    assert (moved["ship_by"]["can_extend"], moved["ship_by"]["risk"]) == (False, None)
    assert datetime.fromisoformat(str(_row(client)["ship_by"])) == to
    assert refused.status_code == 422


@pytest.mark.parametrize(
    ("fields", "shown"),
    [
        pytest.param({"shipped_at": NOW}, (NOW, DUE), id="shipped"),
        pytest.param({"shipped_at": NOW, "ship_by": NOW}, (NOW, None), id="date replaced by Etsy"),
        pytest.param({"cancelled_at": NOW}, (None, None), id="cancelled"),
    ],
)
def test_the_list_says_when_an_order_shipped_and_by_when_it_had_to(
    client: TestClient,
    workspace: Workspace,
    fields: dict[str, datetime],
    shown: tuple[datetime | None, datetime | None],
) -> None:
    OrderStore(workspace).update(RECEIPT, lambda o: o.model_copy(update=fields))

    row = _row(client)

    dates = [row["shipped_at"], row["ship_by"]]
    assert tuple(datetime.fromisoformat(str(d)) if d else None for d in dates) == shown


def test_a_dismissed_warning_leaves_the_order_waiting(client: TestClient) -> None:
    shown = client.post(f"{PAGE}/ship-by/dismiss").json()

    assert (shown["ship_by"]["risk"], shown["group"]) == (None, "waiting")


def test_the_extension_fills_etsys_dialog_and_reports_the_date_it_took(client: TestClient) -> None:
    to = int((DUE + timedelta(days=7)).timestamp())

    filled = client.get(EXTENSION, params={"to": to}).json()
    reported = client.post(EXTENSION, json={"to": to})

    assert filled["to"] == to
    assert filled["note"].startswith("Hi Judy,")
    assert reported.status_code == 200
    due = client.get(PAGE).json()["ship_by"]["due"]
    assert int(datetime.fromisoformat(due).timestamp()) == to


def test_a_phone_gets_the_same_note_to_copy(client: TestClient) -> None:
    to = DUE + timedelta(days=7)

    copied = client.get(f"{PAGE}/ship-by/note", params={"to": to.isoformat()}).json()
    filled = client.get(EXTENSION, params={"to": int(to.timestamp())}).json()

    assert copied["note"].startswith("Hi Judy,")
    assert copied["note"] == filled["note"]


def test_an_order_the_app_doesnt_know_is_a_404(client: TestClient) -> None:
    missing = "/api/extension/orders/1/ship-by"

    assert client.get(missing, params={"to": 1}).status_code == 404
    assert client.post(missing, json={"to": 1}).status_code == 404
    assert client.post("/api/orders/1/ship-by/dismiss").status_code == 404
    assert (
        client.get("/api/orders/1/ship-by/note", params={"to": NOW.isoformat()}).status_code == 404
    )
