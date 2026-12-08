"""What each push says, in the app's own words (technical design, *Wording*)."""

from __future__ import annotations

from etsy_listings.core.push.sender import Push

ORDERS_PATH = "/orders"
"""The Orders page, which opens on its Needs you filter while anything needs the seller."""


def turned_on(needs_you: int) -> Push:
    """**Send a test**: proves the device is reached, and sets the badge like any push."""
    body = f"Orders that need you: {needs_you}" if needs_you else "Nothing needs you right now"
    return Push(title="Notifications are on", body=body, path=ORDERS_PATH, badge=needs_you)
