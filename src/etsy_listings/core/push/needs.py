"""The orders that need the seller, as a push names them (technical design, *What needs the
seller*). The set is ``shown.waiting_on_seller``: the rows the Orders list groups under
Needs you, so the two can't drift apart."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, get_args

from etsy_listings.core.application.follow_ups.messages import short_title
from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.receipts import shown as receipts
from etsy_listings.core.application.receipts.shown import ReceiptShown
from etsy_listings.core.orders.ship_by import PASSED, day_text, days_late, local_day, waits_to_ship
from etsy_listings.core.workspace.workspace import Workspace

Kind = Literal["orders", "follow_ups"]
"""Which Admin switch mutes the push: *Orders that need you* or *Follow-ups due*."""

Reason = Literal[
    "send_failed",
    "ship_by_risk",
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
"""A message the seller approved that failed for good, an order that may miss its ship-by date,
a custom order's needs-you status, a follow-up's needs-you standing, a seller message the app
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
    detail: str = ""
    """Why, for a reason that has more to say than its name."""
    variant: str = ""
    """Colour and size as the order card shows them: "Ivory · L"; empty when unknown."""
    ship_by: str = ""
    """The ship-by day while the order still waits to ship: "27 Dec"; else empty."""
    days_late: int = 0
    """For a ship-by date at risk: how many days late it will ship, 0 if not known to be."""
    image: str | None = None
    """The first item's Etsy listing image, a public URL: the order card's picture."""


def kind_of(reason: Reason) -> Kind:
    return "follow_ups" if reason in _FOLLOW_UPS_DUE else "orders"


def needs_you(workspace: Workspace, *, now: datetime) -> list[Need]:
    images = sync_state(workspace).listing_images
    shown = receipts.waiting_on_seller(workspace, now=now)
    return [_need(one, images, now) for one in shown]


def _need(shown: ReceiptShown, images: dict[int, str], now: datetime) -> Need:
    reason = _reason(shown)
    found = shown.receipt
    shared = found.follow_up
    first = shared.items[0] if shared.items else None
    if found.order is not None:
        variant = f"{found.order.variant.colour} · {found.order.variant.size}"
    else:
        variant = (first.variant if first else None) or ""
    due = shared.due_to_ship
    late = days_late(shared, now) if reason == "ship_by_risk" else 0
    return Need(
        receipt=found.receipt,
        first_name=found.buyer_first_name,
        item=_item(shown),
        reason=reason,
        kind=kind_of(reason),
        detail=_late_detail(shown, late) if reason == "ship_by_risk" else "",
        variant=variant,
        ship_by=day_text(local_day(due)) if due is not None and waits_to_ship(shared) else "",
        image=images.get(first.listing_id) if first and first.listing_id else None,
        days_late=late,
    )


def _reason(shown: ReceiptShown) -> Reason:
    """A failed send first, because the seller already approved it, then a ship-by date at
    risk, whatever else the order needs, because neither can wait; then as
    ``ReceiptShown.group`` decides it: an unplaced seller message, then the phase's own
    record."""
    found = shown.receipt
    if shown.send_failed:
        return "send_failed"
    if shown.ship_by_risk is not None:
        return "ship_by_risk"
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


def _late_detail(shown: ReceiptShown, late: int) -> str:
    """Why it may ship late; nothing when that is only that the day has passed, as the count of
    days late says so."""
    why = shown.ship_by_risk or ""
    return "" if late and why == PASSED else why


def _item(shown: ReceiptShown) -> str:
    found = shown.receipt
    items = found.follow_up.items
    title = short_title(items[0].display_title) if items else ""
    if not title:
        title = found.order.listing if found.order is not None else f"Order #{found.receipt}"
    if len(title) <= ITEM_LENGTH:
        return title
    return title[: ITEM_LENGTH - 1].rstrip() + "…"
