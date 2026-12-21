"""The buyer simulator's order controls: a stock or custom order driven through Printify and
Etsy (approve, ship, deliver, review, cancel) and the follow-ups' waits skipped, each running
the jobs that notice it, so the follow-ups follow."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB, custom_design_jobs
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.follow_up_jobs import follow_up_jobs
from etsy_listings.core.application.scheduler import Scheduler, TimedJob
from etsy_listings.core.application.simulator.clients import (
    StoredPrintifyOrderClient,
    simulator_clients,
)
from etsy_listings.core.clients.printify.orders import Order, OrderLineItem, OrderMetadata
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support.builders import FIXTURE_LISTING, set_shop_id
from tests.support.follow_ups import FollowUps
from tests.support.simulator import STOCK_LISTING, deployed_custom_listing, deployed_stock_listing

BASE = "http://localhost:8100"
PRINTIFY_SHOP = 7_000_001
JOBS = ("etsy_receipts", "printify_orders", "follow_ups")


def _jobs(workspace: Workspace, clients: ClientFactories) -> Sequence[TimedJob]:
    every = [*custom_design_jobs(workspace, clients), *follow_up_jobs(workspace, clients)]
    return [job for job in every if job.name in JOBS]


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    deployed_stock_listing(workspace_root)
    set_shop_id(workspace_root, PRINTIFY_SHOP)
    return deployed_custom_listing(workspace_root)


@pytest.fixture
def client(workspace: Workspace, tmp_path: Path) -> Iterator[TestClient]:
    page = tmp_path / "simulator.html"
    page.write_text("<!doctype html>", encoding="utf-8")
    app = create_app(
        workspace,
        clients=simulator_clients(workspace.root, BASE),
        timed_jobs=_jobs,
        simulator=SimulatorMode(base_url=BASE, page=page),
    )
    with TestClient(app) as served:
        yield served


def _buy(client: TestClient, listing: str, **fields: str) -> int:
    form = {
        "listing": listing,
        "buyer": "Sam Rivera",
        "country": "US",
        "colour": "Black",
        "size": "M",
        **fields,
    }
    response = client.post("/api/simulator/purchases", data=form)
    assert response.status_code == 200, response.text
    return int(response.json()["receipt"])


def _controls(client: TestClient, receipt: int) -> dict:
    return client.get(f"/api/simulator/orders/{receipt}").json()


def _actions(client: TestClient, receipt: int) -> list[str]:
    return [a["action"] for a in _controls(client, receipt)["actions"]]


def _do(client: TestClient, receipt: int, action: str, **body: object) -> dict:
    response = client.post(f"/api/simulator/orders/{receipt}/{action}", json=body or None)
    assert response.status_code == 200, response.text
    return response.json()


def test_both_kinds_of_listing_can_be_bought(client: TestClient) -> None:
    listed = {item["name"]: item["custom"] for item in client.get("/api/simulator/listings").json()}

    assert listed == {FIXTURE_LISTING: True, STOCK_LISTING: False}


def test_a_stock_order_is_driven_from_purchase_to_review(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client, STOCK_LISTING)
    store = FollowUps(workspace)

    shown = _controls(client, receipt)
    assert shown["custom"] is False
    assert shown["etsy"] == "Paid"
    assert shown["follow_up"]["label"] == "Approve in Printify"
    assert _actions(client, receipt) == ["approve", "cancel"]
    assert store.require(receipt).items[0].listing == STOCK_LISTING

    order = client.get(f"/api/orders/{receipt}").json()["follow_up"]
    assert order["group"] == "needs_you"
    assert order["printify_approval_url"].startswith(
        f"https://printify.com/app/store/{PRINTIFY_SHOP}/"
    )
    listed = next(
        row for row in client.get("/api/orders").json()["orders"] if row["receipt"] == receipt
    )
    assert listed["next_step"]["kind"] == "printify_approval"
    assert listed["next_step"]["primary"]["url"] == order["printify_approval_url"]

    assert client.post(f"/api/simulator/orders/{receipt}/ship").status_code == 422
    _do(client, receipt, "approve")
    assert _actions(client, receipt) == ["ship", "cancel"]
    assert _controls(client, receipt)["follow_up"]["label"] == "Waiting to ship"
    assert client.get(f"/api/orders/{receipt}").json()["follow_up"]["printify_approval_url"] is None

    shipped = _do(client, receipt, "ship")
    assert shipped["ran"] == ["printify_orders", "etsy_receipts", "follow_ups"]
    assert _controls(client, receipt)["follow_up"]["label"] == "Send shipped note"
    assert _actions(client, receipt) == ["deliver", "review", "skip-wait"]

    _do(client, receipt, "deliver")
    assert store.require(receipt).delivered_at is not None
    assert _controls(client, receipt)["follow_up"]["label"] == "Delivered"

    _do(client, receipt, "skip-wait")
    assert _controls(client, receipt)["follow_up"]["label"] == "Send check-in"
    moved = store.require(receipt)
    assert moved.shipped_at is not None
    assert moved.delivered_at is not None
    assert moved.ordered_at <= moved.shipped_at <= moved.delivered_at

    _do(client, receipt, "review", rating=4, text="Lovely")
    assert store.require(receipt).review is not None
    assert _controls(client, receipt)["follow_up"]["label"] == "Reviewed"
    assert "review" not in _actions(client, receipt)


def test_the_reply_wait_and_the_delivery_wait_can_be_skipped(
    client: TestClient, workspace: Workspace
) -> None:
    lost = _buy(client, STOCK_LISTING)
    _do(client, lost, "approve")
    _do(client, lost, "ship")
    client.post(f"/api/follow-ups/{lost}/sent", json={"kind": "shipped"})
    unanswered = _buy(client, STOCK_LISTING)
    _do(client, unanswered, "approve")
    _do(client, unanswered, "ship")
    _do(client, unanswered, "deliver")
    _do(client, unanswered, "skip-wait")
    client.post(f"/api/follow-ups/{unanswered}/sent", json={"kind": "delivered"})

    _do(client, lost, "skip-wait")
    _do(client, unanswered, "skip-wait")

    assert _controls(client, lost)["follow_up"]["label"] == "No delivery reported"
    assert _controls(client, unanswered)["follow_up"]["label"] == "No reply"


def test_a_cancelled_stock_order_is_done(client: TestClient) -> None:
    receipt = _buy(client, STOCK_LISTING)
    _do(client, receipt, "approve")

    cancelled = _do(client, receipt, "cancel")

    shown = _controls(client, receipt)
    assert cancelled["text"] == "Etsy cancelled the order; Printify won't cancel one in-production."
    assert (shown["etsy"], shown["printify"]) == ("Cancelled", "In production")
    assert shown["follow_up"]["label"] == "Cancelled"
    assert shown["actions"] == []


def test_a_custom_order_can_skip_its_design(client: TestClient, workspace: Workspace) -> None:
    receipt = _buy(client, FIXTURE_LISTING, skip_design="true")

    order = OrderStore(workspace).require_custom(receipt)
    assert (order.status, order.current_version) == ("approved", "v1")
    assert (workspace.order_dir(receipt) / "versions" / "v1.png").is_file()
    assert _controls(client, receipt)["custom"] is True


@pytest.mark.parametrize("step", ["intake", "run_requested"])
def test_a_receipts_run_while_the_design_is_skipped_leaves_the_order_to_the_stand_in(
    client: TestClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch, step: str
) -> None:
    """The receipts job runs on its own schedule, first at start-up: one that reads the
    receipts while the stand-in is approving the order must not take it in as well."""
    scheduler: Scheduler = client.app.state.services.scheduler  # type: ignore[attr-defined]  # -- Starlette's untyped state
    scheduler.run_now(RECEIPTS_JOB)
    real = getattr(transitions, step)
    ran: list[bool] = []

    def receipts_run_first(*args: object, **kwargs: object) -> object:
        monkeypatch.setattr(transitions, step, real)
        ran.append(scheduler.run_now(RECEIPTS_JOB))
        return real(*args, **kwargs)

    monkeypatch.setattr(transitions, step, receipts_run_first)
    receipt = _buy(client, FIXTURE_LISTING, skip_design="true")

    assert ran == [True]
    assert OrderStore(workspace).require_custom(receipt).status == "approved"


def test_a_custom_order_is_approved_in_printify_and_ships_through_the_app(
    client: TestClient, workspace: Workspace
) -> None:
    receipt = _buy(client, FIXTURE_LISTING, skip_design="true")
    orders = OrderStore(workspace)
    transitions.print_file_ready(orders, receipt, at=orders.require(receipt).ordered_at)
    _place_on_hold(client, workspace, receipt)

    assert _actions(client, receipt) == ["approve", "cancel"]
    _do(client, receipt, "approve")
    assert orders.require_custom(receipt).status == "in_production"
    _do(client, receipt, "ship")
    assert orders.require_custom(receipt).status == "shipped"
    assert _controls(client, receipt)["follow_up"]["label"] == "Send shipped note"
    _do(client, receipt, "deliver")
    assert orders.require_custom(receipt).status == "closed"


def _place_on_hold(client: TestClient, workspace: Workspace, receipt: int) -> None:
    """What the print-file job's step 4 does, without making a print file."""
    clients: ClientFactories = client.app.state.services.clients  # type: ignore[attr-defined]  # -- Starlette's untyped state
    printify = clients.printify_orders(workspace)
    assert isinstance(printify, StoredPrintifyOrderClient)
    item = OrderLineItem(id="li-1", blueprint_id=1, print_provider_id=1, variant_id=1)
    order = Order(
        id="custom-1",
        app_order_id=f"{PRINTIFY_SHOP}.99",
        status="on-hold",
        line_items=(item,),
        metadata=OrderMetadata(order_type="api", shop_order_id=str(receipt)),
    )
    printify.seed_order(PRINTIFY_SHOP, order)
    orders = OrderStore(workspace)
    at = orders.require(receipt).ordered_at
    transitions.printify_status(
        orders, receipt, status="on_hold", printify_order_id="custom-1", at=at
    )
