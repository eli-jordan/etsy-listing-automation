"""The ``etsy_draft`` stage: a custom listing's Etsy draft, created once with
``createDraftListing`` (ADR-0064). It mints ``etsy_listing_id``, which
Printify's publish mints for a stock listing, and does nothing after that:
``etsy_listing`` keeps the copy and settings in step from then on."""

from __future__ import annotations

from contextlib import suppress
from dataclasses import dataclass, replace
from typing import Final, override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.listings import (
    DraftListing,
    EtsyDeployClient,
    ensure_processing_profile,
    find_processing_profile,
)
from etsy_listings.core.clients.etsy.models import Listing as EtsyListing
from etsy_listings.core.clients.etsy.shopcatalog import EtsyShopCatalog, ShopCatalogError
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.engine.change import Drift, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages.etsy_listing import partner_name as partner_name_for
from etsy_listings.core.engine.stages.etsy_listing import return_policy_terms
from etsy_listings.core.engine.stages.etsy_target import (
    ETSY_LISTING_ID_KEY,
    check_etsy_shop,
    etsy_listing_id,
)
from etsy_listings.core.engine.stages.gates import (
    check_copy_is_concrete,
    check_custom_garment,
    check_garment_profile_chosen,
    concrete_description,
)
from etsy_listings.core.engine.stages.printify_product import resolve_variant_pricing
from etsy_listings.core.engine.stages.product_document import money
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.workspace.workspace import Workspace

NO_SHOP_CONSEQUENCE = "this custom listing will not be created on Etsy"

T_SHIRT_TAXONOMY_ID: Final = 482
"""Etsy's T-shirts category, which spike 8's draft was accepted in. Printify
picks it for a stock listing; nothing picks it for a custom one."""

DRAFT_QUANTITY: Final = 999
"""Made to order, so never sold out: spike 8's quantity, the same on every offering."""

UNSET_PROCESSING_PROFILE: Final = 0
"""``desired``'s placeholder for the processing profile when the shop lacks
the 3 to 7 day one: ``apply`` creates it, and only ``apply`` writes."""


