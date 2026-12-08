"""What each push says, in the app's own words (technical design, *Wording*). A push carries the
buyer's first name and what the order needs: never a message, a surname, an address, a price or
a pronoun, because the lock screen shows it to anyone holding the phone."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Final

from etsy_listings.core.push.alerts import Alert
from etsy_listings.core.push.needs import Need, Reason
from etsy_listings.core.push.sender import Push

ORDERS_PATH = "/orders"
"""The Orders page, which opens on its Needs you filter while anything needs the seller."""

SUMMARY_NAMES: Final = 4
"""A summary names at most this many orders, then counts the rest."""

# Title, body and the summary's noun. ``{name}`` is the first name or "A buyer", ``{whose}``
# its possessive; ``{item}`` the shortened listing title. Kept consistent with the Orders list's
# labels (``core/orders/presentation.py`` ``_LABEL``, ``core/follow_ups/progress.py``).
_WORDS: Final[dict[Reason, tuple[str, str, str]]] = {
    "question": ("{name} has a question", "About the {item}", "question"),
    "needs_photo": ("{whose} order needs a photo", "{item}", "photo"),
    "awaiting_review": ("{whose} designs are ready to review", "{item}", "designs"),
    "proof_ready": ("{whose} proof is ready to send", "{item}", "proof"),
    "awaiting_seller": ("{whose} order is waiting on you", "{item}", "order"),
    "extra_revision_requested": ("{name} asked for another change", "{item}", "change request"),
    "on_hold_in_printify": ("{whose} order is on hold in Printify", "{item}", "Printify hold"),
    "blocked": ("{whose} order is blocked", "{item}", "blocked order"),
    "printify_approval": ("{whose} order needs Printify approval", "{item}", "Printify approval"),
    "reply_to_read": ("{name} replied", "Open the order to read it", "reply"),
    "asking": ("A message to {object} needs a look", "{item}", "message"),
    "shipped": ("{whose} shipped note is ready", "{item}", "shipped note"),
    "delivered": ("{whose} check-in is ready", "{item}", "check-in"),
    "review-request": ("{whose} review request is ready", "{item}", "review request"),
}


def turned_on(needs_you: int) -> Push:
    """**Send a test**: proves the device is reached, and sets the badge like any push."""
    body = f"Orders that need you: {needs_you}" if needs_you else "Nothing needs you right now"
    return Push(title="Notifications are on", body=body, path=ORDERS_PATH, badge=needs_you)


def needs_you_push(need: Need, *, badge: int) -> Push:
    """One order that joined Needs you; the tap opens it."""
    title, body, _noun = _WORDS[need.reason]
    return Push(
        title=_fill(title, need),
        body=_fill(body, need),
        path=f"{ORDERS_PATH}/{need.receipt}",
        badge=badge,
    )


def summary(needs: Sequence[Need], *, badge: int) -> Push:
    """Several orders that joined Needs you in one check: one push, opening Orders."""
    named = [f"{_whose(need)} {_WORDS[need.reason][2]}" for need in needs[:SUMMARY_NAMES]]
    rest = len(needs) - len(named)
    if rest:
        named.append(f"{rest} more")
    body = named[0] if len(named) == 1 else f"{', '.join(named[:-1])} and {named[-1]}"
    return Push(title=f"{len(needs)} orders need you", body=body, path=ORDERS_PATH, badge=badge)


def alert_push(alert: Alert, *, badge: int) -> Push:
    """A shop alert that just opened; the tap opens what fixes it."""
    return Push(title=alert.title, body=alert.body, path=alert.path, badge=badge)


def _fill(template: str, need: Need) -> str:
    return template.format(
        name=need.first_name or "A buyer",
        whose=_whose(need),
        object=need.first_name or "a buyer",
        item=need.item,
    )


def _whose(need: Need) -> str:
    """As the Orders list writes it: "James'" for a name ending in s."""
    name = need.first_name or "A buyer"
    return f"{name}'" if name.endswith("s") else f"{name}'s"
