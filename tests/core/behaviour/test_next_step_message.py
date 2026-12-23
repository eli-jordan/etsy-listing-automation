"""What a receipt's Next step does about its message to the buyer, in the seller's words:
review it at the timeline's end, hand it off to Etsy, wait while it is on its way, or settle a
failure. One case per step and outbox state, each on a temp workspace's real stores."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest

from etsy_listings.core.application.receipts import outbox
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.application.receipts.shown import ReceiptShown, StepMessage, receipt_shown
from etsy_listings.core.follow_ups import FollowUp, SentOrSkipped
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.model import PrintifyShip
from etsy_listings.core.orders.ship_by import suggested_date
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps
from tests.support.orders import advance_to

RECEIPT = 4269902219
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
HELD = "https://printify.com/app/store/1/orders/1?searchKey=4269902219.1"
NOTE = "Hi Lena, your shirt is on its way!"

pytestmark = pytest.mark.custom_listing


def _shown(workspace: Workspace, now: datetime = NOW) -> ReceiptShown:
    shown = receipt_shown(workspace, RECEIPT, now=now)
    assert shown is not None
    return shown


def _message(workspace: Workspace, now: datetime = NOW) -> StepMessage | None:
    return _shown(workspace, now).next_step.message


def _regular(workspace: Workspace, **fields: object) -> FollowUp:
    found = FollowUp(
        receipt=RECEIPT,
        ordered_at=NOW - timedelta(days=6),
        buyer_first_name="Lena",
        **fields,  # type: ignore[arg-type]  # -- a test names the fields
    )
    FollowUps(workspace).save(found)
    return found


def _shipped(workspace: Workspace) -> None:
    _regular(workspace, shipped_at=NOW - timedelta(hours=2))


def _proof_ready(workspace: Workspace) -> None:
    advance_to(OrderStore(workspace), RECEIPT, "proof_ready", at=NOW - timedelta(days=6))


def _proof_sent(workspace: Workspace) -> None:
    advance_to(OrderStore(workspace), RECEIPT, "proof_sent", at=NOW - timedelta(days=6))


def _held(workspace: Workspace) -> None:
    _regular(workspace, printify_approval_url=HELD)


def _on_the_way(workspace: Workspace) -> None:
    _regular(
        workspace,
        shipped_at=NOW - timedelta(days=1),
        messages={"shipped": SentOrSkipped(sent_at=NOW - timedelta(hours=20))},
    )


def _late(workspace: Workspace) -> None:
    """The order's ship-by date is tomorrow, and Printify expects to ship it in four days."""
    found = FollowUps(workspace).require(RECEIPT)
    late = PrintifyShip(status="in-production", ships_at=NOW + timedelta(days=4))
    FollowUps(workspace).save(
        found.model_copy(update={"ship_by": NOW + timedelta(hours=20), "printify_ship": late})
    )


def _approve(workspace: Workspace, kind: PanelKind = "shipped", text: str = NOTE) -> None:
    outbox.approve(workspace, RECEIPT, kind, text, now=NOW)


def _claim(workspace: Workspace, now: datetime = NOW) -> str:
    claim = outbox.claim(workspace, RECEIPT, now=now).claim
    assert claim is not None
    return claim


def _fail(workspace: Workspace, error: str, *, maybe_sent: bool, now: datetime = NOW) -> None:
    outbox.report_failed(
        workspace, RECEIPT, _claim(workspace, now), error, maybe_sent=maybe_sent, now=now
    )


def _maybe_sent(workspace: Workspace) -> None:
    _approve(workspace)
    _fail(workspace, "Etsy said nothing", maybe_sent=True)


Seed = Callable[[Workspace], None]

TO_REVIEW: dict[str, tuple[Seed, str, PanelKind | None, str]] = {
    "a follow-up due": (_shipped, "due_message", "shipped", "Review the note"),
    "a proof to send": (_proof_ready, "custom", "proof", "Review the proof"),
    "a custom message to send": (_proof_sent, "custom", "reminder", "Review the message"),
}


@pytest.mark.parametrize(("seed", "step", "kind", "review"), TO_REVIEW.values(), ids=TO_REVIEW)
def test_a_message_to_send_is_reviewed_at_the_timeline_end(
    workspace: Workspace, seed: Seed, step: str, kind: PanelKind | None, review: str
) -> None:
    seed(workspace)

    shown = _shown(workspace)

    assert shown.next_step.kind == step
    assert shown.next_step.message == StepMessage(does="review", kind=kind, review=review)


def test_the_order_page_hands_off_a_message_it_drafted_nothing_for(workspace: Workspace) -> None:
    _shipped(workspace)

    step = _shown(workspace).next_step_beside(None)

    assert step.message == StepMessage(does="hand_off", kind="shipped")


def test_a_send_button_before_the_order_knows_its_message_hands_off(
    workspace: Workspace,
) -> None:
    store = OrderStore(workspace)
    advance_to(store, RECEIPT, "awaiting_review", at=NOW - timedelta(days=6), current=False)

    step = _shown(workspace).next_step

    assert step.primary is not None
    assert (step.kind, step.primary.does) == ("custom", "etsy")
    assert step.message == StepMessage(does="hand_off", kind=None)


def test_the_order_page_reviews_the_message_it_drafted(workspace: Workspace) -> None:
    _proof_ready(workspace)

    step = _shown(workspace).next_step_beside("reminder")

    assert step.message == StepMessage(does="review", kind="reminder", review="Review the message")


