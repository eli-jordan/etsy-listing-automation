"""Printify's carrier codes as the carrier names Etsy recognises.

Etsy derives pre-transit, in transit and delivered from the carrier, so a
shipment sent as ``other`` loses those states (spike 9; design.md, *Etsy order
lifecycle*). ``other`` is only for a code nobody has mapped yet, and it says so
in the log.
"""

from __future__ import annotations

import logging
import re

_log = logging.getLogger(__name__)

OTHER = "other"
"""Etsy's carrier for one it does not support: the tracking code still posts."""

ETSY_CARRIER_NAMES = {
    # Seen on the shop's real orders (spike 3). Etsy showed Printify's UPS
    # Mail Innovations tracking as "Shipped with UPS" (spike 9).
    "UPS_MAIL_INNOVATIONS": "UPS",
    # Seen once (spike 3). DHL Global Mail is DHL eCommerce's former name. Etsy
    # lists no DHL eCommerce from the US, only DHL (getShippingCarriers,
    # 2026-12-03).
    "DHL_GLOBAL_MAIL": "DHL",
    "DHL_ECOMMERCE": "DHL",
    # Not seen on an order yet: Printify's docs use ``usps`` as their example,
    # and the rest are the carriers its US providers name.
    "USPS": "USPS",
    "UPS": "UPS",
    "FEDEX": "FedEx",
    "DHL": "DHL",
    "DHL_EXPRESS": "DHL",
}
"""Keyed by the normalised code (:func:`_normalise`). Each name is one Etsy's
``getShippingCarriers`` lists for a US origin (:data:`ETSY_US_CARRIERS`), which
``createReceiptShipment``'s ``carrier_name`` takes."""

ETSY_US_CARRIERS = frozenset({"DHL", "FedEx", "UPS", "USPS", "uShip"})
"""``getShippingCarriers?origin_country_iso=US``, read by the custom deploy e2e on
2026-12-03 (run 47094133516); the e2e reads it again on every run."""


def _normalise(code: str) -> str:
    """Real orders say ``UPS_MAIL_INNOVATIONS``, the docs say ``usps``:
    Printify does not normalise codes, so case and separators are ignored."""
    return re.sub(r"[\s\-_]+", "_", code.strip()).upper()


def etsy_carrier_name(code: str) -> str:
    """The Etsy carrier name for a Printify shipment's ``carrier``, or
    ``other`` with a warning for a code not in :data:`ETSY_CARRIER_NAMES`."""
    name = ETSY_CARRIER_NAMES.get(_normalise(code))
    if name is not None:
        return name
    _log.warning(
        "Printify carrier %r has no Etsy carrier name; posting it as %r, which "
        "loses the carrier's tracking states on Etsy",
        code,
        OTHER,
    )
    return OTHER
