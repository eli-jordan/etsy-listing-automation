"""A receipt's Next step, decided once for the order page and the Orders list: the first that
applies of approving in Printify, the custom part's Next card, the message due, a reply to
read, a review request to prepare, and where the follow-ups stand. Every case runs on a temp
workspace's real stores."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest

from etsy_listings.core.application.receipts.shown import NextKind, receipt_shown
from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp, ReplyTurn, SentOrSkipped
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps
from tests.support.orders import advance_to

RECEIPT = 4269902218
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
HELD = "https://printify.com/app/store/1/orders/1?searchKey=4269902218.1"

pytestmark = pytest.mark.custom_listing


def _regular(workspace: Workspace, **fields: object) -> FollowUp:
    found = FollowUp(
        receipt=RECEIPT,
        ordered_at=NOW - timedelta(days=6),
        buyer_first_name="Lena",
        **fields,
    )
    FollowUps(workspace).save(found)
    return found


def _custom(workspace: Workspace, status: str) -> OrderStore:
    store = OrderStore(workspace)
    advance_to(store, RECEIPT, status, at=NOW - timedelta(days=6))  # type: ignore[arg-type]  # -- the cases name a Stage
    return store


def held_regular(workspace: Workspace) -> None:
    _regular(workspace, printify_approval_url=HELD)


def custom_proof_sent(workspace: Workspace) -> None:
    _custom(workspace, "proof_sent")


def custom_proof_sent_held_in_printify(workspace: Workspace) -> None:
    _custom(workspace, "proof_sent")
    found = FollowUps(workspace).require(RECEIPT)
    FollowUps(workspace).save(found.model_copy(update={"printify_approval_url": HELD}))


def custom_on_hold_in_printify(workspace: Workspace) -> None:
    store = _custom(workspace, "approved")
    at = NOW - timedelta(days=5)
    transitions.print_file_ready(store, RECEIPT, at=at)
    transitions.printify_status(store, RECEIPT, status="on_hold", printify_order_id="p1", at=at)


def regular_shipped(workspace: Workspace) -> None:
    _regular(workspace, shipped_at=NOW - timedelta(hours=2))


def shipped_custom(workspace: Workspace) -> None:
    _custom(workspace, "shipped")


def _checked_in(workspace: Workspace) -> FollowUp:
    return _regular(
        workspace,
        shipped_at=NOW - timedelta(days=4),
        delivered_at=NOW - timedelta(days=2),
        messages={
            "shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3)),
            "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1)),
        },
    )


def reply_to_read(workspace: Workspace) -> None:
    found = _checked_in(workspace)
    at = NOW - timedelta(hours=1)
    said = Message(message_id="m1", sender="buyer", text="Hmm", at=at, recorded_at=at)
    ConversationStore(workspace).append(RECEIPT, said)
    turn = ReplyTurn(message_id="m1", read_attempts=3)
    FollowUps(workspace).save(found.model_copy(update={"replies": [turn]}))


def waiting_for_reply(workspace: Workspace) -> None:
    _checked_in(workspace)


def on_the_way(workspace: Workspace) -> None:
    _regular(
        workspace,
        shipped_at=NOW - timedelta(days=1),
        messages={"shipped": SentOrSkipped(sent_at=NOW - timedelta(hours=20))},
    )


Seed = Callable[[Workspace], None]

CASES: dict[str, tuple[Seed, NextKind, str, str | None, bool]] = {
    # seed: (kind, title, primary's does, waiting)
    "a regular order held in Printify": (
        held_regular,
        "printify_approval",
        "Approve the order in Printify",
        "printify",
        False,
    ),
    "a custom order's proof out": (
        custom_proof_sent,
        "custom",
        "Waiting for Lena to reply",
        "etsy",
        True,
    ),
    "a custom order held in Printify by its own card": (
        custom_on_hold_in_printify,
        "printify_approval",
        "Approve the order in Printify",
        "printify",
        False,
    ),
    "a custom order before its card catches up with Printify": (
        custom_proof_sent_held_in_printify,
        "printify_approval",
        "Approve the order in Printify",
        "printify",
        True,
    ),
    "a regular order's shipped note due": (
        regular_shipped,
        "due_message",
        "Send Lena the shipped note",
        "etsy",
        False,
    ),
    "a shipped custom order's shipped note due": (
        shipped_custom,
        "due_message",
        "Send Lena the shipped note",
        "etsy",
        False,
    ),
    "a reply the app couldn't read": (reply_to_read, "reply", "Is Lena happy?", None, False),
    "a check-in with no reply, review available": (
        waiting_for_reply,
        "review_request",
        "Waiting for a reply",
        None,
        True,
    ),
    "a parcel on its way": (on_the_way, "standing", "On the way", None, True),
}


@pytest.mark.parametrize(
    ("seed", "kind", "title", "does", "waiting"), CASES.values(), ids=CASES.keys()
)
def test_one_next_step_per_receipt(
    workspace: Workspace,
    seed: Seed,
    kind: NextKind,
    title: str,
    does: str | None,
    *,
    waiting: bool,
) -> None:
    seed(workspace)

    shown = receipt_shown(workspace, RECEIPT, now=NOW)

    assert shown is not None
    step = shown.next_step
    assert (step.kind, step.title, step.primary.does if step.primary else None) == (
        kind,
        title,
        does,
    )
    assert shown.waiting is waiting


def test_the_custom_step_is_the_custom_parts_next_card(workspace: Workspace) -> None:
    custom_proof_sent(workspace)

    shown = receipt_shown(workspace, RECEIPT, now=NOW)

    assert shown is not None
    assert shown.presentation is not None
    assert (
        shown.next_step.model_dump(exclude={"kind", "message"})
        == shown.presentation.next.model_dump()
    )


def test_the_due_step_carries_the_message_filled_for_the_order(workspace: Workspace) -> None:
    regular_shipped(workspace)

    shown = receipt_shown(workspace, RECEIPT, now=NOW)

    assert shown is not None
    assert shown.next_step.body == shown.follow_up.message


def test_a_regular_order_held_in_printify_opens_its_held_order(workspace: Workspace) -> None:
    held_regular(workspace)

    shown = receipt_shown(workspace, RECEIPT, now=NOW)

    assert shown is not None
    assert shown.next_step.primary is not None
    assert (shown.next_step.body, shown.next_step.primary.url) == (
        "Approve this order to start production.",
        HELD,
    )
