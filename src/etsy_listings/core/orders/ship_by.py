"""Whether an order will miss Etsy's ship-by date, from what Printify says of it, and the later
dates Etsy would take instead. Etsy has no API for moving the date: its own dialog does, opened
and filled by the extension, and the seller presses its button (ADR-0066)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Final

from etsy_listings.core.orders.model import PrintifyShip, ReceiptFields, ShipByChange

WARN_BEFORE: Final = timedelta(hours=36)
"""Etsy's ship-by is the end of its day, so this warns from around noon the day before."""
MAX_EXTENSION: Final = timedelta(days=21)
"""The latest Etsy lets a seller move the date, from the original."""
AFTER_ESTIMATE: Final = timedelta(days=2)
"""How long after Printify's estimate the suggested date is, so a late parcel still makes it."""
WITHOUT_ESTIMATE: Final = timedelta(days=7)

PASSED: Final = "The ship-by date has passed and it hasn't shipped"
_SHIPPED: Final = "fulfilled"
_PROBLEMS: Final[dict[str, str]] = {
    "has-issues": "Printify reports a problem with the order",
    "payment-not-received": "Printify hasn't been paid for the order",
    "unfulfillable": "Printify can't make the order",
    "source-check-failed": "Printify couldn't read the print file",
    "on-hold": "It's still on hold in Printify",
}


def risk(f: ReceiptFields, now: datetime) -> str | None:
    """Why the order may miss its ship-by date, in a sentence, once that is near; ``None`` while
    it is far off, the order is on time, the seller dismissed it for this date or Printify was
    never asked."""
    due = f.due_to_ship
    if due is None or f.printify_ship is None or not waits_to_ship(f):
        return None
    if f.ship_by_dismissed == due or due - now > WARN_BEFORE:
        return None
    late = _late(f.printify_ship, due)
    if late is None and now > due and f.printify_ship.status != _SHIPPED:
        return PASSED
    return late


def days_late(f: ReceiptFields, now: datetime) -> int:
    """How many days past its ship-by day the order will ship: the days already gone by, or
    Printify's later estimate, whichever is more. 0 while neither is past the day."""
    due = f.due_to_ship
    if due is None or not waits_to_ship(f):
        return 0
    day = local_day(due)
    gone = (local_day(now) - day).days
    ships_at = f.printify_ship.ships_at if f.printify_ship else None
    expected = (ships_at.date() - day).days if ships_at is not None else 0
    return max(gone, expected, 0)


def unsaid(f: ReceiptFields, why: str | None) -> str | None:
    """The risk ``why``, unless it is only Printify's later estimate: the list and the order page
    show that date beside Etsy's, so saying it again tells the seller nothing."""
    return None if why is None or why == _estimated_late(f) else why


def _estimated_late(f: ReceiptFields) -> str | None:
    ships_at = f.printify_ship.ships_at if f.printify_ship else None
    return None if ships_at is None else _expects(ships_at)


def waits_to_ship(f: ReceiptFields) -> bool:
    return f.shipped_at is None and f.cancelled_at is None


def ship_by_shown(f: ReceiptFields) -> datetime | None:
    """The ship-by date an order is, or was, to ship by. ``None`` for one cancelled before it
    shipped, and where the date isn't known: Etsy answers a shipped order's with the moment it
    shipped, which older records took for the date."""
    if f.shipped_at is None:
        return None if f.cancelled_at is not None else f.due_to_ship
    return None if f.ship_by == f.shipped_at else f.due_to_ship


def _late(printify: PrintifyShip, due: datetime) -> str | None:
    status, ships_at = printify.status, printify.ships_at
    if status == _SHIPPED:
        return None
    if status is None:
        return "Printify has no order for it yet"
    if problem := _PROBLEMS.get(status):
        return problem
    if ships_at is None:
        return "Printify gives no ship date"
    if ships_at.date() <= local_day(due):
        return None
    return _expects(ships_at)


def _expects(ships_at: datetime) -> str:
    return f"Printify expects to ship it on {day_text(ships_at.date())}"


def needs_fixing(status: str) -> bool:
    """A Printify status the order waits in until the seller does something."""
    return status in _PROBLEMS


def can_extend(f: ReceiptFields, now: datetime) -> bool:
    """Etsy takes one change, before the original date passes."""
    if f.ship_by is None or f.ship_by_change is not None:
        return False
    return waits_to_ship(f) and now <= f.ship_by


def extension_dates(f: ReceiptFields, now: datetime) -> list[datetime]:
    """The later dates Etsy would take that are after Printify's estimate, soonest first."""
    if f.ship_by is None or not can_extend(f, now):
        return []
    ships_at = f.printify_ship.ships_at if f.printify_ship else None
    dates = [f.ship_by + timedelta(days=n) for n in range(1, MAX_EXTENSION.days + 1)]
    return [d for d in dates if ships_at is None or local_day(d) > ships_at.date()]


def suggested_date(f: ReceiptFields, now: datetime) -> datetime | None:
    """The date the dialog is filled with, always after Printify's estimate."""
    dates = extension_dates(f, now)
    if not dates or f.ship_by is None:
        return None
    ships_at = f.printify_ship.ships_at if f.printify_ship else None
    wanted = (
        local_day(f.ship_by) + WITHOUT_ESTIMATE
        if ships_at is None
        else ships_at.date() + AFTER_ESTIMATE
    )
    return next((d for d in dates if local_day(d) >= wanted), dates[-1])


def moved(f: ReceiptFields, to: datetime, at: datetime) -> ShipByChange:
    """The change to ``to``, from the date Etsy first gave."""
    original = f.ship_by_change.original if f.ship_by_change else f.ship_by
    return ShipByChange(original=original or to, to=to, at=at)


def local_day(at: datetime) -> date:
    """The day on the PC's clock: Etsy's ship-by is the last minute of the shop's day."""
    return at.astimezone().date()


def day_text(day: date) -> str:
    return f"{day.day} {day:%b}"