@pytest.mark.parametrize("seed", [_held, _on_the_way], ids=["Printify approval", "standing"])
def test_a_step_that_sends_nothing_has_no_message(workspace: Workspace, seed: Seed) -> None:
    seed(workspace)

    assert _message(workspace) is None


def _approved(workspace: Workspace) -> None:
    _approve(workspace)


def _sending(workspace: Workspace) -> None:
    _approve(workspace)
    _claim(workspace)


def _retrying(workspace: Workspace) -> None:
    _approve(workspace)
    _fail(workspace, "No Send button", maybe_sent=False)


def _sent(workspace: Workspace) -> None:
    _approve(workspace)
    outbox.report_sent(workspace, RECEIPT, _claim(workspace), None, now=NOW)


GOING: dict[str, tuple[Seed, str]] = {
    "approved": (_approved, "Approved, sending soon"),
    "sending": (_sending, "Sending…"),
    "retrying": (_retrying, "Not sent yet, trying again"),
    "sent, not read back": (_sent, "Sent, checking Etsy"),
}


@pytest.mark.parametrize(("seed", "says"), GOING.values(), ids=GOING)
def test_a_message_on_its_way_is_waited_for(workspace: Workspace, seed: Seed, says: str) -> None:
    _shipped(workspace)
    seed(workspace)

    step = _shown(workspace).next_step

    assert step.kind == "on_its_way"
    assert step.message == StepMessage(does="wait", kind="shipped", says=says)


def test_a_send_that_may_have_gone_is_settled_from_its_review(workspace: Workspace) -> None:
    _shipped(workspace)
    _maybe_sent(workspace)

    step = _shown(workspace).next_step

    assert step.kind == "due_message"
    assert step.message == StepMessage(
        does="settle",
        kind="shipped",
        review="Review the note",
        says="Not sent: open the order",
        error="Couldn't confirm it went: check the conversation.",
    )


def test_a_send_given_up_on_says_why_it_didnt_go(workspace: Workspace) -> None:
    _shipped(workspace)
    _approve(workspace)
    _fail(workspace, "No Send button.", maybe_sent=False)
    later = NOW + outbox.RETRY_FOR

    _fail(workspace, "No Send button.", maybe_sent=False, now=later)

    message = _message(workspace, later)
    assert message is not None
    assert (message.does, message.error) == ("settle", "Not sent: No Send button.")


def test_a_failure_beside_a_step_of_its_own_keeps_that_steps_buttons(
    workspace: Workspace,
) -> None:
    _proof_ready(workspace)
    _approve(workspace, "proof", "Here's your proof")
    _fail(workspace, "Etsy said nothing", maybe_sent=True)
    found = FollowUps(workspace).require(RECEIPT)
    FollowUps(workspace).save(found.model_copy(update={"printify_approval_url": HELD}))

    step = _shown(workspace).next_step

    assert step.kind == "printify_approval"
    assert step.message is not None
    assert (step.message.does, step.message.review) == ("settle", None)


def test_a_late_order_waits_for_the_message_on_its_way_before_its_date_moves(
    workspace: Workspace,
) -> None:
    _proof_ready(workspace)
    _late(workspace)
    _approve(workspace, "proof", "Here's your proof")

    shown = _shown(workspace)

    assert shown.next_step.kind == "ship_by"
    assert shown.next_step.message == StepMessage(
        does="wait", kind="proof", says="Approved, sending soon"
    )
    assert shown.ship_by_held == "Another message is on its way: the date can move once it's sent."


def test_a_late_order_with_a_failed_message_settles_it_first(workspace: Workspace) -> None:
    _proof_ready(workspace)
    _late(workspace)
    _approve(workspace, "proof", "Here's your proof")
    _fail(workspace, "Etsy said nothing", maybe_sent=True)

    shown = _shown(workspace)

    assert shown.next_step.message is not None
    assert (shown.next_step.kind, shown.next_step.message.review) == ("custom", "Review the proof")
    assert shown.ship_by_held == (
        "A message to the buyer didn't send: settle it in the timeline first."
    )


def test_a_new_ship_by_date_on_its_way_holds_the_date(workspace: Workspace) -> None:
    _regular(workspace)
    _late(workspace)
    to = suggested_date(FollowUps(workspace).require(RECEIPT), NOW)
    outbox.approve(workspace, RECEIPT, outbox.SHIP_BY, "", ship_by_to=to, now=NOW)

    shown = _shown(workspace)

    assert shown.next_step.message == StepMessage(
        does="wait", kind="ship-by-extended", says="Approved, sending soon"
    )
    assert shown.ship_by_held == (
        "The new date and its note are on their way: the timeline shows how it went."
    )


def test_nothing_holds_the_date_with_no_message_approved(workspace: Workspace) -> None:
    _regular(workspace)
    _late(workspace)

    shown = _shown(workspace)

    assert (shown.next_step.kind, shown.next_step.message, shown.ship_by_held) == (
        "ship_by",
        None,
        None,
    )


def test_a_proof_with_several_versions_to_pick_from_is_reviewed_by_name(
    workspace: Workspace,
) -> None:
    at = NOW - timedelta(days=6)
    store = OrderStore(workspace)
    advance_to(store, RECEIPT, "proof_ready", at=at, versions=2, picked="v2")

    message = _message(workspace)

    assert message is not None
    assert message.review == "Review Candidate B"
