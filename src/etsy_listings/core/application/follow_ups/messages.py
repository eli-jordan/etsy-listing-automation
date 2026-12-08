"""The follow-up messages filled for one order, with the custom orders' rule that a line whose
placeholder is empty is left out (``buyer_messages.fill_segments``)."""

from __future__ import annotations

import re
from typing import Final

from etsy_listings.core.application.buyer_messages import (
    Filled,
    Value,
    fill_segments,
)
from etsy_listings.core.application.follow_ups.templates import template_text
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FollowUpKind,
    FollowUpsSettings,
)
from etsy_listings.core.conversations.conversation import alike
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.workspace.workspace import Workspace

KNOWN: Final = frozenset(FOLLOW_UP_PLACEHOLDERS)

REVIEW_URL: Final = "https://www.etsy.com/your/purchases"
"""Where a buyer reviews what they bought: Etsy has no link to one order's review form."""

SAMPLE: Final[dict[str, Value]] = {
    "buyer_first_name": "Sam",
    "product": "Debugging Duck Tee",
    "tracking_url": "https://www.ups.com/track?tracknum=1Z999AA10123456784",
    "tracking_number": "1Z999AA10123456784",
    "carrier": "UPS",
    "review_url": REVIEW_URL,
}
"""The sample order the Messages tab's preview fills, beside the shop's name and signature."""

_TITLE_BREAK: Final = re.compile(r"\s*(?:[,|•]|\s[-–—]\s)")


def short_title(title: str) -> str:
    """An Etsy title's lead phrase: titles carry search keywords after a comma or bar."""
    return _TITLE_BREAK.split(title.strip(), maxsplit=1)[0].strip()


def values_for(workspace: Workspace, f: FollowUp, settings: FollowUpsSettings) -> dict[str, Value]:
    parcel = f.parcels[-1] if f.parcels else None
    return {
        "buyer_first_name": f.buyer_first_name,
        "product": product_name(f),
        "tracking_url": parcel.url if parcel else None,
        "tracking_number": parcel.number if parcel else None,
        "carrier": parcel.carrier if parcel else None,
        "review_url": REVIEW_URL,
        "shop_name": workspace.defaults.etsy.shop_name,
        "signature": settings.signature,
    }


def preview(workspace: Workspace, text: str) -> Filled:
    """``text`` filled for the sample order, signed as ``settings.yaml`` says. Refused on a
    placeholder no follow-up fills."""
    settings = workspace.capture_settings().follow_ups
    values = {
        **SAMPLE,
        "shop_name": workspace.defaults.etsy.shop_name,
        "signature": settings.signature,
    }
    return fill(text, values)


def product_name(f: FollowUp) -> str | None:
    """The first item's lead title phrase, "and N more" for the rest."""
    titles = [short_title(title) for item in f.items if (title := item.display_title).strip()]
    if not titles:
        return None
    more = len(f.items) - 1
    return titles[0] if more == 0 else f"{titles[0]} and {more} more"


def fill(text: str, values: dict[str, Value]) -> Filled:
    return fill_segments(text, values, known=KNOWN)


def draft(
    workspace: Workspace, f: FollowUp, kind: FollowUpKind, settings: FollowUpsSettings
) -> str:
    return fill(template_text(workspace, kind), values_for(workspace, f, settings)).text


def recognise(workspace: Workspace, f: FollowUp, text: str) -> FollowUpKind | None:
    """The follow-up message the seller's ``text`` is, of those not sent yet: the one whose
    draft it reads alike. A message sent from Etsy's app, or pasted without the extension's
    panel, arrives with no kind."""
    settings = workspace.capture_settings().follow_ups
    unsent = [kind for kind in FOLLOW_UP_KINDS if f.message(kind).sent_at is None]
    return next((k for k in unsent if alike(text, draft(workspace, f, k, settings))), None)
