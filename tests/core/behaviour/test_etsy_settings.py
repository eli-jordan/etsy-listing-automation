"""A listing's Etsy settings resolved against the Etsy fake alone, with no stage or run: the
fake is one adapter of the Etsy client, the real HTTP client the other."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import (
    Listing,
    ProductionPartner,
    ReturnPolicy,
    ShippingProfile,
    ShopSection,
)
from etsy_listings.core.clients.etsy.shopcatalog import ReturnPolicyTerms
from etsy_listings.core.config.defaults import EtsyListingDefaults
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing as ListingConfig
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages.etsy_settings import (
    NO_SHIPPING_PROFILE,
    EtsySettings,
    ResolvedSettings,
    WantedSettings,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, set_etsy_listing_defaults

SHOP_ID = 12345678
CONSEQUENCE = "this listing will not be set up on Etsy"
SHIPPING = ShippingProfile(shipping_profile_id=1, title="NOK standard tee")
POLICY = ReturnPolicy(
    return_policy_id=99, accepts_returns=True, accepts_exchanges=True, return_deadline=30
)
PARTNER = ProductionPartner(production_partner_id=5785693, partner_name="Monster Digital")
PRINTIFY = ProductionPartner(production_partner_id=4412001, partner_name="Printify")
SECTION = ShopSection(shop_section_id=7, title="Hiking")
WANTED = WantedSettings(
    shipping_profile="NOK standard tee",
    return_policy=ReturnPolicyTerms(accepts_returns=True, accepts_exchanges=True),
    production_partner="Monster Digital",
    needs_partner=True,
    section=None,
)
CUSTOM = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "A photo", "required": True, "fills": "subject"}
    ],
}


def _etsy() -> FakeEtsyListingClient:
    return FakeEtsyListingClient(
        shipping_profiles=[SHIPPING],
        policies=[POLICY],
        production_partners=[PARTNER, PRINTIFY],
        sections=[SECTION],
    )


def _settings(etsy: FakeEtsyListingClient, configured: int | None = None) -> EtsySettings:
    return EtsySettings(etsy, SHOP_ID, lambda: configured)


def _resolve(wanted: WantedSettings) -> ResolvedSettings | Blocked:
    return _settings(_etsy()).resolve(wanted, consequence=CONSEQUENCE)


def _refusal(wanted: WantedSettings) -> str:
    refused = _resolve(wanted)
    assert isinstance(refused, Blocked), refused
    return refused.message


def _resolved(wanted: WantedSettings) -> ResolvedSettings:
    resolved = _resolve(wanted)
    assert isinstance(resolved, ResolvedSettings), resolved
    return resolved


def test_each_setting_resolves_to_the_shops_resource() -> None:
    resolved = _resolved(replace(WANTED, section="Hiking"))

    assert resolved.shipping_profile == SHIPPING
    assert resolved.return_policy == POLICY
    assert resolved.production_partner == PARTNER
    assert resolved.section == SECTION


def test_no_section_is_looked_up_when_none_is_named() -> None:
    assert _resolved(WANTED).section is None


def test_no_partner_is_looked_up_when_the_seller_makes_the_item() -> None:
    resolved = _resolved(replace(WANTED, needs_partner=False, production_partner="Nobody"))

    assert resolved.production_partner is None


def test_no_shipping_profile_named_is_one_refusal_after_the_consequence() -> None:
    message = _refusal(replace(WANTED, shipping_profile=None))

    assert message == f"{CONSEQUENCE}: {NO_SHIPPING_PROFILE}"


def test_a_shipping_profile_the_shop_lacks_is_refused_with_the_catalogs_message() -> None:
    message = _refusal(replace(WANTED, shipping_profile="Express"))

    assert message.startswith(f"{CONSEQUENCE}: ")
    assert "Express" in message


def test_a_partner_the_shop_lacks_is_refused() -> None:
    assert "Gooten" in _refusal(replace(WANTED, production_partner="Gooten"))


def test_a_section_the_shop_lacks_is_refused() -> None:
    assert "Climbing" in _refusal(replace(WANTED, section="Climbing"))


def test_the_configured_processing_profile_wins() -> None:
    listing = Listing(listing_id=1, readiness_state_id=55)

    assert _settings(_etsy(), configured=42).processing_profile(listing) == 42


def test_a_listings_own_processing_profile_comes_next() -> None:
    listing = Listing(listing_id=1, readiness_state_id=55)

    assert _settings(_etsy()).processing_profile(listing) == 55


def test_with_neither_the_shops_3_to_7_day_profile_is_found() -> None:
    etsy = _etsy()
    made = etsy.create_processing_profile(SHOP_ID, min_days=3, max_days=7)

    assert _settings(etsy).processing_profile(None) == made.readiness_state_id


def test_a_shop_without_one_has_none_until_it_is_ensured() -> None:
    etsy = _etsy()
    settings = _settings(etsy)

    assert settings.processing_profile(None) is None
    created = settings.ensure_processing_profile(None)

    assert [p.readiness_state_id for p in etsy.processing_profiles(SHOP_ID)] == [created]
    assert settings.processing_profile(None) == created


def _listing(root: Path, *, kind: str) -> tuple[ListingConfig, GarmentProfile, EtsyListingDefaults]:
    set_etsy_listing_defaults(root, production_partner="Printify")
    if kind == "custom":
        edit_listing(root, kind="custom", custom=CUSTOM)
    workspace = Workspace.discover(root_override=root)
    config = workspace.load_listing(LISTING)
    profile = workspace.load_garment_profile(config.garment_profile)
    return config, profile, workspace.defaults.etsy.listing_defaults


def test_a_custom_listings_partner_is_its_garments_print_provider(workspace_root: Path) -> None:
    config, profile, defaults = _listing(workspace_root, kind="custom")

    assert WantedSettings.of(config, profile, defaults).production_partner == "Monster Digital"


def test_a_stock_listing_names_the_shops_partner(workspace_root: Path) -> None:
    config, profile, defaults = _listing(workspace_root, kind="stock")

    assert WantedSettings.of(config, profile, defaults).production_partner == "Printify"


def test_the_listings_own_shipping_profile_wins_over_the_shops(workspace_root: Path) -> None:
    edit_listing(
        workspace_root,
        etsy={"shipping_profile": "Express", "title": "", "description": {"lead": ""}},
    )
    config, profile, defaults = _listing(workspace_root, kind="stock")

    assert WantedSettings.of(config, profile, defaults).shipping_profile == "Express"