class AppliedEtsyDraft(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    listing_id: int


@dataclass(frozen=True)
class EtsyDraftDesired:
    draft: DraftListing | None
    """``None`` once the draft exists: it is created once and never rewritten."""
    partner_name: str | None = None


class EtsyDraftStage(Stage[EtsyDraftDesired, AppliedEtsyDraft, EtsyListing]):
    name = "etsy_draft"
    local = False
    group: str | None = None
    applied_model = AppliedEtsyDraft

    @override
    def desired(
        self, ctx: RunContext, listing: str, applied: AppliedEtsyDraft | None
    ) -> EtsyDraftDesired | Blocked:
        if applied is not None:
            return EtsyDraftDesired(draft=None)
        blocked = check_etsy_shop(ctx, consequence=NO_SHOP_CONSEQUENCE)
        if blocked is not None:
            return blocked
        return _first_draft(ctx, listing)

    @override
    def read_live(
        self, ctx: RunContext, listing: str, lock: Lockfile, applied: AppliedEtsyDraft | None
    ) -> EtsyListing | None:
        del listing, applied
        listing_id = etsy_listing_id(lock)
        if listing_id is None:
            return None
        return ctx.require_etsy().get_listing(listing_id)

    @override
    def plan(
        self, desired: EtsyDraftDesired, applied: AppliedEtsyDraft | None, live: EtsyListing | None
    ) -> Verdict:
        if applied is None:
            return Verdict.work("creating the custom listing's Etsy draft")
        if live is None:
            gone = Drift(path="listing", last_applied=applied.listing_id, live="not on Etsy")
            return Verdict.no_work(drift=(gone,))
        return Verdict.no_work()

    @override
    def apply(
        self,
        ctx: RunContext,
        desired: EtsyDraftDesired,
        applied: AppliedEtsyDraft | None,
        live: EtsyListing | None,
        lock: Lockfile,
    ) -> StageApplyResult:
        del applied, live, lock
        if desired.draft is None:
            raise RuntimeError("etsy_draft planned work for a draft that already exists")
        client = ctx.require_etsy()
        shop_id = ctx.workspace.defaults.etsy.require_shop_id()
        draft = desired.draft
        if draft.readiness_state_id == UNSET_PROCESSING_PROFILE:
            ctx.emit("creating the 3 to 7 day processing profile")
            profile = ensure_processing_profile(client, shop_id)
            draft = replace(draft, readiness_state_id=profile.readiness_state_id)
        ctx.emit("creating the Etsy draft")
        created = client.create_draft_listing(shop_id, draft)
        _check_partner(client, created, draft, desired.partner_name)
        ctx.emit(f"created Etsy draft {created.listing_id}")
        return StageApplyResult(
            applied=AppliedEtsyDraft(listing_id=created.listing_id).model_dump(mode="json"),
            remote={ETSY_LISTING_ID_KEY: created.listing_id},
        )


def _first_draft(ctx: RunContext, listing: str) -> EtsyDraftDesired | Blocked:
    workspace = ctx.workspace
    config = workspace.load_listing(listing)
    description = _description(workspace, config)
    if isinstance(description, Blocked):
        return description
    profile = workspace.load_garment_profile(config.garment_profile)
    defaults = workspace.defaults.etsy.listing_defaults
    shop_id = workspace.defaults.etsy.require_shop_id()
    client = ctx.require_etsy()
    catalog = EtsyShopCatalog(client, shop_id)
    shipping_name = config.etsy.shipping_profile or defaults.shipping_profile
    if shipping_name is None:
        return Blocked(
            f"{NO_SHOP_CONSEQUENCE}: no shipping_profile is configured for it.\n"
            "Set etsy.shipping_profile, or shop.yaml's etsy.listing_defaults.shipping_profile."
        )
    partner_name: str | None = None
    partner_id: int | None = None
    try:
        shipping = catalog.shipping_profile(shipping_name)
        policy = catalog.return_policy(return_policy_terms(defaults.return_policy))
        if defaults.who_made == "someone_else":
            partner_name = partner_name_for(config, profile, defaults.production_partner)
            partner_id = catalog.production_partner(partner_name).production_partner_id
    except ShopCatalogError as exc:
        return Blocked(f"{NO_SHOP_CONSEQUENCE}: {exc}")
    prices = [variant.price for variant in resolve_variant_pricing(ctx, listing).variants]
    if not prices:
        return Blocked(f"{NO_SHOP_CONSEQUENCE}: none of its colours and sizes is made.")
    draft = DraftListing(
        title=config.etsy.title,
        description=description,
        price=money(min(prices), workspace.defaults.etsy.currency),
        quantity=DRAFT_QUANTITY,
        taxonomy_id=T_SHIRT_TAXONOMY_ID,
        who_made=defaults.who_made,
        when_made=defaults.when_made,
        shipping_profile_id=shipping.shipping_profile_id,
        readiness_state_id=_processing_profile_id(ctx, client, shop_id),
        production_partner_id=partner_id,
        return_policy_id=policy.return_policy_id,
        is_supply=defaults.is_supply,
    )
    return EtsyDraftDesired(draft=draft, partner_name=partner_name)


def _description(workspace: Workspace, config: Listing) -> str | Blocked:
    """The draft's description, once the listing is one a draft can be made of."""
    blocked = check_garment_profile_chosen(config.garment_profile) or check_copy_is_concrete(
        title=config.etsy.title, lead=config.etsy.description.lead
    )
    if blocked is None:
        profile = workspace.load_garment_profile(config.garment_profile)
        blocked = check_custom_garment(config, profile)
    if blocked is not None:
        return blocked
    return concrete_description(config.etsy, workspace.compose_description)


def _processing_profile_id(ctx: RunContext, client: EtsyDeployClient, shop_id: int) -> int:
    configured = ctx.workspace.capture_settings().custom_designs.processing_profile_id
    if configured is not None:
        return configured
    found = find_processing_profile(client.processing_profiles(shop_id))
    return found.readiness_state_id if found is not None else UNSET_PROCESSING_PROFILE


class ProductionPartnerDroppedError(UserFacingError):
    pass


def _check_partner(
    client: EtsyDeployClient, created: EtsyListing, draft: DraftListing, name: str | None
) -> None:
    """Etsy accepts an unknown partner id and leaves the listing with none
    (spike 8), so the answer is read. A draft without its partner is deleted
    rather than kept: this stage would otherwise make a second one next run."""
    wanted = draft.production_partner_id
    if wanted is None or wanted in {p.production_partner_id for p in created.production_partners}:
        return
    removed = False
    # A token granted before listings_d is refused with an auth error, not an API one.
    with suppress(EtsyApiError, EtsyAuthError):
        client.delete_listing(created.listing_id)
        removed = True
    left = "It was deleted again." if removed else f"Delete draft {created.listing_id} on Etsy."
    raise ProductionPartnerDroppedError(
        f"Etsy created the custom listing's draft without its production partner "
        f"{name} ({wanted}). {left}\n"
        f"Check {name} is a production partner in Shop Manager, then deploy again."
    )
