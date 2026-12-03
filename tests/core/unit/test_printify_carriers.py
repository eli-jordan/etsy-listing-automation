"""Printify carrier codes as Etsy carrier names (design.md, *Etsy order
lifecycle*): a name Etsy recognises keeps the carrier's tracking states, and
``other`` loses them, so ``other`` is only for a code nobody has mapped."""

from __future__ import annotations

import logging

import pytest

from etsy_listings.core.clients.printify.carriers import (
    ETSY_CARRIER_NAMES,
    ETSY_US_CARRIERS,
    etsy_carrier_name,
)


def test_ups_mail_innovations_ships_as_ups() -> None:
    """Spike 9: Etsy showed "Shipped with UPS" for Printify's UPS Mail
    Innovations tracking."""
    assert etsy_carrier_name("UPS_MAIL_INNOVATIONS") == "UPS"


@pytest.mark.parametrize(
    "code",
    [
        "UPS_MAIL_INNOVATIONS",
        "ups_mail_innovations",
        "UPS Mail Innovations",
        "ups-mail-innovations",
    ],
)
def test_codes_are_matched_whatever_their_case_and_separators(code: str) -> None:
    """Printify's docs spell codes lowercase (``usps``) while real orders
    carry ``UPS_MAIL_INNOVATIONS``; they are not normalised."""
    assert etsy_carrier_name(code) == "UPS"


def test_every_mapped_name_is_a_carrier_etsy_lists_from_the_us() -> None:
    assert set(ETSY_CARRIER_NAMES.values()) <= ETSY_US_CARRIERS


@pytest.mark.parametrize("code", ["DHL_GLOBAL_MAIL", "DHL_ECOMMERCE", "dhl-ecommerce"])
def test_dhl_ecommerce_ships_as_etsys_dhl(code: str) -> None:
    """Etsy lists no "DHL eCommerce" from the US."""
    assert etsy_carrier_name(code) == "DHL"


def test_an_unknown_code_ships_as_other_with_a_warning(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING):
        assert etsy_carrier_name("PIGEON_POST") == "other"

    assert "PIGEON_POST" in caplog.text


def test_a_known_code_logs_nothing(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING):
        etsy_carrier_name("DHL_GLOBAL_MAIL")

    assert caplog.text == ""
