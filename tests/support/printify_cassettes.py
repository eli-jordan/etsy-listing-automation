"""Recorded Printify responses for the custom-order endpoints (plan P4).

Each file under ``tests/fixtures/printify/custom-orders/`` comes from spikes 3
and 4 of 2026-12-01 (spike report, *Spikes 3 and 4*), with buyer data replaced:

- ``order-request.json``, ``order-created.json``, ``order-pending.json``: the
  spike's API order (blueprint 706, provider 29, S / White), its create
  response and the order read four seconds later. Its external id is spike 1's
  receipt id and its address the test buyer's.
- ``orders-page-1.json``, ``orders-page-2.json``: the shop's five synced Etsy
  orders, as recorded at three per page. Addresses were redacted when
  recorded; receipt ids, tracking numbers and tracking links are replaced.

``assert_no_buyer_data`` is the check that keeps it that way.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

CASSETTES = Path(__file__).resolve().parents[1] / "fixtures" / "printify" / "custom-orders"

TEST_BUYER = {
    "first_name": "Test",
    "last_name": "Buyer",
    "email": "buyer@example.com",
    "phone": "5555550100",
    "region": "NJ",
    "address1": "1 Example Street",
    "address2": "Apt 2",
    "city": "Springfield",
    "zip": "07000",
}
REDACTED = "<redacted>"


def cassette(name: str) -> Any:
    return json.loads((CASSETTES / name).read_text(encoding="utf-8"))


def _orders(body: Any) -> Iterator[dict[str, Any]]:
    if isinstance(body, dict) and isinstance(body.get("data"), list):
        yield from body["data"]
    elif isinstance(body, dict) and "address_to" in body:
        yield body


def _real_address_fields(address: dict[str, Any]) -> list[str]:
    return [
        field
        for field, value in address.items()
        if field not in ("country", "company")
        and value not in ("", None, REDACTED)
        and TEST_BUYER.get(field) != value
    ]


def _real_tracking(order: dict[str, Any]) -> list[str]:
    numbers = [
        s["number"] for s in order.get("shipments", []) if not s["number"].startswith("TEST")
    ]
    links = [str(v) for v in (order.get("printify_connect") or {}).values() if "TEST" not in str(v)]
    return numbers + links


def assert_no_buyer_data(name: str) -> None:
    """Every address is the test buyer's or redacted, and every tracking
    number and tracking link is a placeholder."""
    for order in _orders(cassette(name)):
        assert _real_address_fields(order["address_to"]) == [], f"{name}: a real address"
        assert _real_tracking(order) == [], f"{name}: a real tracking number or link"
