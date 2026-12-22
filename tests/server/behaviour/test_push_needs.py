"""The notifier's orders that need the seller are the Orders list's Needs you group, whatever the
reason (technical design, *What needs the seller*)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from etsy_listings.core.follow_ups import Item
from etsy_listings.core.push.needs import REASONS, needs_you
from etsy_listings.core.workspace.sqlite import KV_FOLLOW_UPS_SYNC, kv_set, state_db
from etsy_listings.server.api.app import create_app

from tests.support.push import ITEM, TITLE, Orders, push_workspace


def test_the_notifier_and_the_orders_list_agree_on_what_needs_the_seller(
    workspace_root: Path,
) -> None:
    workspace = push_workspace(workspace_root)
    orders = Orders(workspace, datetime.now(UTC))
    by_reason = orders.every_reason()
    orders.waiting()

    needs = needs_you(workspace, now=datetime.now(UTC))
    listed = TestClient(create_app(workspace)).get("/api/orders").json()

    in_needs_you = {row["receipt"] for row in listed["orders"] if row["group"] == "needs_you"}
    assert {need.receipt for need in needs} == in_needs_you
    assert listed["needs_you"] == len(needs)
    assert {need.reason: need.receipt for need in needs} == by_reason
    assert set(by_reason) == REASONS
    assert {need.item for need in needs} == {ITEM}
    assert {need.first_name for need in needs} == {"Sarah"}


def test_a_need_carries_the_order_cards_colour_size_ship_by_and_picture(
    workspace_root: Path,
) -> None:
    workspace = push_workspace(workspace_root)
    now = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)
    orders = Orders(workspace, now)
    regular = orders.follow_up(
        ship_by=now + timedelta(days=5),
        printify_approval_url="https://printify.example/o/1",
        items=[Item(transaction_id=1, listing_id=42, title=TITLE, variant="Crimson · M")],
    )
    custom = orders.add("proof_ready")
    image = "https://i.etsystatic.com/42/il_570xN.jpg"
    with state_db(workspace).write() as conn:
        kv_set(conn, KV_FOLLOW_UPS_SYNC, json.dumps({"listing_images": {"42": image}}))

    needs = {need.receipt: need for need in needs_you(workspace, now=now)}

    assert (needs[regular].variant, needs[regular].ship_by, needs[regular].image) == (
        "Crimson · M",
        "13 Dec",
        image,
    )
    assert (needs[custom].variant, needs[custom].image) == ("Ivory · L", None)


def test_a_shipped_order_names_no_ship_by_day(workspace_root: Path) -> None:
    workspace = push_workspace(workspace_root)
    now = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)
    orders = Orders(workspace, now)
    shipped = orders.add("shipped")

    [need] = [need for need in needs_you(workspace, now=now) if need.receipt == shipped]

    assert need.ship_by == ""


def test_a_need_carries_the_status_column_and_where_its_button_goes(
    workspace_root: Path,
) -> None:
    workspace = push_workspace(workspace_root)
    now = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)
    orders = Orders(workspace, now)
    approval = orders.add("printify_approval")
    talking = orders.follow_up(shipped_at=now - timedelta(days=1), conversation_id=77)
    unwritten = orders.add("shipped")
    question = orders.add("question")
    listed = TestClient(create_app(workspace)).get("/api/orders").json()["orders"]
    labels = {row["receipt"]: row["label"] for row in listed}

    needs = {need.receipt: need for need in needs_you(workspace, now=now)}

    assert {receipt: need.status for receipt, need in needs.items()} == {
        receipt: labels[receipt] for receipt in needs
    }
    assert needs[approval].printify_url == "https://printify.example/o/1"
    assert needs[talking].etsy_send == (f"/messages/77#studio-assist=shipped&order_id={talking}")
    assert needs[unwritten].etsy_send == (
        f"/your/orders/sold?order_id={unwritten}#studio-assist=shipped"
    )
    assert (needs[question].printify_url, needs[question].etsy_send) == (None, None)
