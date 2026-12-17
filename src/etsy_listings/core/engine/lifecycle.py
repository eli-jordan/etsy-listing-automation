"""Listing-level lifecycle: which stages delete, retire and renew walk, whether
the listing has left Etsy ``draft``, and what follows a successful apply."""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import suppress
from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import AnyStage
from etsy_listings.core.engine.stages import pipeline_for
from etsy_listings.core.engine.stages.etsy_draft import EtsyDraftStage
from etsy_listings.core.engine.stages.etsy_media import EtsyMediaStage
from etsy_listings.core.engine.stages.etsy_target import etsy_listing_id
from etsy_listings.core.engine.stages.gates import check_lifecycle_verb, check_listing_yaml_present
from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY, PrintifyProductStage
from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.engine.stages.retract import RetractStage
from etsy_listings.core.engine.status import is_live_etsy_state
from etsy_listings.core.layers.images import LayeredImages
from etsy_listings.core.listing_artifacts import remove_listing
from etsy_listings.core.workspace.listing_documents import (
    Document,
    ListingDocuments,
    ListingMissingError,
)

if TYPE_CHECKING:
    from etsy_listings.core.engine.plan import PlannedRun

UNREADABLE_ETSY = (
    "this listing has an Etsy id but this run cannot read it, so "
    "delete/retire cannot be proven safe.\n"
    "Connect Etsy (`etsy-listings auth`) and re-run."
)


DELETED_ON_ETSY = (
    "This listing was deleted on Etsy.\n"
    "Create it again (the next deploy makes a new draft) or unlink it (it stays here, "
    "undeployed, with its Etsy ids cleared). Nothing happens until you choose."
)
"""A custom listing's plan while the draft its lockfile names is gone from Etsy."""


def kind_switch_refused(deployed: ListingKind, kind: ListingKind) -> str:
    """A stock listing's Etsy listing belongs to its Printify product, and a
    custom one's to no product at all, so neither stage set can take over the
    other's (ADR-0064)."""
    return (
        f"this listing was deployed as a {deployed} listing, so it cannot become a "
        f"{kind} one.\n"
        f"Set kind: {deployed} again, or make a new listing for the {kind} design."
    )


def deployed_kind(lock: Lockfile) -> ListingKind | None:
    """The kind of the stages that last applied, ``None`` before any did."""
    if EtsyDraftStage.name in lock.applied:
        return "custom"
    if PRODUCT_ID_KEY in lock.remote or PrintifyProductStage.name in lock.applied:
        return "stock"
    return None


@dataclass(frozen=True)
class LifecycleWalk:
    """The caller's pipeline, ``RetractStage`` alone, or a ``blocked``
    refusal every stage carries."""

    stages: list[AnyStage]
    published: bool
    blocked: str | None = None
    activatable: bool = False
    """An opt-in publish could activate it: still an Etsy draft or not on
    Etsy yet, with no ``lifecycle`` verb. ``build_plan`` adds the condition
    that no stage is blocked."""


EtsyPublication = Literal["live", "never_live", "unknown", "deleted"]
"""``unknown``: an Etsy id but no client to ask, so delete/retire fails closed.
No id is ``never_live``, including a Printify-only product. ``deleted``: Etsy no longer has
the listing the id names."""


def published_on_etsy(ctx: RunContext, lock: Lockfile) -> EtsyPublication:
    listing_id = etsy_listing_id(lock)
    if listing_id is None:
        return "never_live"
    if ctx.etsy is None:
        return "unknown"
    live = ctx.read_etsy_listing(listing_id)
    if live is None:
        return "deleted"
    if live.state is None or not is_live_etsy_state(live.state):
        return "never_live"
    return "live"


