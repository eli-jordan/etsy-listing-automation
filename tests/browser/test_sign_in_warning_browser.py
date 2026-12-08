"""The Etsy sign-in warning through the built SPA and the real connections API (interactions,
*The Etsy sign-in warning*): a throwaway workspace whose Etsy sign-in ends in 11 days.

Wiring only: the warning and the Etsy row's sub-line on the desktop, the chip's dot on a phone.
The day counts and the cases further off are Vitest's (``AdminPage.test.tsx``) and the API's
(``tests/server/behaviour/test_shop_api.py``). ``PUSH_SCREENSHOT_DIR`` saves the review
screenshots.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core import connections
from etsy_listings.core.clients.etsy.fakes import FakeEtsyShopClient
from etsy_listings.core.clients.etsy.models import Shop
from etsy_listings.core.clients.etsy.tokens import StoredTokens
from etsy_listings.core.config.secrets import ETSY_KEYSTRING_VAR, ETSY_SHARED_SECRET_VAR
from etsy_listings.core.workspace import layout

from tests.support.builders import set_etsy_shop_id
from tests.support.clients import FakeClients
from tests.support.mobile import PHONE_CONTEXT

pytestmark = pytest.mark.browser

SHOP_ID = 51007712
USER_ID = 81120455


@pytest.fixture
def expect(browser_type):
    from playwright.sync_api import expect as playwright_expect

    return playwright_expect


@pytest.fixture
def app_options(workspace_root: Path) -> dict[str, Any]:
    """Signed in to Etsy until 11 days from now, as the shop's owner."""
    set_etsy_shop_id(workspace_root, SHOP_ID)
    (workspace_root / layout.ENV_FILE).write_bytes(
        f"{ETSY_KEYSTRING_VAR}=key\n{ETSY_SHARED_SECRET_VAR}=secret\n".encode()
    )
    now = datetime.now(UTC)
    connections.etsy_token_store(workspace_root).save(
        StoredTokens(
            access_token="access",
            refresh_token="refresh",
            expires_at=now + timedelta(minutes=30),
            refresh_expires_at=now + timedelta(days=11, hours=12),
            scope="shops_r",
            user_id=USER_ID,
        )
    )
    owned = Shop(shop_id=SHOP_ID, shop_name="TakeAHikeTees", currency_code="USD")
    clients = FakeClients(etsy_shop=FakeEtsyShopClient(owned=owned))
    return {"clients": clients.factories()}


def capture(page, name: str) -> None:
    if directory := os.environ.get("PUSH_SCREENSHOT_DIR"):
        target = Path(directory)
        target.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(target / f"{name}.png"))


def test_connected_shops_warns_that_the_etsy_sign_in_ends(
    page, expect, calibrator_server: str
) -> None:
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{calibrator_server}/admin?section=connected")

    warning = page.get_by_role("alert")
    expect(warning).to_contain_text("in 11 days. Orders stop syncing after that.")
    expect(warning.locator("code")).to_have_text("etsy-listings auth")
    expect(page.get_by_test_id("connection-etsy")).to_contain_text("Sign-in ends ")
    capture(page, "sign-in-warning-desktop")


def test_the_phone_chip_carries_the_warning_dot(
    browser_type, expect, calibrator_server: str
) -> None:
    context = browser_type.new_context(**PHONE_CONTEXT)
    try:
        page = context.new_page()
        page.goto(f"{calibrator_server}/admin?section=connected")
        chip = page.get_by_role("link", name="Connected shops")
        expect(chip.get_by_role("img", name="Needs attention")).to_be_visible()
        expect(page.get_by_role("alert")).to_contain_text("in 11 days")
        capture(page, "sign-in-warning-phone")
    finally:
        context.close()
