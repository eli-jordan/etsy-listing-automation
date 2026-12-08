"""The orders that need the seller, as a push names them (technical design, *What needs the
seller*). The set is ``shown.waiting_on_seller``: the rows the Orders list groups under
Needs you, so the two can't drift apart."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, get_args

from etsy_listings.core.application.follow_ups.messages import short_title
from etsy_listings.core.application.receipts import shown as receipts
from etsy_listings.core.application.receipts.shown import ReceiptShown
from etsy_listings.core.workspace.workspace import Workspace

Kind = Literal["orders", "follow_ups"]
"""Which Admin switch mutes the push: *Orders that need you* or *Follow-ups due*."""

Reason = Literal[
    "question",
    "needs_photo",
    "awaiting_review",
    "proof_ready",
    "awaiting_seller",
    "extra_revision_requested",
    "on_hold_in_printify",
    "blocked",
    "printify_approval",
    "reply_to_read",
    "asking",
    "shipped",
    "delivered",
    "review-request",
]
"""A custom order's needs-you status, a follow-up's needs-you standing, a seller message the app
couldn't place, or the follow-up message that is due."""

REASONS: Final[frozenset[Reason]] = frozenset(get_args(Reason))
_REASON_OF: Final[dict[str, Reason]] = {reason: reason for reason in REASONS}
_FOLLOW_UPS_DUE: Final[frozenset[Reason]] = frozenset({"shipped", "delivered", "review-request"})
ITEM_LENGTH: Final = 40


@dataclass(frozen=True)
class Need:
    receipt: int
    first_name: str | None
    item: str
    """The first item's lead title phrase, at most :data:`ITEM_LENGTH` characters."""
    reason: Reason
    kind: Kind


def kind_of(reason: Reason) -> Kind:
    return "follow_ups" if reason in _FOLLOW_UPS_DUE else "orders"


def needs_you(workspace: Workspace, *, now: datetime) -> list[Need]:
    return [_need(shown) for shown in receipts.waiting_on_seller(workspace, now=now)]


def _need(shown: ReceiptShown) -> Need:
    reason = _reason(shown)
    found = shown.receipt
    return Need(
        receipt=found.receipt,
        first_name=found.buyer_first_name,
        item=_item(shown),
        reason=reason,
        kind=kind_of(reason),
    )


def _reason(shown: ReceiptShown) -> Reason:
    """In the order ``ReceiptShown.group`` decides it: an unplaced seller message first, then
    the phase's own record."""
    found = shown.receipt
    if found.asking is not None:
        return "asking"
    followed = shown.followed
    status: str
    if followed is not None:
        status = followed.progress.due or followed.progress.standing
    else:
        assert found.order is not None, "a receipt in its custom phase has its custom order"
        status = found.order.status
    reason = _REASON_OF.get(status)
    assert reason is not None, f"{status!r} needs the seller but has no push reason"
    return reason


def _item(shown: ReceiptShown) -> str:
    found = shown.receipt
    items = found.follow_up.items
    title = short_title(items[0].display_title) if items else ""
    if not title:
        title = found.order.listing if found.order is not None else f"Order #{found.receipt}"
    if len(title) <= ITEM_LENGTH:
        return title
    return title[: ITEM_LENGTH - 1].rstrip() + "…"
