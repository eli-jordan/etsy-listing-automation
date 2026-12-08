"""Orders through the built SPA: the list opens an order, and the version strip picks
the proof. The `capture` journey only writes review screenshots at 1280x800
(`CUSTOM_ORDERS_SCREENSHOT_DIR`), so it is opt-in: `uv run pytest -m capture` runs it."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp, Item
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.follow_ups import FollowUps
from tests.support.mobile import swipe
from tests.support.orders import BOARD, seed_custom_orders, use_folded_shirt_photos

pytestmark = pytest.mark.browser


@pytest.fixture
def workspace_root(workspace_root: Path, request: pytest.FixtureRequest) -> Path:
    if request.node.get_closest_marker("capture"):
        use_folded_shirt_photos(workspace_root)
        seed_custom_orders(workspace_root, BOARD)
    else:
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
    page.get_by_role("img", name="Candidate B", exact=True).wait_for()
    store = OrderStore(Workspace.discover(root_override=workspace_root))
    assert store.require_custom(orders.PICK).current_version == "v2"
    assert page.get_by_text("Stray lettering in the lower corner").is_visible()


def test_at_half_a_laptop_s_width_the_order_page_stacks_and_long_words_wrap(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    """A 900 px window leaves too little room for the design beside the timeline, so the design
    stacks above it; a pasted tracking link wraps instead of scrolling the timeline sideways."""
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


def test_at_800_px_the_orders_table_wraps_its_cells_instead_of_overlapping(
    page, calibrator_server: str
) -> None:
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


@pytest.mark.parametrize("viewport_width", [1440, 390])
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
def test_phone_timeline_opens_with_a_left_swipe_and_closes_with_a_right_swipe(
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
    trigger = page.get_by_role("button", name="Timeline")
    trigger.wait_for()

    swipe(page, (325, 290), (65, 290))
    timeline = page.get_by_role("dialog", name="Timeline")
    timeline.wait_for(timeout=5000)
    timeline.evaluate("panel => Promise.all(panel.getAnimations().map(a => a.finished))")

    scroller = timeline.get_by_test_id("timeline-scroll")
    initial = scroller.evaluate("scroll => scroll.scrollTop")
    assert initial > 0
    swipe(page, (145, 370), (145, 575))
    assert scroller.evaluate("scroll => scroll.scrollTop") < initial

    swipe(page, (80, 390), (330, 390))
    timeline.wait_for(state="detached", timeout=5000)
    assert trigger.evaluate("button => button === document.activeElement")


SHOTS = {
    "custom-orders": "/orders",
    "order-pick-a-proof": f"/orders/{orders.PICK}",
    "order-review-revision": f"/orders/{orders.REVISION}",
    "order-blocked": f"/orders/{orders.BLOCKED}",
    "order-approve-in-printify": f"/orders/{orders.PRINTIFY}",
}


@pytest.mark.capture
def test_capture_custom_orders_screens(
    browser_type, calibrator_server: str, tmp_path: Path
) -> None:
    destination = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    destination.mkdir(parents=True, exist_ok=True)
    context = browser_type.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    for name, path in SHOTS.items():
        page.goto(f"{calibrator_server}{path}")
        # The order page holds its event stream open, so the network never goes idle.
        page.get_by_role("heading", level=1).wait_for()
        page.wait_for_function("[...document.images].every((image) => image.complete)")
        page.screenshot(path=str(destination / f"{name}.png"))
    context.close()
