"""The ``etsy_draft`` stage: a custom listing's Etsy draft, created once with
``createDraftListing`` (ADR-0064). It mints ``etsy_listing_id``, which
Printify's publish mints for a stock listing, and does nothing after that:
``etsy_listing`` keeps the copy and settings in step from then on."""

from __future__ import annotations

from contextlib import suppress
from dataclasses import dataclass, replace
from typing import Final, override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.listings import DraftListing, EtsyDeployClient
from etsy_listings.core.clients.etsy.models import Listing as EtsyListing
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.engine.change import Drift, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages.etsy_settings import EtsySettings, WantedSettings
from etsy_listings.core.engine.stages.etsy_target import (
    ETSY_LISTING_ID_KEY,
    check_etsy_shop,
    etsy_listing_id,
)
from etsy_listings.core.engine.stages.gates import (
    check_copy_is_concrete,
    check_garment_profile_chosen,
    concrete_description,
    custom_garment_shape,
)
from etsy_listings.core.engine.stages.product_document import money
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.garment_shape.cells import listing_cells
from etsy_listings.core.garment_shape.facts import GarmentShape
from etsy_listings.core.workspace.workspace import Workspace

NO_SHOP_CONSEQUENCE = "this custom listing will not be created on Etsy"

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
            readiness = EtsySettings.of(ctx).ensure_processing_profile(None)
            draft = replace(draft, readiness_state_id=readiness)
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
    copy = _copy(workspace, config)
    if isinstance(copy, Blocked):
        return copy
    description, shape = copy
    profile = workspace.load_garment_profile(config.garment_profile)
    defaults = workspace.defaults.etsy.listing_defaults
    settings = EtsySettings.of(ctx)
    # A draft has no section: `etsy_listing` patches it in once the draft exists.
    wanted = replace(WantedSettings.of(config, profile, defaults), section=None)
    resolved = settings.resolve(wanted, consequence=NO_SHOP_CONSEQUENCE)
    if isinstance(resolved, Blocked):
        return resolved
    partner = resolved.production_partner
    readiness = settings.processing_profile(None)
    prices = [cell.price for cell in listing_cells(workspace, ctx.catalog, listing).cells]
    if not prices:
        return Blocked(f"{NO_SHOP_CONSEQUENCE}: none of its colours and sizes is made.")
    draft = DraftListing(
        title=config.etsy.title,
        description=description,
        price=money(min(prices), workspace.defaults.etsy.currency),
        quantity=shape.quantity,
        taxonomy_id=shape.taxonomy_id,
        who_made=defaults.who_made,
        when_made=defaults.when_made,
        shipping_profile_id=resolved.shipping_profile.shipping_profile_id,
        readiness_state_id=UNSET_PROCESSING_PROFILE if readiness is None else readiness,
        production_partner_id=None if partner is None else partner.production_partner_id,
        return_policy_id=resolved.return_policy.return_policy_id,
        is_supply=defaults.is_supply,
    )
    partner_name = wanted.production_partner if wanted.needs_partner else None
    return EtsyDraftDesired(draft=draft, partner_name=partner_name)


def _copy(workspace: Workspace, config: Listing) -> tuple[str, GarmentShape] | Blocked:
    """The draft's description and its garment's shape, once the listing is one a draft can be
    made of."""
    blocked = check_garment_profile_chosen(config.garment_profile) or check_copy_is_concrete(
        title=config.etsy.title, lead=config.etsy.description.lead
    )
    if blocked is not None:
        return blocked
    profile = workspace.load_garment_profile(config.garment_profile)
    shape = custom_garment_shape(config, profile)
    if isinstance(shape, Blocked):
        return shape
    description = concrete_description(config.etsy, workspace.compose_description)
    if isinstance(description, Blocked):
        return description
    return description, shape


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
