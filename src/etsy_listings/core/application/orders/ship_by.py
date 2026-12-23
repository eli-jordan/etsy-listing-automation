"""What the seller does about an order's ship-by date: moves it on Etsy, or dismisses the late
warning. The move itself is Etsy's dialog, so the app only records it: from the extension, which
saw the seller confirm it there, or from the seller."""

from __future__ import annotations

from datetime import datetime, timedelta

from etsy_listings.core.application.follow_ups import messages
from etsy_listings.core.application.follow_ups.templates import template_text
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.orders.model import Order
from etsy_listings.core.orders.ship_by import MAX_EXTENSION, moved, waits_to_ship
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

_DAY = timedelta(days=1)


def record_extension(workspace: Workspace, receipt: int, to: datetime, *, at: datetime) -> Order:
    """Etsy took ``to`` as the order's ship-by date. Reported twice, it changes nothing."""

    def change(order: Order) -> Order:
        if order.ship_by_change is not None and order.ship_by_change.to == to:
            return order
        _check(order, to)
        return order.model_copy(update={"ship_by_change": moved(order, to, at)})

    return OrderStore(workspace).update(receipt, change)


def check_move(workspace: Workspace, receipt: int, to: datetime) -> None:
    """Refused unless Etsy would take ``to`` as the order's ship-by date now."""
    order = OrderStore(workspace).require(receipt)
    if order.ship_by_change is None or order.ship_by_change.to != to:
        _check(order, to)


def _check(order: Order, to: datetime) -> None:
    if not waits_to_ship(order):
        raise RefusedError("This order has shipped or was cancelled, so its date can't move.")
    original = order.ship_by_change.original if order.ship_by_change else order.ship_by
    if original is None:
        raise RefusedError("Etsy gives this order no ship-by date.")
    if not -MAX_EXTENSION <= to - original < MAX_EXTENSION + _DAY:
        days = MAX_EXTENSION.days
        raise RefusedError(f"Etsy moves a ship-by date by at most {days} days.")


def dismiss_risk(workspace: Workspace, receipt: int) -> Order:
    """No more warnings about the date the order has now; one for a later date comes again."""
    return OrderStore(workspace).update(
        receipt, lambda o: o.model_copy(update={"ship_by_dismissed": o.due_to_ship})
    )


def buyer_note(workspace: Workspace, receipt: int, to: datetime, *, at: datetime) -> str | None:
    """The note that goes out with the new date, filled for ``to``; ``None`` when the message is
    off, which leaves Etsy's own."""
    settings = workspace.capture_settings().follow_ups
    if not settings.ship_by_extended.send:
        return None
    order = OrderStore(workspace).require(receipt)
    as_moved = order.model_copy(update={"ship_by_change": moved(order, to, at)})
    values = messages.values_for(workspace, FollowUp.of(as_moved), settings)
    return messages.fill(template_text(workspace, "ship-by-extended"), values).text
