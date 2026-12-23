"""Orders through the built SPA: the list opens an order, and a press on a version
makes it the proof."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
from playwright.sync_api import expect

from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp, Item
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.follow_ups import FollowUps
from tests.support.mobile import assert_mobile_page_fits
from tests.support.orders import seed_custom_orders

pytestmark = pytest.mark.browser


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    seed_custom_orders(workspace_root)
    return workspace_root


def test_a_row_opens_its_order_and_a_candidate_becomes_the_proof(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/orders")
    needs_you = page.get_by_role("region", name="Needs you")
    needs_you.get_by_text("#4271093384").wait_for()
    # The nav's count loads apart from the list, so wait for it rather than look once.
    page.get_by_role("link", name="Orders").get_by_text("5").wait_for()

    needs_you.get_by_role("row").filter(has_text="Hannah").get_by_text("Pick a proof").click()

    page.get_by_role("heading", name="#4271093384").wait_for()
    page.get_by_role("radio", name="Candidate B").click()
    page.get_by_role("button", name="Review Candidate B").click()
    draft = page.get_by_role("listitem", name="Message to send")
    draft.get_by_role("button", name="Send", exact=True).click(trial=True)
    store = OrderStore(Workspace.discover(root_override=workspace_root))
    assert store.require_custom(orders.PICK).current_version == "v2"
    assert page.get_by_text("Stray lettering in the lower corner").is_visible()


def test_narrow_windows_stack_the_order_page_and_wrap_the_orders_table(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    """A 900 px window leaves too little room for the design beside the timeline, so the design
    stacks above it; a pasted tracking link wraps instead of scrolling the timeline sideways.
    At 800 px the orders table wraps its cells instead of overlapping them."""
    store = OrderStore(Workspace.discover(root_override=workspace_root))
    link = "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + "9400111202555842" * 4
    now = datetime.now(UTC)
    said = Message(message_id="tl-1", sender="buyer", text=link, at=now, recorded_at=now)
    ConversationStore(store.workspace).append(orders.PICK, said)
    page.set_viewport_size({"width": 900, "height": 800})
    page.goto(f"{calibrator_server}/orders/{orders.PICK}")
    page.get_by_role("heading", name="#4271093384").wait_for()
    page.get_by_text("tools.usps.com", exact=False).wait_for()

    design = page.locator(".ox-left").bounding_box()
    assert design is not None
    assert design["width"] > 500
    scroller = page.get_by_test_id("timeline-scroll")
    assert scroller.evaluate("e => e.scrollWidth <= e.clientWidth")

    page.set_viewport_size({"width": 800, "height": 800})
    page.goto(f"{calibrator_server}/orders")
    page.get_by_role("region", name="Needs you").get_by_text("#4271093384").wait_for()

    overflowing = page.locator(".co-table td").evaluate_all(
        "cells => cells.filter(c => c.scrollWidth > c.clientWidth).map(c => c.textContent)"
    )
    assert overflowing == []


@pytest.mark.parametrize("message_count", [0, 30])
def test_order_timeline_starts_at_the_top_until_messages_overflow(
    page, calibrator_server: str, workspace_root: Path, message_count: int
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    receipt = 4271555001
    now = datetime.now(UTC)
    FollowUps(workspace).save(FollowUp(receipt=receipt, ordered_at=now))
    messages = [
        Message(message_id=f"m{i}", sender="buyer", text=f"Message {i}", at=now, recorded_at=now)
        for i in range(message_count)
    ]
    ConversationStore(workspace).append(receipt, *messages)
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{calibrator_server}/orders/{receipt}")
    newest = f"Message {message_count - 1}" if message_count else "Ordered"
    scroller = page.get_by_test_id("timeline-scroll")
    scroller.get_by_text(newest, exact=True).wait_for()

    assert scroller.evaluate("e => e.scrollTop === e.scrollHeight - e.clientHeight")
    if message_count:
        assert scroller.evaluate("e => e.scrollTop > 0")
    else:
        assert scroller.evaluate(
            """e => e.querySelector('.ox-tl__item').getBoundingClientRect().top
                    < e.getBoundingClientRect().top + 80"""
        )


# A phone shows the first item as the page's hero picture instead (OrderGlass).
@pytest.mark.parametrize("viewport_width", [1440, 760])
def test_regular_order_items_have_equal_picture_sizes(
    page, calibrator_server: str, workspace_root: Path, viewport_width: int
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    receipt = 4271555002
    items = [
        Item(transaction_id=1, title="First shirt", variant="Ivory · L"),
        Item(transaction_id=2, title="Second shirt", variant="Black · M", quantity=2),
    ]
    FollowUps(workspace).save(FollowUp(receipt=receipt, ordered_at=datetime.now(UTC), items=items))
    page.set_viewport_size({"width": viewport_width, "height": 900})
    page.goto(f"{calibrator_server}/orders/{receipt}")
    bought = page.get_by_role("region", name="What they bought")
    bought.get_by_text("First shirt").wait_for()
    bought.get_by_text("Second shirt").wait_for()

    pictures = bought.locator(".fu-picture--none")
    sizes = pictures.evaluate_all("els => els.map(e => [e.offsetWidth, e.offsetHeight])")
    first, second = sizes
    assert first == second
    assert first[0] == first[1] > 0


@pytest.mark.parametrize("receipt", [orders.PICK, 4271555003], ids=["custom", "regular"])
def test_phone_timeline_sits_in_the_page_after_the_design(
    phone_page, calibrator_server: str, workspace_root: Path, receipt: int
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    now = datetime.now(UTC)
    if receipt != orders.PICK:
        FollowUps(workspace).save(FollowUp(receipt=receipt, ordered_at=now))
    ConversationStore(workspace).append(
        receipt,
        *(
            Message(
                message_id=f"swipe-{i}",
                sender="buyer",
                text=f"Message {i}",
                at=now,
                recorded_at=now,
            )
            for i in range(24)
        ),
    )
    page = phone_page
    page.goto(f"{calibrator_server}/orders/{receipt}")
    # On a phone the timeline is part of the page, after the design, not a drawer.
    newest = page.get_by_text("Message 23", exact=True)
    newest.scroll_into_view_if_needed()
    expect(newest).to_be_visible()
    expect(page.get_by_role("button", name="Timeline")).to_have_count(0)
    assert_mobile_page_fits(page)
