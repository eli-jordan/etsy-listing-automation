from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.ai.listing_proposals import (
    ProposalResolution,
    read_proposal,
    resolve_proposal,
)
from etsy_listings.core.application.refusals import (
    ListingDeployingError,
    ListingDraftingInBatchError,
)
from etsy_listings.core.market import snapshot as market_snapshot
from etsy_listings.core.market.snapshot import MarketSnapshot
from etsy_listings.server.api.listings import Target
from etsy_listings.server.api.listings import target as listing_target
from etsy_listings.server.api.schemas import (
    ListingProposal,
    ProposalResolutionPatch,
    SeoReadinessResponse,
)

router = APIRouter(prefix="/api/listings", tags=["ai-seo"])


def _proposals(request: Request) -> ProposalStore:
    store: ProposalStore = request.app.state.proposal_store
    return store


@router.get("/{name}/ai-seo/readiness", response_model=SeoReadinessResponse)
def get_seo_readiness(
    target: Annotated[Target, Depends(listing_target)], request: Request
) -> SeoReadinessResponse:
    """Whether the **AI Mode** button may start a run for this saved listing
    right now -- the call the frontend makes to decide whether to enable the
    always visible control. The button drafts a brief when the saved one is
    empty, so this is ``POST /api/ai/runs`` with ``draft_brief=true``. A lit
    button is one the server will not refuse. Read-only.
    """
    ai: AiCoordinator = request.app.state.ai
    refused = ai.blocked(target.name)
    has_design = ai.design_ready(target.name)
    if refused is None:
        return SeoReadinessResponse(ready=True, has_design=has_design)
    return SeoReadinessResponse(
        ready=False,
        reason=str(refused),
        has_design=has_design,
        deploying=isinstance(refused, ListingDeployingError),
        batch_pending=isinstance(refused, ListingDraftingInBatchError),
    )


@router.get(
    "/{name}/market",
    response_model=MarketSnapshot,
    responses={
        404: {
            "description": "No such listing, no market search for it yet, or a snapshot that "
            "no longer reads, which the next run replaces"
        }
    },
)
def get_market_snapshot(target: Annotated[Target, Depends(listing_target)]) -> MarketSnapshot:
    """The listing's latest market research, as the top listings panel shows
    it after a reload. Written only by an AI run whose search succeeded, so a
    failed run leaves the previous one here."""
    snapshot = market_snapshot.load(target.workspace, target.name)
    if snapshot is None:
        raise HTTPException(status_code=404, detail=f"no market snapshot for {target.name!r}")
    return snapshot


@router.get(
    "/{name}/proposal",
    response_model=ListingProposal,
    responses={404: {"description": "No such listing, or no proposal cached for it"}},
)
def get_listing_proposal(
    target: Annotated[Target, Depends(listing_target)], request: Request
) -> ListingProposal:
    """The listing's latest AI SEO proposal (ADR-0049; spec, *Durable AI
    proposals*), with which sections were resolved and whether it has gone
    stale. Written by every AI run before it announces the proposal, so a
    reload, a server restart or a batch run all find it here."""
    return read_proposal(target.workspace, _proposals(request), target.name)


@router.patch(
    "/{name}/proposal/resolution",
    response_model=ListingProposal,
    responses={
        404: {"description": "No such listing, or no proposal cached for it"},
        412: {"description": "The proposal was regenerated since the page read it"},
    },
)
def resolve_listing_proposal(
    target: Annotated[Target, Depends(listing_target)],
    body: ProposalResolutionPatch,
    request: Request,
) -> ListingProposal:
    """Record accepted or dismissed sections (spec, *Durable AI proposals*),
    so a resolved drawer does not reopen as new after a reload. The chosen
    value itself reaches ``listing.yaml`` through ordinary autosave; this
    records only that the section was dealt with. Under the listing's write
    lock, so a delete or rename cannot land between the read and the write
    and leave a record behind for a listing that is gone."""
    return resolve_proposal(
        target.workspace,
        _proposals(request),
        target.name,
        ProposalResolution(
            generated_at=body.generated_at, title=body.title, tags=body.tags, lead=body.lead
        ),
    )
