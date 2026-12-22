"""One made-up push of each kind, for the simulator's sample buttons in Admin → Notifications:
the seller sees how each looks on a device without waiting for an order to need them. Every
needs-you reason has one, then the summary, the roll-up, an alert and the test. The wording and
the status labels are the real ones; the buyers, items and dates are invented."""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from typing import Final, Literal, get_args

from etsy_listings.core.orders.presentation import Tone
from etsy_listings.core.push.alerts import Alert
from etsy_listings.core.push.needs import Need, Reason, kind_of
from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import (
    alert_push,
    needs_you_push,
    rollup,
    summary,
    turned_on,
)

SampleKind = Literal[
    "printify_approval",
    "on_hold_in_printify",
    "shipped",
    "delivered",
    "review-request",
    "question",
    "awaiting_seller",
    "needs_photo",
    "awaiting_review",
    "proof_ready",
    "extra_revision_requested",
    "reply_to_read",
    "asking",
    "ship_by_risk",
    "blocked",
    "summary",
    "rollup",
    "alert",
    "test",
]
"""A needs-you reason by its own name, then the pushes that aren't about one order."""
SAMPLE_KINDS: Final[tuple[SampleKind, ...]] = get_args(SampleKind)
_RECEIPT: Final = 4270000901
"""Made-up receipts from here, each sample its own, so no sample replaces another."""


@dataclass(frozen=True)
class _Order:
    """A sample order: whose, its status as the Orders list shows it, and whether it shipped."""

    name: str
    status: str
    tone: Tone = "accent"
    shipped: bool = False
    detail: str = ""


_ORDERS: Final[dict[Reason, _Order]] = {
    "printify_approval": _Order("Alex", "Approve in Printify"),
    "on_hold_in_printify": _Order("Jo", "Approve in Printify"),
    "shipped": _Order("Tom", "Send shipped note", shipped=True),
    "delivered": _Order("Mei", "Send check-in", shipped=True),
    "review-request": _Order("Sam", "Ask for a review", shipped=True),
    "question": _Order("Noor", "Buyer asked a question"),
    "awaiting_seller": _Order("Priya", "Buyer asked a question"),
    "needs_photo": _Order("James", "Needs a clearer photo", "warn"),
    "awaiting_review": _Order("Sarah", "Pick a proof"),
    "proof_ready": _Order("Lena", "Pick a proof"),
    "extra_revision_requested": _Order("Omar", "Extra revision requested"),
    "reply_to_read": _Order("Tom", "Read Tom's reply", shipped=True),
    "asking": _Order("Mei", "What was this message?", "neutral", shipped=True),
    "ship_by_risk": _Order(
        "Priya", "Ship-by date at risk", "warn", detail="It's still on hold in Printify."
    ),
    "blocked": _Order("Alex", "Blocked", "error"),
}


def sample_push(kind: SampleKind, *, image: str | None, now: datetime) -> Push:
    """``image`` is a listing picture for the order samples; ``None`` leaves the app icon."""
    for reason in _ORDERS:
        if reason == kind:
            return needs_you_push(_need(reason, image), badge=3)
    if kind == "summary":
        return _summary(image)
    if kind == "rollup":
        return _rollup(image, now)
    if kind == "alert":
        return _alert(now)
    return turned_on(3)


def _need(reason: Reason, image: str | None) -> Need:
    """Take a Hike Tee in Sand · XL, to ship by 27 Dec unless it shipped."""
    order = _ORDERS[reason]
    detail = f"{order.detail} Ship by 23 Dec." if order.detail else ""
    return Need(
        receipt=_RECEIPT + list(_ORDERS).index(reason),
        first_name=order.name,
        item="Take a Hike Tee",
        reason=reason,
        kind=kind_of(reason),
        detail=detail,
        variant="Sand · XL",
        ship_by="" if order.shipped else "27 Dec",
        image=image,
        status=order.status,
        tone=order.tone,
    )


def _summary(image: str | None) -> Push:
    needs = [
        replace(_need("question", image), item="Western Pet Portrait Tee"),
        replace(_need("needs_photo", image), item="Metal Pet Portrait Tee"),
        replace(_need("shipped", image), item="Hiking Club Tee"),
        _need("awaiting_review", image),
        _need("blocked", image),
    ]
    return summary(needs, badge=5)


def _rollup(image: str | None, now: datetime) -> Push:
    backup = Alert("backup", "Backups need attention", "Open Backup in Admin.", "/admin")
    oldest = (_need("question", image), now - timedelta(days=2))
    return rollup(oldest, 4, [backup], today=now.astimezone().date(), badge=4)


def _alert(now: datetime) -> Push:
    ends = now.astimezone().date() + timedelta(days=12)
    alert = Alert(
        "etsy_sign_in",
        "Etsy sign-in ends in 12 days",
        f"Sign in again before {_month_day(ends)}, or orders stop syncing.",
        "/admin?section=connected",
    )
    return alert_push(alert, badge=0)


def _month_day(day: date) -> str:
    return f"{day:%B} {day.day}"
