"""What the seller may send a receipt's buyer now (``receipts.sendable``), the one answer the
extension's panel and the seller-message classifier share: every custom status and follow-up
state, and each hand-off. Every case runs on a temp workspace's real stores."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.receipts.receipt import load
from etsy_listings.core.application.receipts.sendable import PanelKind, Sendable, sendable
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.follow_ups import FollowUp, SentOrSkipped
from etsy_listings.core.orders import CustomPart, OrderStore, ProofSent, Status, Variant, Version
from etsy_listings.core.orders.events import Drafted
from etsy_listings.core.orders.model import ReceiptFields, new_event
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
ORDERED = NOW - timedelta(days=8)
V1 = Version(id="v1", model="nano-banana-2.1", made_at=ORDERED)
SENT_ONCE = [ProofSent(at=ORDERED, version="v1")]
PICKED: dict[str, object] = {"versions": [V1], "current_version": "v1"}
FREE_USED: dict[str, object] = {
    **PICKED,
    "proofs_sent": SENT_ONCE * 3,
    "revisions_used": 2,
}
"""The default two free revisions used: the next proof is the first past them."""

ALL_FOLLOW_UPS: list[PanelKind] = ["shipped", "delivered", "review-request"]
SHIPPED_SENT = {"shipped": SentOrSkipped(sent_at=NOW - timedelta(days=3))}
CHECKED_IN = {**SHIPPED_SENT, "delivered": SentOrSkipped(sent_at=NOW - timedelta(days=1))}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    return Workspace.discover(root_override=workspace_root)


@dataclass(frozen=True)
class Order:
    status: Status | None
    """The custom part's; ``None`` for a regular order."""
    custom: dict[str, object] = field(default_factory=dict)
    drafted: BuyerMessageKind | None = None
    """A message the deadlines job drafted."""
    follow_up: dict[str, object] = field(default_factory=dict)


def _seed(workspace: Workspace, order: Order) -> Sendable:
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Lena")
    if order.status is not None:
        part = CustomPart.model_validate(
            {
                "receipt": RECEIPT,
                "listing": FIXTURE_LISTING,
                "variant": Variant(colour="Ivory", size="M"),
                "status": order.status,
                **order.custom,
            }
        )
        status = new_event("status", ORDERED, to=order.status)
        OrderStore(workspace).create_custom(part, status, fields=fields)
    else:
        FollowUps(workspace).save(FollowUp(**fields.model_dump()))
    if order.drafted is not None:
        drafted = Drafted(title="Drafted", detail="Send it.", drafted=order.drafted)
        OrderStore(workspace).append(RECEIPT, new_event(drafted, ORDERED))
    if order.follow_up:
        FollowUps(workspace).update(RECEIPT, lambda f: f.model_copy(update=order.follow_up))
    found = load(workspace, RECEIPT)
    assert found is not None
    return sendable(workspace, found)


SHIPPED: dict[str, object] = {"shipped_at": NOW - timedelta(days=4)}
DELIVERED: dict[str, object] = {**SHIPPED, "delivered_at": NOW - timedelta(days=2)}

