from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse

from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.ai.registry import AiRun, AiRunRegistry, Conflict
from etsy_listings.server.api.refusal_status import Refusal, RunConflict, refusals, run_conflict
from etsy_listings.server.api.schemas import AiRunDetail, AiRunSummary, CreateAiRunRequest
from etsy_listings.server.api.sse import event_stream

router = APIRouter(prefix="/api/ai/runs", tags=["ai-runs"])

"""One SSE poll's longest block, as in ``server/api/runs.py``."""


def _ai(request: Request) -> AiCoordinator:
    ai: AiCoordinator = request.app.state.ai
    return ai


def _registry(request: Request) -> AiRunRegistry:
    return _ai(request).registry


def _run(request: Request, run_id: str) -> AiRun:
    run = _registry(request).get(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"no AI run {run_id!r}")
    return run


def _summary(request: Request, run: AiRun) -> AiRunSummary:
    return AiRunSummary(
        id=run.id,
        listing=run.listing,
        draft_brief=run.draft_brief,
        origin=run.origin,
        phase=run.phase,
        steps=run.steps,
        created_at=run.created_at,
        started_at=run.started_at,
        finished_at=run.finished_at,
        waiting_for_backup=_ai(request).waiting_for_backup(run),
    )


@router.post(
    "",
    status_code=202,
    response_model=AiRunSummary,
    responses={
        **refusals({404: "No such listing"}),
        409: {
            "model": RunConflict | Refusal,
            "description": "The active run to reattach to, or the readiness rule that failed",
        },
    },
)
def create_ai_run(request: Request, body: CreateAiRunRequest) -> AiRunSummary | JSONResponse:
    """Start a run for a saved listing."""
    # A readiness refusal (deploying, drafting in a batch, not ready) is a 409 with its message.
    run = _ai(request).start_run(body.listing, draft_brief=body.draft_brief)
    if isinstance(run, Conflict):
        return run_conflict(run.active_run, "An AI run is already running for this listing.")
    return _summary(request, run)


@router.get("", response_model=AiRunSummary, responses=refusals({404: "No run for this listing"}))
def find_ai_run(request: Request, listing: str) -> AiRunSummary:
    """The listing's running or most recent run -- what the editor
    reattaches to after a reload."""
    run = _registry(request).latest(listing)
    if run is None:
        raise HTTPException(status_code=404, detail=f"no AI run for {listing!r}")
    return _summary(request, run)


@router.get("/{run_id}", response_model=AiRunDetail, responses=refusals({404: "No such run"}))
def get_ai_run(request: Request, run: Annotated[AiRun, Depends(_run)]) -> AiRunDetail:
    with run.condition:
        return AiRunDetail(**_summary(request, run).model_dump(), events=list(run.events))


@router.delete(
    "/{run_id}",
    response_model=AiRunSummary,
    responses=refusals({404: "No such run", 409: "The run has already finished"}),
)
def cancel_ai_run(request: Request, run: Annotated[AiRun, Depends(_run)]) -> AiRunSummary:
    """Cancel: the run's provider subprocess tree is killed and research
    starts no new call. The run ends ``cancelled`` on its own thread
    shortly after; a brief or snapshot already written stays."""
    if not run.request_stop("cancelled"):
        raise HTTPException(status_code=409, detail="this AI run has already finished")
    return _summary(request, run)


@router.get("/{run_id}/events", responses=refusals({404: "No such run"}))
def stream_ai_run_events(
    run: Annotated[AiRun, Depends(_run)], request: Request
) -> StreamingResponse:
    return event_stream(request, run, lambda event: event.seq)