def walk(
    ctx: RunContext,
    listing: str,
    lock: Lockfile,
    stages: Sequence[AnyStage],
) -> LifecycleWalk:
    without_yaml = _without_yaml(ctx, listing, lock, stages)
    if without_yaml is not None:
        return without_yaml

    config = ctx.workspace.load_listing(listing)
    pipeline = pipeline_for(config.kind, stages)
    deployed = deployed_kind(lock)
    if deployed is not None and deployed != config.kind:
        refusal = kind_switch_refused(deployed, config.kind)
        return LifecycleWalk(stages=pipeline, published=False, blocked=refusal)
    publication = published_on_etsy(ctx, lock)
    unprovable = _publication_refused(publication, config.kind, config.lifecycle)
    if unprovable is not None:
        return LifecycleWalk(stages=pipeline, published=False, blocked=unprovable)
    proven = publication == "live"
    verb_block = check_lifecycle_verb(config.lifecycle, published=proven)
    if verb_block is not None:
        return LifecycleWalk(stages=pipeline, published=proven, blocked=verb_block.message)
    if config.lifecycle == "deleted":
        retract = RetractStage(delete_on_etsy=config.kind == "custom")
        return LifecycleWalk(stages=[retract], published=proven)
    problems = LayeredImages(ctx.workspace, listing, config).problems()
    return _deploying(config, pipeline, problems, published=proven)


def _deploying(
    config: Listing, pipeline: list[AnyStage], layer_problems: list[str], *, published: bool
) -> LifecycleWalk:
    """An image that can't be made stops every stage, except while retiring: the listing
    leaves sale with the gallery Etsy already has."""
    if layer_problems and config.lifecycle == "retired":
        gallery = {RenderStage.name, EtsyMediaStage.name}
        pipeline = [stage for stage in pipeline if stage.name not in gallery]
        layer_problems = []
    return LifecycleWalk(
        stages=pipeline,
        published=published,
        blocked=" ".join(layer_problems) or None,
        activatable=not published and config.lifecycle is None,
    )


def _publication_refused(
    publication: EtsyPublication, kind: ListingKind, lifecycle: str | None
) -> str | None:
    if publication == "unknown" and lifecycle in {"deleted", "retired"}:
        return UNREADABLE_ETSY
    if publication == "deleted" and kind == "custom" and lifecycle is None:
        return DELETED_ON_ETSY
    return None


def _without_yaml(
    ctx: RunContext, listing: str, lock: Lockfile, stages: Sequence[AnyStage]
) -> LifecycleWalk | None:
    """yaml gone, lockfile still there: the row appears, Blocked, under the
    stages that deployed it. With neither it is an unknown listing and
    load_listing raises."""
    if ListingDocuments(ctx.workspace).exists(listing):
        return None
    if not ctx.workspace.lock_file(listing).is_file():
        ctx.workspace.load_listing(listing)
    yaml_block = check_listing_yaml_present(present=False)
    if yaml_block is None:
        return None
    pipeline = pipeline_for(deployed_kind(lock) or "stock", stages)
    return LifecycleWalk(stages=pipeline, published=False, blocked=yaml_block.message)


def after_apply(ctx: RunContext, listing: str, planned: PlannedRun) -> None:
    if _retract_succeeded(planned):
        remove_listing(ctx.workspace, listing)
        return
    _omit_consumed_renew(ctx, listing, planned)


def _retract_succeeded(planned: PlannedRun) -> bool:
    return any(
        state.stage.name == "retract" and state.stage_plan.will_run for state in planned.states
    )


def _omit_consumed_renew(ctx: RunContext, listing: str, planned: PlannedRun) -> None:
    etsy_plan = next(
        (sp for sp in planned.plan.stage_plans if sp.stage == "etsy_listing"),
        None,
    )
    if etsy_plan is None or etsy_plan.blocked is not None:
        return
    with suppress(ListingMissingError):
        ListingDocuments(ctx.workspace).edit(listing, _without_renew)


def _without_renew(raw: Document) -> Document | None:
    if raw.get("lifecycle") != "renew":
        return None
    return {key: value for key, value in raw.items() if key != "lifecycle"}