CASES: dict[str, tuple[Order, PanelKind | None, list[PanelKind]]] = {
    "paid": (Order("paid"), None, []),
    "photo check": (Order("photo_check"), None, []),
    "photo refused": (Order("needs_photo"), "photo-request", ["photo-request"]),
    "generating": (Order("generating"), None, []),
    "pick a proof, none picked": (Order("awaiting_review", {"versions": [V1]}), None, []),
    "proof picked": (Order("proof_ready", PICKED), "proof", ["proof"]),
    "current version missing": (
        Order("proof_ready", {"current_version": "v9", "versions": [V1]}),
        None,
        [],
    ),
    "revision ready": (
        Order("proof_ready", {**PICKED, "proofs_sent": SENT_ONCE}),
        "revised-proof",
        ["revised-proof"],
    ),
    "first revision past the free ones": (
        Order("proof_ready", FREE_USED),
        "extra-revised-proof",
        ["extra-revised-proof"],
    ),
    "proof sent": (Order("proof_sent", PICKED), "reminder", ["reminder"]),
    "silent, reminder drafted": (
        Order("silent", PICKED, drafted="reminder"),
        "reminder",
        ["reminder"],
    ),
    "reminder sent": (Order("reminder_sent", PICKED), None, []),
    "question": (Order("question", PICKED), None, []),
    "awaiting the seller": (Order("awaiting_seller", PICKED), None, []),
    "changes requested": (Order("changes_requested", PICKED), None, []),
    "extra revision requested": (
        Order("extra_revision_requested", PICKED),
        "extra-revision-price",
        ["extra-revision-price"],
    ),
    "approved": (Order("approved", PICKED), None, []),
    "approved, printing notice drafted": (
        Order("approved", PICKED, drafted="printing-notice"),
        "printing-notice",
        ["printing-notice"],
    ),
    "in production, printing notice drafted": (
        Order("in_production", PICKED, drafted="printing-notice"),
        "printing-notice",
        ["printing-notice"],
    ),
    "printing notice drafted, then a reply": (
        Order("question", PICKED, drafted="printing-notice"),
        None,
        [],
    ),
    "blocked": (Order("blocked"), None, []),
    "cancelled": (Order("cancelled"), None, []),
    "custom order shipped": (
        Order("shipped", PICKED, follow_up=SHIPPED),
        "shipped",
        ALL_FOLLOW_UPS,
    ),
    "regular order shipped": (Order(None, follow_up=SHIPPED), "shipped", ALL_FOLLOW_UPS),
    "shipped note sent": (
        Order(None, follow_up={**SHIPPED, "messages": SHIPPED_SENT}),
        None,
        ["delivered", "review-request"],
    ),
    "check-in due": (
        Order("closed", PICKED, follow_up={**DELIVERED, "messages": SHIPPED_SENT}),
        "delivered",
        ["delivered", "review-request"],
    ),
    "review request queued": (
        Order(
            None,
            follow_up={**DELIVERED, "messages": CHECKED_IN, "review_request_queued_at": NOW},
        ),
        "review-request",
        ["review-request"],
    ),
    "follow-ups cancelled": (
        Order(None, follow_up={**SHIPPED, "cancelled_at": NOW}),
        None,
        ALL_FOLLOW_UPS,
    ),
}


@pytest.mark.parametrize(("order", "due", "could"), CASES.values(), ids=CASES.keys())
def test_each_order_state_has_its_due_message_and_the_messages_it_could_send(
    workspace: Workspace, order: Order, due: PanelKind | None, could: list[PanelKind]
) -> None:
    shown = _seed(workspace, order)

    assert shown.due(NOW) == due
    assert shown.could == could


HAND_OFFS: dict[str, tuple[Order, PanelKind | None, PanelKind | None]] = {
    "nothing handed off": (Order("proof_sent", PICKED), None, "reminder"),
    "a custom message goes as handed off": (Order("question", PICKED), "reminder", "reminder"),
    "a proof again after a revision": (Order("proof_ready", PICKED), "proof", "proof"),
    "no proof without a version": (Order("awaiting_review", {"versions": [V1]}), "proof", None),
    "a follow-up before the custom part ships": (
        Order("proof_sent", PICKED, follow_up=SHIPPED),
        "delivered",
        "delivered",
    ),
    "a follow-up already sent gives way to the one due": (
        Order(None, follow_up={**DELIVERED, "messages": SHIPPED_SENT}),
        "shipped",
        "delivered",
    ),
    "the review request only when due": (
        Order(None, follow_up={**DELIVERED, "messages": SHIPPED_SENT}),
        "review-request",
        "delivered",
    ),
    "a custom message on a regular order is the one due": (
        Order(None, follow_up=SHIPPED),
        "reminder",
        "shipped",
    ),
}


@pytest.mark.parametrize(("order", "requested", "inserted"), HAND_OFFS.values(), ids=HAND_OFFS)
def test_insert_fills_the_handed_off_kind_while_it_may_go(
    workspace: Workspace, order: Order, requested: PanelKind | None, inserted: PanelKind | None
) -> None:
    assert _seed(workspace, order).inserts(requested, NOW) == inserted
