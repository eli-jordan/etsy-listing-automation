"""*What was this message?* on the Next card, through the built SPA, on a laptop and on a phone
(spec, *Messages the app couldn't place*): the seller's answer moves the order as that message
would, and the tag it leaves offers *Not right?*."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUpStore
from etsy_listings.core.orders import (
    CustomPart,
    Order,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, ReplyTurn
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing, set_follow_up_message

pytestmark = pytest.mark.browser

REGULAR = 4271093401
CUSTOM = 4271093402
AT = datetime.now(UTC) - timedelta(days=1)
CHECKED_IN = "Hope the parcel turned up safely, let me know how the shirt feels!"
PROOF = "Here's your first look! Tell me what you think, happy to tweak anything at all."


def _turn(kinds: list[str]) -> list[ReplyTurn]:
    turn = ReplyTurn(
        message_id="s1", vocabulary="sent", read_attempts=MAX_READ_ATTEMPTS, kinds=kinds
    )
    return [turn]


def _said(workspace: Workspace, receipt: int, text: str) -> None:
    said = Message(message_id="s1", sender="seller", text=text, at=AT, recorded_at=AT)
    ConversationStore(workspace).append(receipt, said)


def _regular(workspace: Workspace) -> None:
    fields = ReceiptFields(
        receipt=REGULAR,
        ordered_at=AT - timedelta(days=9),
        buyer_first_name="Sam",
        shipped_at=AT - timedelta(days=6),
        delivered_at=AT - timedelta(days=1),
        replies=_turn(["delivered", "review-request", "own_words"]),
    )
    OrderStore(workspace).save_order(Order(**dict(fields)))
    _said(workspace, REGULAR, CHECKED_IN)


def _custom(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=CUSTOM, listing=FIXTURE_LISTING, variant=Variant(colour="Ivory", size="M")
    )
    ordered = AT - timedelta(days=1)
    fields = ReceiptFields(receipt=CUSTOM, ordered_at=ordered, buyer_first_name="Lena")
    transitions.intake(store, order, at=ordered, fields=fields)
    transitions.run_requested(store, CUSTOM, job="photo-check", at=ordered)
    transitions.photo_checked(store, CUSTOM, problem=None, at=ordered)
    version = Version(id="v1", model="nano-banana-2.1", made_at=ordered)
    store.update(CUSTOM, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, CUSTOM, at=ordered, current="v1")
    with store.lock(CUSTOM):
        found = store.require_order(CUSTOM)
        store.save_order(found.model_copy(update={"replies": _turn(["proof", "own_words"])}))
    _said(workspace, CUSTOM, PROOF)


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    set_follow_up_message(workspace_root, "delivered", "Did it arrive?")
    workspace = Workspace.discover(root_override=workspace_root)
    _regular(workspace)
    _custom(workspace)
    return workspace_root


def test_on_a_laptop_the_answer_marks_the_check_in_sent_and_leaves_a_tag(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/orders/{REGULAR}")
    card = page.get_by_role("region", name="What was this message?")
    card.get_by_text(f"“{CHECKED_IN}”").wait_for()
    assert card.get_by_role("button", name="My own words").is_visible()

    card.get_by_role("button", name="Check-in").click()

    card.wait_for(state="detached")
    workspace = Workspace.discover(root_override=workspace_root)
    assert FollowUpStore(workspace).require(REGULAR).message("delivered").sent_at is not None
    timeline = page.get_by_test_id("timeline-scroll")
    timeline.get_by_text("Tagged by you").wait_for()
    assert timeline.get_by_role("button", name="Not right?").is_visible()


def test_on_a_phone_the_answer_moves_the_custom_order_to_proof_sent(
    phone_page, calibrator_server: str, workspace_root: Path
) -> None:
    phone_page.goto(f"{calibrator_server}/orders/{CUSTOM}")
    card = phone_page.get_by_role("region", name="What was this message?")
    card.get_by_text(f"“{PROOF}”").wait_for()

    card.get_by_role("button", name="Proof").tap()

    card.wait_for(state="detached")
    workspace = Workspace.discover(root_override=workspace_root)
    assert OrderStore(workspace).require(CUSTOM).status == "proof_sent"
