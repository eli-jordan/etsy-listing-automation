"""A carrier's own tracking page for the names Etsy gives carriers."""

from __future__ import annotations

from typing import Final
from urllib.parse import quote

_TRACKERS: Final[dict[str, str]] = {
    "usps": "https://tools.usps.com/go/TrackConfirmAction?tLabels={}",
    "ups": "https://www.ups.com/track?tracknum={}",
    "fedex": "https://www.fedex.com/fedextrack/?trknbr={}",
    "dhl": "https://www.dhl.com/global-en/home/tracking.html?tracking-id={}",
    "royal mail": "https://www.royalmail.com/track-your-item#/tracking-results/{}",
    "canada post": "https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor={}",
    "postnord": "https://tracking.postnord.com/tracking.html?id={}",
}


def carrier_tracking_url(carrier: str, number: str) -> str | None:
    """``None`` for a carrier without a known page; Etsy's names vary in case and suffix
    ("DHL Express", "usps")."""
    name = carrier.strip().casefold()
    for prefix, template in _TRACKERS.items():
        if name == prefix or name.startswith(f"{prefix} "):
            return template.format(quote(number, safe=""))
    return None
