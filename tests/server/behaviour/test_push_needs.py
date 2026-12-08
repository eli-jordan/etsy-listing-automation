"""The notifier's orders that need the seller are the Orders list's Needs you group, whatever the
reason (technical design, *What needs the seller*)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient

from etsy_listings.core.push.needs import REASONS, needs_you
from etsy_listings.server.api.app import create_app

from tests.support.push import ITEM, Orders, push_workspace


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
