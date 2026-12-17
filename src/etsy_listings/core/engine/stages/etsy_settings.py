"""A listing's Etsy settings, named in ``listing.yaml`` and ``shop.yaml``, resolved to the shop's
ids, or refused with one message whichever stage asks."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from etsy_listings.core.clients.etsy.listings import (
    EtsyDeployClient,
    ensure_processing_profile,
    find_processing_profile,
)
from etsy_listings.core.clients.etsy.models import Listing as EtsyListing
from etsy_listings.core.clients.etsy.models import (
    ProductionPartner,
    ReturnPolicy,
    ShippingProfile,
    ShopSection,
)
from etsy_listings.core.clients.etsy.shopcatalog import (
    EtsyShopCatalog,
    ReturnPolicyTerms,
    ShopCatalogError,
)
from etsy_listings.core.config.defaults import EtsyListingDefaults
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.stage import Blocked

NO_SHIPPING_PROFILE = (
    "no shipping_profile is configured for it.\n"
    "Set etsy.shipping_profile in listing.yaml, or shop.yaml's "
    "etsy.listing_defaults.shipping_profile -- by name, from the shop's shipping profiles."
)


@dataclass(frozen=True)
class WantedSettings:
    """A listing's Etsy settings by name, before any lookup."""

    shipping_profile: str | None
    return_policy: ReturnPolicyTerms | None
    production_partner: str | None
    """``None`` names the shop's only partner."""
    needs_partner: bool
    """Etsy requires one when someone else makes the item (ADR-0028)."""
    section: str | None

    @classmethod
    def of(
        cls, config: Listing, profile: GarmentProfile, defaults: EtsyListingDefaults
    ) -> WantedSettings:
        """ADR-0028 as ADR-0064 amends it: a custom listing's partner is whoever prints the
        garment, by the garment profile's provider name. A stock listing names the shop's."""
        policy = defaults.return_policy
        return cls(
            shipping_profile=config.etsy.shipping_profile or defaults.shipping_profile,
            return_policy=(
                None
                if policy is None
                else ReturnPolicyTerms(
                    accepts_returns=policy.accepts_returns,
                    accepts_exchanges=policy.accepts_exchanges,
                    within_days=policy.within_days,
                )
            ),
            production_partner=(
                profile.print_provider if config.kind == "custom" else defaults.production_partner
            ),
            needs_partner=defaults.who_made == "someone_else",
            section=config.etsy.section,
        )


@dataclass(frozen=True)
class ResolvedSettings:
    shipping_profile: ShippingProfile
    return_policy: ReturnPolicy
    production_partner: ProductionPartner | None
    section: ShopSection | None
    catalog: EtsyShopCatalog
    """Names a live id from what was already fetched, issuing no request."""


class EtsySettings:
    """The shop's ids for a listing's settings and the processing profile custom listings
    share, read through either Etsy adapter."""

    def __init__(
        self,
        client: EtsyDeployClient,
        shop_id: int,
        configured_profile: Callable[[], int | None] = lambda: None,
        *,
        catalog: EtsyShopCatalog | None = None,
    ) -> None:
        self._client = client
        self._shop_id = shop_id
        self._configured_profile = configured_profile
        self._catalog = catalog
        """Read only when a processing profile is asked for, so a stock listing never reads
        ``settings.yaml``'s custom designs."""

    @classmethod
    def of(cls, ctx: RunContext) -> EtsySettings:
        workspace = ctx.workspace
        shop_id = workspace.defaults.etsy.require_shop_id()
        return cls(
            ctx.require_etsy(),
            shop_id,
            lambda: workspace.capture_settings().custom_designs.processing_profile_id,
            catalog=ctx.shop_catalog(shop_id),
        )

    def resolve(self, wanted: WantedSettings, *, consequence: str) -> ResolvedSettings | Blocked:
        """``consequence`` is what will not happen to the listing, from the user's side; every
        refusal follows it with the same reason, whichever stage asks."""
        if wanted.shipping_profile is None:
            return Blocked(f"{consequence}: {NO_SHIPPING_PROFILE}")
        catalog = (
            self._catalog
            if self._catalog is not None
            else EtsyShopCatalog(self._client, self._shop_id)
        )
        try:
            section = None if wanted.section is None else catalog.shop_section(wanted.section)
            shipping = catalog.shipping_profile(wanted.shipping_profile)
            policy = catalog.return_policy(wanted.return_policy)
            partner = (
                catalog.production_partner(wanted.production_partner)
                if wanted.needs_partner
                else None
            )
        except ShopCatalogError as exc:
            return Blocked(f"{consequence}: {exc}")
        return ResolvedSettings(shipping, policy, partner, section, catalog)

    def processing_profile(self, listing: EtsyListing | None) -> int | None:
        """The configured profile, else the listing's own, else the shop's 3 to 7 day one;
        ``None`` when the shop still lacks that one. Writes nothing."""
        configured = self._configured_profile()
        if configured is not None:
            return configured
        if listing is not None and listing.readiness_state_id is not None:
            return listing.readiness_state_id
        found = find_processing_profile(self._client.processing_profiles(self._shop_id))
        return None if found is None else found.readiness_state_id

    def ensure_processing_profile(self, listing: EtsyListing | None) -> int:
        """:meth:`processing_profile`, creating the shop's 3 to 7 day one when it lacks it."""
        found = self.processing_profile(listing)
        if found is not None:
            return found
        return ensure_processing_profile(self._client, self._shop_id).readiness_state_id
