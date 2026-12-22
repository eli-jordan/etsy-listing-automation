"""What each push says, in the app's own words (technical design, *Wording*). A push carries the
buyer's first name and what the order needs: never a message, a surname, an address, a price or
a pronoun, because the lock screen shows it to anyone holding the phone."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Final

from etsy_listings.core.orders.presentation import Tone
from etsy_listings.core.push.alerts import Alert
from etsy_listings.core.push.needs import Need, Reason
from etsy_listings.core.push.sender import Push

ORDERS_PATH = "/orders"
"""The Orders page, which opens on its Needs you filter while anything needs the seller."""

SUMMARY_NAMES: Final = 4
"""A summary names at most this many orders, then counts the rest."""
WEEK: Final = 7
"""The roll-up names the weekday an order joined within a week, else its date."""

ETSY_URL: Final = "https://www.etsy.com"
"""Where a templated message's button opens Etsy; a simulator passes its own address."""

# The title and the summary's noun. The title leads with an emoji for the kind of action, then
# says what to do, as the order's Next card does. ``{name}`` is the first name or "A buyer",
# ``{whose}`` its possessive; ``{object}`` and ``{owner}`` the same mid-sentence ("a buyer",
# "a buyer's"). Kept consistent with the Orders list's labels (``core/orders/presentation.py``,
# ``core/follow_ups/progress.py``).
_WORDS: Final[dict[Reason, tuple[str, str]]] = {
    "ship_by_risk": ("⏰ {whose} order may ship late", "late order"),
    "question": ("💬 Answer {owner} question", "question"),
    "needs_photo": ("📸 Ask {object} for a new photo", "photo"),
    "awaiting_review": ("🎨 Pick the design for {owner} proof", "designs"),
    "proof_ready": ("🎨 Pick the design for {owner} proof", "proof"),
    "awaiting_seller": ("💬 {whose} order is waiting on you", "order"),
    "extra_revision_requested": ("✏️ {name} asked for an extra revision", "change request"),
    "on_hold_in_printify": ("🖨️ Approve {owner} order in Printify", "Printify hold"),
    "blocked": ("⛔ {whose} order is blocked", "blocked order"),
    "printify_approval": ("🖨️ Approve {owner} order in Printify", "Printify approval"),
    "reply_to_read": ("🙂 Is {object} happy?", "reply"),
    "asking": ("❓ A message to {object} needs a look", "message"),
    "shipped": ("📦 Send {object} the shipped note", "shipped note"),
    "delivered": ("👋 Check in with {object}", "check-in"),
    "review-request": ("⭐ Ask {object} for a review", "review request"),
}

_DOT: Final[dict[Tone, str]] = {
    "accent": "🟠",
    "warn": "🟡",
    "error": "🔴",
    "ok": "🟢",
    "neutral": "⚪",
    "busy": "🔵",
}
"""The status tag's colour, as a notification can only show text."""

APPROVE_IN_PRINTIFY: Final = "Approve in Printify"
SEND_ON_ETSY: Final = "Send on Etsy"
_PRINTIFY: Final[frozenset[Reason]] = frozenset({"on_hold_in_printify", "printify_approval"})


def turned_on(needs_you: int) -> Push:
    """**Send a test**: proves the device is reached, and sets the badge like any push."""
    body = f"Orders that need you: {needs_you}" if needs_you else "Nothing needs you right now"
    return Push(
        title="✅ Notifications are on", body=body, path=ORDERS_PATH, badge=needs_you, tag="test"
    )


def needs_you_push(need: Need, *, badge: int, etsy_url: str = ETSY_URL) -> Push:
    """One order that joined Needs you; a tap opens it. The order card's facts under the title:
    the item with its colour and size, then the status and the ship-by day. An order waiting
    for Printify approval gets a button to Printify, and a templated follow-up message one to
    Etsy, where the Listings extension fills the message in."""
    action, action_url = _button(need, etsy_url)
    return Push(
        title=_fill(_WORDS[need.reason][0], need),
        body="\n".join(line for line in _lines(need) if line),
        path=f"{ORDERS_PATH}/{need.receipt}",
        badge=badge,
        tag=f"order-{need.receipt}",
        image=need.image,
        action=action,
        action_url=action_url,
    )


def _lines(need: Need) -> list[str]:
    """The item with its colour and size, then the status and ship-by day; a late order says
    why first, as its ship-by day is the news."""
    status = f"{_DOT[need.tone]} {need.status}" if need.status else ""
    if need.reason == "ship_by_risk":
        return [need.detail, _joined(need.item, status)]
    ship_by = f"Ship by {need.ship_by}" if need.ship_by else ""
    return [_joined(need.item, need.variant), _joined(status, ship_by)]


def _joined(*parts: str) -> str:
    return " · ".join(part for part in parts if part)


def _button(need: Need, etsy_url: str) -> tuple[str, str]:
    if need.reason in _PRINTIFY and need.printify_url:
        return APPROVE_IN_PRINTIFY, need.printify_url
    if need.etsy_send:
        return SEND_ON_ETSY, etsy_url.rstrip("/") + need.etsy_send
    return "", ""


def summary(needs: Sequence[Need], *, badge: int) -> Push:
    """Several orders that joined Needs you in one check: one push, opening Orders."""
    named = [f"{_whose(need)} {_WORDS[need.reason][1]}" for need in needs[:SUMMARY_NAMES]]
    rest = len(needs) - len(named)
    if rest:
        named.append(f"{rest} more")
    body = named[0] if len(named) == 1 else f"{', '.join(named[:-1])} and {named[-1]}"
    return Push(
        title=f"📋 {len(needs)} orders need you",
        body=body,
        path=ORDERS_PATH,
        badge=badge,
        tag="needs-you",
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
        title, sentences = f"⚠️ {alerts[0].title}", [alerts[0].body, *also[1:]]
    else:
        need, since = oldest
        title = "☀️ 1 order needs you" if orders == 1 else f"☀️ {orders} orders need you"
        noun = _WORDS[need.reason][1]
        when = _since(since.astimezone().date(), today)
        sentences = [f"Oldest: {_whose(need)} {noun}, since {when}.", *also]
    return Push(
        title=title,
        body="\n".join(sentences),
        path=ORDERS_PATH,
        badge=badge,
        tag="rollup",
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
        title=f"⚠️ {alert.title}",
        body=alert.body,
        path=alert.path,
        badge=badge,
        tag=f"alert-{alert.id}",
    )


def _fill(template: str, need: Need) -> str:
    return template.format(
        name=need.first_name or "A buyer",
        whose=_whose(need),
        object=need.first_name or "a buyer",
        owner=_whose(need) if need.first_name else "a buyer's",
        item=need.item,
        detail=need.detail,
    )


def _whose(need: Need) -> str:
    """As the Orders list writes it: "James'" for a name ending in s."""
    name = need.first_name or "A buyer"
    return f"{name}'" if name.endswith("s") else f"{name}'s"
