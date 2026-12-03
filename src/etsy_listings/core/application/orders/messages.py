"""An order's buyer messages, filled from the shop's templates (design.md, *Buyer
messages*): the extension's panel shows the text before *Insert*, and the timeline keeps
the drafts the deadlines job made. Nothing rewrites the text."""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Final

from etsy_listings.core.application.buyer_messages import (
    BuyerMessageError,
    Value,
    draft_buyer_message,
    reply_within_text,
)
from etsy_listings.core.config.currencies import ISO_4217_EXPONENT
from etsy_listings.core.config.custom_designs import BuyerMessageKind, CustomDesignsSettings
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.orders.model import Event, Order, Status
from etsy_listings.core.workspace.workspace import Workspace

_TITLE_BREAK: Final = re.compile(r"\s*[,|–—-]\s+|\s+[|–—-]\s*")
"""Etsy titles run on after the product: "Custom Pet Portrait Shirt, Woodcut Dog Tee"."""


def draft(
    workspace: Workspace, order: Order, kind: BuyerMessageKind, settings: CustomDesignsSettings
) -> str | None:
    """The ``kind`` message for ``order``, or ``None`` when its template can't be filled."""
    try:
        return draft_buyer_message(
            workspace, kind, message_values(workspace, order, kind, settings), settings=settings
        )
    except BuyerMessageError:
        return None


def message_values(
    workspace: Workspace, order: Order, kind: BuyerMessageKind, settings: CustomDesignsSettings
) -> dict[str, Value]:
    """design.md's placeholders for ``order``. ``{revisions_left}`` counts what is left after
    the proof being sent: a revised proof uses one."""
    listing = _listing(workspace, order.listing)
    used = order.revisions_used + (1 if kind in _REVISED_PROOFS else 0)
    currency = workspace.defaults.etsy.currency
    return {
        "buyer_first_name": order.buyer_first_name,
        "subject_name": _subject_name(order, listing),
        "product": _product(listing),
        "colour": order.variant.colour,
        "size": order.variant.size,
        "revisions_left": max(settings.free_revisions - used, 0),
        "reply_within": reply_within_text(settings.reply_within_hours),
        "shop_name": workspace.defaults.etsy.shop_name,
        "photo_problem": order.photo_problem,
        "extra_revision_price": extra_revision_price_text(settings.extra_revision_price, currency),
    }


_REVISED_PROOFS: Final[frozenset[BuyerMessageKind]] = frozenset(
    {"revised-proof", "extra-revised-proof"}
)
NO_EXTRA_REVISION_PRICE: Final = "a small fee"
"""``{extra_revision_price}`` while the shop has set no price."""


def extra_revision_price_text(price: Decimal | None, currency: str) -> str:
    """``{extra_revision_price}``: "5.00 USD", in the currency's own decimals."""
    if price is None:
        return NO_EXTRA_REVISION_PRICE
    places = ISO_4217_EXPONENT.get(currency, 2)
    return f"{price:.{places}f} {currency}"


_DRAFT_HOLDS: Final[dict[str, frozenset[Status]]] = {
    "reminder": frozenset({"silent"}),
    "printing-notice": frozenset({"approved", "finishing", "on_hold_in_printify", "in_production"}),
}
"""Where a drafted message still fits: a reminder after the buyer replied, or a printing
notice once the shirt shipped, would tell the buyer something no longer true."""


def pending_draft(order: Order, events: list[Event]) -> Event | None:
    """The latest message the deadlines job drafted, while the order's status still fits it and
    the seller hasn't sent that kind after it in the log (Etsy's shown send time may be rounded,
    so log order decides)."""
    drafts = [n for n, e in enumerate(events) if e.kind == "app" and "drafted" in e.payload]
    if not drafts:
        return None
    latest = events[drafts[-1]]
    kind = latest.payload["drafted"]
    if order.status not in _DRAFT_HOLDS.get(str(kind), frozenset()):
        return None
    sent = any(
        e.kind == "seller_message" and e.payload.get("message") == kind
        for e in events[drafts[-1] + 1 :]
    )
    return None if sent else latest


def _listing(workspace: Workspace, name: str) -> Listing | None:
    try:
        return workspace.load_listing(name)
    except (OSError, ValueError):
        return None


def _product(listing: Listing | None) -> str:
    title = listing.etsy.title.strip() if listing else ""
    return _TITLE_BREAK.split(title, maxsplit=1)[0] if title else "shirt"


def _subject_name(order: Order, listing: Listing | None) -> str | None:
    """The answer to the question that fills a name (``{name}``, ``{pet_name}`` …), when the
    buyer gave one."""
    questions = listing.custom.questions if listing and listing.custom else []
    for question in questions:
        if question.type == "text" and question.fills.endswith("name"):
            return order.answers.get(question.id) or None
    return None
