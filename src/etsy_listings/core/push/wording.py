"""What each push says, in the app's own words (technical design, *Wording*). A push carries the
buyer's first name and what the order needs: never a message, a surname, an address, a price or
a pronoun, because the lock screen shows it to anyone holding the phone."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Final

from etsy_listings.core.push.alerts import Alert
from etsy_listings.core.push.needs import Need, Reason
from etsy_listings.core.push.sender import Push

ORDERS_PATH = "/orders"
"""The Orders page, which opens on its Needs you filter while anything needs the seller."""

SUMMARY_NAMES: Final = 4
"""A summary names at most this many orders, then counts the rest."""
WEEK: Final = 7
"""The roll-up names the weekday an order joined within a week, else its date."""

# Title, body and the summary's noun. ``{name}`` is the first name or "A buyer", ``{whose}``
# its possessive; ``{item}`` the shortened listing title, ``{detail}`` the need's own.
# Kept consistent with the Orders list's labels (``core/orders/presentation.py`` ``_LABEL``,
# ``core/follow_ups/progress.py``).
_WORDS: Final[dict[Reason, tuple[str, str, str]]] = {
    "ship_by_risk": ("{whose} order may ship late", "{detail}", "late order"),
    "question": ("{name} has a question", "About the {item}", "question"),
    "needs_photo": ("{whose} order needs a photo", "{item}", "photo"),
    "awaiting_review": ("{whose} designs are ready to review", "{item}", "designs"),
    "proof_ready": ("{whose} proof is ready to send", "{item}", "proof"),
    "awaiting_seller": ("{whose} order is waiting on you", "{item}", "order"),
    "extra_revision_requested": ("{name} asked for another change", "{item}", "change request"),
    "on_hold_in_printify": ("{whose} order is on hold in Printify", "{item}", "Printify hold"),
    "blocked": ("{whose} order is blocked", "{item}", "blocked order"),
    "printify_approval": ("{whose} order needs Printify approval", "{item}", "Printify approval"),
    "reply_to_read": ("{name} replied", "{item}", "reply"),
    "asking": ("A message to {object} needs a look", "{item}", "message"),
    "shipped": ("{whose} shipped note is ready", "{item}", "shipped note"),
    "delivered": ("{whose} check-in is ready", "{item}", "check-in"),
    "review-request": ("{whose} review request is ready", "{item}", "review request"),
}


OPEN_ORDER: Final = "Open order"
OPEN_ORDERS: Final = "Open Orders"


def turned_on(needs_you: int) -> Push:
    """**Send a test**: proves the device is reached, and sets the badge like any push."""
    body = f"Orders that need you: {needs_you}" if needs_you else "Nothing needs you right now"
    return Push(
        title="Notifications are on",
        body=body,
        path=ORDERS_PATH,
        badge=needs_you,
        tag="test",
        action=OPEN_ORDERS,
    )


def needs_you_push(need: Need, *, badge: int) -> Push:
    """One order that joined Needs you; the tap opens it. Under what it needs, the order card's
    facts: the item, its colour and size, and the ship-by day while it waits to ship."""
    title, body, _noun = _WORDS[need.reason]
    lines = [_fill(body, need), _facts(need, item="{item}" not in body)]
    return Push(
        title=_fill(title, need),
        body="\n".join(line for line in lines if line),
        path=f"{ORDERS_PATH}/{need.receipt}",
        badge=badge,
        tag=f"order-{need.receipt}",
        image=need.image,
        action=OPEN_ORDER,
    )


def _facts(need: Need, *, item: bool) -> str:
    """ "Ivory · L · Ship by 27 Dec", led by the item when the line above doesn't name it. The
    late push's line above already gives the ship-by day."""
    ship_by = f"Ship by {need.ship_by}" if need.ship_by and need.reason != "ship_by_risk" else ""
    parts = [need.item if item else "", need.variant, ship_by]
    return " · ".join(part for part in parts if part)


def summary(needs: Sequence[Need], *, badge: int) -> Push:
    """Several orders that joined Needs you in one check: one push, opening Orders, a line
    each."""
    named = [
        f"{_whose(need)} {_WORDS[need.reason][2]} · {need.item}" for need in needs[:SUMMARY_NAMES]
    ]
    rest = len(needs) - len(named)
    if rest:
        named.append(f"and {rest} more")
    return Push(
        title=f"{len(needs)} orders need you",
        body="\n".join(named),
        path=ORDERS_PATH,
        badge=badge,
        tag="needs-you",
        action=OPEN_ORDERS,
    )


def rollup(
    oldest: tuple[Need, datetime] | None,
    orders: int,
    alerts: Sequence[Alert],
    *,
    today: date,
    badge: int,
) -> Push:
    """The morning roll-up: the orders that need the seller and the oldest of them, then each
    open alert. With no orders, the first alert leads. ``today`` and the order's ``since`` are
    read on the PC's clock."""
    also = [f"Also: {alert.title}." for alert in alerts]
    if oldest is None:
        title, sentences = alerts[0].title, [alerts[0].body, *also[1:]]
    else:
        need, since = oldest
        title = "1 order needs you" if orders == 1 else f"{orders} orders need you"
        noun = _WORDS[need.reason][2]
        when = _since(since.astimezone().date(), today)
        sentences = [f"Oldest: {_whose(need)} {noun}, since {when}.", *also]
    return Push(
        title=title,
        body="\n".join(sentences),
        path=ORDERS_PATH,
        badge=badge,
        tag="rollup",
        action=OPEN_ORDERS,
    )


def _since(day: date, today: date) -> str:
    days = (today - day).days
    if days <= 0:
        return "today"
    if days == 1:
        return "yesterday"
    if days < WEEK:
        return f"{day:%A}"
    return f"{day:%b} {day.day}"


def alert_push(alert: Alert, *, badge: int) -> Push:
    """A shop alert that just opened; the tap opens what fixes it."""
    return Push(
        title=alert.title,
        body=alert.body,
        path=alert.path,
        badge=badge,
        tag=f"alert-{alert.id}",
        action="Open",
    )


def _fill(template: str, need: Need) -> str:
    return template.format(
        name=need.first_name or "A buyer",
        whose=_whose(need),
        object=need.first_name or "a buyer",
        item=need.item,
        detail=need.detail,
    )


def _whose(need: Need) -> str:
    """As the Orders list writes it: "James'" for a name ending in s."""
    name = need.first_name or "A buyer"
    return f"{name}'" if name.endswith("s") else f"{name}'s"
