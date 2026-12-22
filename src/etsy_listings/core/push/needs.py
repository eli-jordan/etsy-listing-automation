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
from etsy_listings.core.orders.presentation import Tone
from etsy_listings.core.orders.ship_by import day_text, local_day, waits_to_ship
from etsy_listings.core.workspace.workspace import Workspace

Kind = Literal["orders", "follow_ups"]
"""Which Admin switch mutes the push: *Orders that need you* or *Follow-ups due*."""

Reason = Literal[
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
"""An order that may miss its ship-by date, a custom order's needs-you status, a follow-up's
needs-you standing, a seller message the app couldn't place, or the follow-up message that is
due."""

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
    """The ship-by day while the order still waits to ship: "Fri, Dec 27"; else empty."""
    image: str | None = None
    """The first item's Etsy listing image, a public URL: the order card's picture."""
    status: str = ""
    """The Orders list's status column for the order: "Pick a proof"."""
    tone: Tone = "accent"
    """That status's colour: the seller's turn, a warning, an error."""
    printify_url: str | None = None
    """Where the order waits for approval in Printify, while it does."""
    etsy_send: str | None = None
    """For a templated follow-up message that is due: the path on Etsy, from its root, that
    opens the buyer's conversation (or the order, before there is one) with the Listings
    extension asked to fill the message in, as the order's **Send on Etsy** does."""


def kind_of(reason: Reason) -> Kind:
    return "follow_ups" if reason in _FOLLOW_UPS_DUE else "orders"


def needs_you(workspace: Workspace, *, now: datetime) -> list[Need]:
    images = sync_state(workspace).listing_images
    return [_need(shown, images) for shown in receipts.waiting_on_seller(workspace, now=now)]


def _need(shown: ReceiptShown, images: dict[int, str]) -> Need:
    reason = _reason(shown)
    found = shown.receipt
    shared = found.follow_up
    first = shared.items[0] if shared.items else None
    if found.order is not None:
        variant = f"{found.order.variant.colour} · {found.order.variant.size}"
    else:
        variant = (first.variant if first else None) or ""
    due = shared.due_to_ship
    return Need(
        receipt=found.receipt,
        first_name=found.buyer_first_name,
        item=_item(shown),
        reason=reason,
        kind=kind_of(reason),
        detail=_late_detail(shown) if reason == "ship_by_risk" else "",
        variant=variant,
        ship_by=day_text(local_day(due)) if due is not None and waits_to_ship(shared) else "",
        image=images.get(first.listing_id) if first and first.listing_id else None,
        status=shown.label,
        tone=shown.tone,
        printify_url=_printify_url(shown),
        etsy_send=_etsy_send(shown, reason),
    )


def _printify_url(shown: ReceiptShown) -> str | None:
    """The Next card's **Approve in Printify** link, a custom order's or a follow-up's."""
    card = shown.card
    if card is not None and card.primary is not None and card.primary.does == "printify":
        return card.primary.url
    action = shown.follow_up.progress.action
    if action is not None and action.does == "printify":
        return action.url
    return None


def _etsy_send(shown: ReceiptShown, reason: Reason) -> str | None:
    """As the app's **Send on Etsy** opens it on a computer (``etsyHandOff.ts``)."""
    if reason not in _FOLLOW_UPS_DUE:
        return None
    receipt = shown.receipt.receipt
    conversation = shown.follow_up.follow_up.conversation_id
    if conversation is not None:
        return f"/messages/{conversation}#studio-assist={reason}&order_id={receipt}"
    return f"/your/orders/sold?order_id={receipt}#studio-assist={reason}"


def _reason(shown: ReceiptShown) -> Reason:
    """A ship-by date at risk first, whatever else the order needs, because it can't wait; then
    as ``ReceiptShown.group`` decides it: an unplaced seller message, then the phase's own
    record."""
    found = shown.receipt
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


def _late_detail(shown: ReceiptShown) -> str:
    due = shown.receipt.follow_up.due_to_ship
    by = f" Ship by {day_text(local_day(due))}." if due is not None else ""
    return f"{shown.ship_by_risk}.{by}"


def _item(shown: ReceiptShown) -> str:
    found = shown.receipt
    items = found.follow_up.items
    title = short_title(items[0].display_title) if items else ""
    if not title:
        title = found.order.listing if found.order is not None else f"Order #{found.receipt}"
    if len(title) <= ITEM_LENGTH:
        return title
    return title[: ITEM_LENGTH - 1].rstrip() + "…"
