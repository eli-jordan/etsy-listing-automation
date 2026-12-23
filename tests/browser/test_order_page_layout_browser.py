"""The desktop order page's two columns: each as tall as the window and scrolling by itself, one
column in a narrow window, and Etsy's and Printify's sides next to each other at the top."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import expect

from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.orders import Order, OrderStore
from etsy_listings.core.orders.model import PrintifyShip
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import backup_responses, orders
from tests.support.orders import delivered_regular_order, seed_custom_orders

pytestmark = pytest.mark.browser

SIZES = [(1440, 900), (1280, 800), (1100, 800), (1000, 800)]
TWO_COLUMNS = SIZES[:3]
CONVERSATION = 1660_000_001


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    workspace = seed_custom_orders(workspace_root)
    now = datetime.now(UTC)
    delivered_regular_order(OrderStore(workspace), orders.REGULAR_ORDER, at=now)
    return workspace_root


def _change(root: Path, receipt: int, **fields: Any) -> Order:
    store = OrderStore(Workspace.discover(root_override=root))
    return store.update(receipt, lambda order: order.model_copy(update=fields))


def _say(root: Path, receipt: int, count: int) -> None:
    now = datetime.now(UTC)
    said = [
        Message(message_id=f"m{i}", sender="buyer", text=f"Message {i}", at=now, recorded_at=now)
        for i in range(count)
    ]
    ConversationStore(Workspace.discover(root_override=root)).append(receipt, *said)


def _open(page, server: str, receipt: int, width: int, height: int) -> None:
    page.set_viewport_size({"width": width, "height": height})
    page.goto(f"{server}/orders/{receipt}")
    page.get_by_role("heading", name=f"#{receipt}").wait_for()


def _box(locator) -> dict[str, float]:
    box = locator.bounding_box()
    assert box is not None
    return box


def _sides(page):
    return page.get_by_role("region", name="Buyer and ship dates")


def _scrolls_sideways(page) -> list[str]:
    """What is wider than its box, among the page and everything on it that scrolls."""
    return page.evaluate(
        """() => [document.scrollingElement, ...document.querySelectorAll('main *')]
            .filter(e => e.scrollWidth > e.clientWidth)
            .filter(e => !e.closest('main *') || getComputedStyle(e).overflowX === 'auto')
            .map(e => e.className || e.tagName)"""
    )


@pytest.mark.parametrize("receipt", [orders.PICK, orders.PRINTIFY], ids=["custom", "in-printify"])
def test_the_timeline_takes_the_height_of_the_window(
    page, calibrator_server: str, receipt: int
) -> None:
    _open(page, calibrator_server, receipt, 1440, 900)

    timeline = _box(page.get_by_test_id("timeline-scroll"))
    assert timeline["height"] >= 580
    assert timeline["y"] + timeline["height"] == pytest.approx(900, abs=1)
    assert page.evaluate("() => document.scrollingElement.scrollHeight") == 900


def test_a_backup_warning_above_the_order_takes_its_room_from_the_columns(
    page, calibrator_server: str
) -> None:
    status = backup_responses.status_needing_attention(datetime.now(UTC))
    page.route("**/api/backup", lambda route: route.fulfill(json=status))
    _open(page, calibrator_server, orders.PICK, 1440, 900)

    warning = _box(page.get_by_role("main").get_by_text("Backups need attention."))
    assert warning["y"] + warning["height"] < _box(page.get_by_text("Open in", exact=True))["y"]
    timeline = _box(page.get_by_test_id("timeline-scroll"))
    assert timeline["y"] + timeline["height"] == pytest.approx(900, abs=1)
    assert page.evaluate("() => document.scrollingElement.scrollHeight") == 900


@pytest.mark.parametrize("size", SIZES, ids=[str(width) for width, _ in SIZES])
def test_the_last_line_of_each_column_can_be_reached(
    page, calibrator_server: str, workspace_root: Path, size: tuple[int, int]
) -> None:
    _say(workspace_root, orders.PICK, 30)
    _change(workspace_root, orders.PICK, conversation_id=CONVERSATION)
    _open(page, calibrator_server, orders.PICK, *size)
    newest = page.get_by_test_id("timeline-scroll").get_by_text("Message 29", exact=True)
    newest.wait_for()
    assert _scrolls_sideways(page) == []

    facts = page.get_by_role("region", name="From the buyer")
    facts.get_by_role("link", name="take-a-hike").scroll_into_view_if_needed()
    expect(facts.get_by_role("link", name="take-a-hike")).to_be_in_viewport(ratio=1)
    newest.scroll_into_view_if_needed()
    expect(newest).to_be_in_viewport(ratio=1)


@pytest.mark.parametrize("size", SIZES, ids=[str(width) for width, _ in SIZES])
def test_both_sides_sit_next_to_each_other_when_printify_has_nothing_yet(
    page, calibrator_server: str, size: tuple[int, int]
) -> None:
    _open(page, calibrator_server, orders.PICK, *size)

    etsy = _sides(page).get_by_text("Etsy buyer")
    printify = _sides(page).get_by_text("recipient")
    expect(etsy).to_be_in_viewport(ratio=1)
    expect(printify).to_be_in_viewport(ratio=1)
    expect(_sides(page).get_by_text("No ship date yet")).to_be_in_viewport(ratio=1)
    assert _box(printify)["x"] > _box(etsy)["x"] + _box(etsy)["width"]


@pytest.mark.parametrize("size", TWO_COLUMNS, ids=[str(width) for width, _ in TWO_COLUMNS])
def test_the_next_card_starts_beside_the_order_number(
    page, calibrator_server: str, size: tuple[int, int]
) -> None:
    _open(page, calibrator_server, orders.PICK, *size)

    card = _box(page.get_by_role("region", name="Next step"))
    stage = _box(page.get_by_role("region", name="Design", exact=True))
    assert card["y"] < _box(page.get_by_role("heading", name=f"#{orders.PICK}"))["y"]
    assert card["x"] > stage["x"] + stage["width"]


def test_how_late_the_parcel_is_runs_under_both_sides(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    due = datetime.now(UTC) + timedelta(days=5)
    late = PrintifyShip(status="on-hold", ships_at=due + timedelta(days=2))
    _change(workspace_root, orders.PRINTIFY, ship_by=due, printify_ship=late)
    _open(page, calibrator_server, orders.PRINTIFY, 1440, 900)

    line = _sides(page).get_by_role("button", name="2 days late")
    assert _box(line)["width"] == pytest.approx(_box(_sides(page))["width"], abs=3)
    assert _box(line)["y"] > _box(_sides(page).get_by_text("recipient"))["y"]

    _sides(page).get_by_role("button", name="Extend").click()
    expect(_sides(page).get_by_role("button", name="Review the note")).to_be_in_viewport(ratio=1)


def test_a_tall_next_card_leaves_the_timeline_within_reach(page, calibrator_server: str) -> None:
    _open(page, calibrator_server, orders.REGULAR_ORDER, 1280, 560)

    timeline = page.get_by_test_id("timeline-scroll")
    delivered = timeline.get_by_text("Printify reported it delivered")
    delivered.scroll_into_view_if_needed()
    expect(delivered).to_be_in_viewport(ratio=1)
    assert _box(timeline)["height"] >= 200


def test_the_columns_scroll_from_the_keyboard(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _say(workspace_root, orders.PICK, 30)
    _open(page, calibrator_server, orders.PICK, 1280, 560)
    timeline = page.get_by_test_id("timeline-scroll")
    timeline.get_by_text("Message 29", exact=True).wait_for()

    page.get_by_role("link", name="Orders", exact=True).last.focus()
    page.keyboard.press("End")
    facts = page.get_by_role("region", name="From the buyer")
    expect(facts.get_by_role("link", name="take-a-hike")).to_be_in_viewport(ratio=1)

    page.get_by_role("region", name="Timeline entries").focus()
    page.keyboard.press("Home")
    expect(timeline.get_by_text("Order placed")).to_be_in_viewport(ratio=1)
