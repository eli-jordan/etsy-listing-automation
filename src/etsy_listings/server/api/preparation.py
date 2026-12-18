import time
from collections.abc import AsyncIterator, Sequence
from dataclasses import asdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from starlette.responses import StreamingResponse

from etsy_listings.core.application.position_coverage import (
    cover_prepared_templates,
    cover_template,
    position_readiness,
)
from etsy_listings.core.application.preparation.coordinator import (
    PreparationRequest,
    Preparations,
)
from etsy_listings.core.application.preparation.models import TERMINAL, Event, Job
from etsy_listings.core.application.preparation_views import (
    map_readiness,
    preparation_view,
    read_mask,
)
from etsy_listings.core.preparation.artifacts import ArtifactError
from etsy_listings.core.preparation.readiness import Readiness
from etsy_listings.core.workspace.calibration import CalibrationStore, SavedMask
from etsy_listings.core.workspace.template_state import (
    TemplateConfigMissingError,
    TemplateConfigUnreadableError,
)
from etsy_listings.server.api import app_state
from etsy_listings.server.api.schemas import (
    CreatePreparationRequest,
    MapReadinessResponse,
    MarigoldRuntimeResponse,
    MaskHistoryResponse,
    MaskHistoryStroke,
    PositionReadinessResponse,
    PreparationJobResponse,
    PreparationResponse,
    PreparationResyncResponse,
    from_object,
)

router = APIRouter(prefix="/api", tags=["preparation"])


def coordinator(request: Request) -> Preparations:
    return app_state.services(request).preparations


def queue_position(
    preparations: Preparations, job: Job, queued: Sequence[str] | None
) -> int | None:
    if job.phase != "queued":
        return None
    if queued is None:
        queued = preparations.queued_job_ids()
    return queued.index(job.id) + 1 if job.id in queued else None


def job_response(
    preparations: Preparations, job: Job, *, queued_ids: Sequence[str] | None = None
) -> PreparationJobResponse:
    return from_object(
        PreparationJobResponse,
        job,
        elapsed=max(0, (job.updated if job.phase in TERMINAL else time.time()) - job.created),
        placements_total=len(job.snapshot.placements),
        queue_position=queue_position(preparations, job, queued_ids),
        waiting_for_backup=preparations.waiting_for_backup(job),
    )


def map_response(readiness: Readiness) -> MapReadinessResponse:
    return MapReadinessResponse(**asdict(readiness), can_render=readiness.can_render)


@router.get("/templates/{name}/preparation")
def status(request: Request, name: str, response: Response) -> PreparationResponse:
    response.headers["Cache-Control"] = "no-store"
    preparations = coordinator(request)
    try:
        view = preparation_view(preparations, name)
    except (TemplateConfigMissingError, TemplateConfigUnreadableError) as exc:
        # A template.yaml that does not load has no preparation to describe.
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return from_object(
        PreparationResponse,
        view,
        maps=map_response(view.maps),
        active_job=_job_or_none(preparations, view.active_job, view.queued_ids),
        latest_job=_job_or_none(preparations, view.latest_job, view.queued_ids),
    )


def _job_or_none(
    preparations: Preparations, job: Job | None, queued_ids: Sequence[str]
) -> PreparationJobResponse | None:
    return job_response(preparations, job, queued_ids=queued_ids) if job else None


@router.get("/preparation/readiness")
def readiness(request: Request, response: Response) -> dict[str, MapReadinessResponse]:
    """Every Marigold template's map readiness, keyed by template name."""
    response.headers["Cache-Control"] = "no-store"
    workspace = coordinator(request).workspace
    return {name: map_response(maps) for name, maps in map_readiness(workspace).items()}


@router.get("/preparation/jobs")
def jobs(
    request: Request,
    *,
    template: str | None = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    active_only: bool = False,
) -> list[PreparationJobResponse]:
    preparations = coordinator(request)
    if template is not None:
        preparations.workspace.template_dir(template)
    page, queued = preparations.job_page(
        template=template, offset=offset, limit=limit, active_only=active_only
    )
    return [job_response(preparations, job, queued_ids=queued) for job in page]


def _read_mask(request: Request, name: str, placement_id: str | None) -> SavedMask:
    try:
        return read_mask(coordinator(request).workspace, name, placement_id)
    except (TemplateConfigMissingError, TemplateConfigUnreadableError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def mask_response(
    request: Request, name: str, placement_id: str | None, source: Literal["edited", "automatic"]
) -> Response:
    mask = _read_mask(request, name, placement_id)
    return Response(
        mask.edited if source == "edited" else mask.automatic,
        media_type="image/png",
        headers={"Cache-Control": "no-cache", "ETag": mask.checksum},
    )


@router.get("/templates/{name}/mask")
def mask(
    request: Request, name: str, source: Literal["edited", "automatic"] = "edited"
) -> Response:
    return mask_response(request, name, None, source)


@router.get("/templates/{name}/placements/{placement_id}/mask")
def placement_mask(
    request: Request,
    name: str,
    placement_id: str,
    source: Literal["edited", "automatic"] = "edited",
) -> Response:
    return mask_response(request, name, placement_id, source)


def history_response(request: Request, name: str, placement_id: str | None) -> MaskHistoryResponse:
    mask = _read_mask(request, name, placement_id)
    store = CalibrationStore(coordinator(request).workspace)
    strokes = store.history(name, placement_id, mask.checksum)
    return MaskHistoryResponse(
        checksum=mask.checksum,
        undo_count=mask.undo_count,
        strokes=[
            MaskHistoryStroke(before=stroke.before, operation=stroke.operation)
            for stroke in strokes
        ],
    )


@router.get("/templates/{name}/mask-history")
def mask_history(request: Request, name: str, response: Response) -> MaskHistoryResponse:
    response.headers["Cache-Control"] = "no-store"
    return history_response(request, name, None)


@router.get("/templates/{name}/placements/{placement_id}/mask-history")
def placement_history(
    request: Request, name: str, placement_id: str, response: Response
) -> MaskHistoryResponse:
    response.headers["Cache-Control"] = "no-store"
    return history_response(request, name, placement_id)


@router.get("/marigold/runtime")
def runtime_status(request: Request) -> MarigoldRuntimeResponse:
    capability = coordinator(request).runtime.inspect()
    return from_object(MarigoldRuntimeResponse, capability)


@router.post("/preparation/jobs", status_code=202)
def submit(request: Request, body: CreatePreparationRequest) -> PreparationJobResponse:
    preparations = coordinator(request)
    try:
        job = preparations.submit(
            body.template,
            PreparationRequest(
                config_revision=body.config_revision,
                request_id=body.request_id,
                action=body.action,
                previous_job=body.previous_job,
                reset_masks_for_photo=body.reset_masks_for_photo,
            ),
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (ArtifactError, TemplateConfigMissingError, TemplateConfigUnreadableError) as exc:
        # The saved inputs cannot be read as preparation inputs.
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return job_response(preparations, job)


@router.post("/preparation/coverage", status_code=202)
def cover_prepared(request: Request) -> list[PreparationJobResponse]:
    """Queue coverage for every prepared Marigold template that falls short:
    the catch-up for templates prepared before preparation covered them
    (ADR-0058, amendment *coverage belongs to preparation*)."""
    preparations = coordinator(request)
    covered = cover_prepared_templates(preparations)
    queued = preparations.queued_job_ids() if any(job.phase == "queued" for job in covered) else []
    return [job_response(preparations, job, queued_ids=queued) for job in covered]


@router.get("/templates/{name}/coverage")
def coverage(request: Request, name: str, response: Response) -> PositionReadinessResponse:
    """Whether the editor may adjust this template yet. Separate from the
    preparation status, which the catalog reads for every template."""
    response.headers["Cache-Control"] = "no-store"
    preparations = coordinator(request)
    preparations.workspace.template_dir(name)
    readiness = position_readiness(preparations, name)
    return PositionReadinessResponse(ready=readiness.ready, preparing=readiness.preparing)


@router.post("/templates/{name}/coverage", status_code=202)
def cover_one(request: Request, name: str) -> PreparationJobResponse | None:
    """Queue this template's coverage, because a seller asked to adjust it
    and it falls short; null when it needs none or no worker is installed."""
    preparations = coordinator(request)
    preparations.workspace.template_dir(name)
    job = cover_template(preparations, name)
    return job_response(preparations, job) if job is not None else None


def existing_job(preparations: Preparations, identity: str) -> Job:
    try:
        return preparations.status(identity)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Preparation job not found") from exc


@router.get("/preparation/jobs/{identity}")
def job_status(request: Request, identity: str) -> PreparationJobResponse:
    preparations = coordinator(request)
    return job_response(preparations, existing_job(preparations, identity))


@router.delete("/preparation/jobs/{identity}")
def cancel(request: Request, identity: str) -> PreparationJobResponse:
    preparations = coordinator(request)
    existing_job(preparations, identity)
    return job_response(preparations, preparations.cancel(identity))


async def _caught_up(preparations: Preparations, identity: str, after: int) -> bool:
    job = await run_in_threadpool(preparations.status, identity)
    return job.phase in TERMINAL and after >= job.last_event_sequence


async def event_stream(
    request: Request, preparations: Preparations, identity: str, after: int, initial: Job | None
) -> AsyncIterator[bytes]:
    if initial is not None:
        after = initial.last_event_sequence
        snapshot = await run_in_threadpool(job_response, preparations, initial)
        yield f"id: {after}\nevent: snapshot\ndata: {snapshot.model_dump_json()}\n\n".encode()
    while not await request.is_disconnected():
        try:
            pending = await run_in_threadpool(preparations.events, identity, after=after, wait=1)
        except ValueError:
            yield b'event: resync\ndata: {"resync":true}\n\n'
            return
        for event in pending:
            after = event.sequence
            yield f"id: {after}\nevent: progress\ndata: {event.model_dump_json()}\n\n".encode()
        if await _caught_up(preparations, identity, after):
            return
        if not pending:
            yield b": keepalive\n\n"


@router.get(
    "/preparation/jobs/{identity}/events",
    responses={
        200: {
            "model": Event | PreparationJobResponse | PreparationResyncResponse,
            "content": {"text/event-stream": {}},
        }
    },
)
def events(request: Request, identity: str) -> StreamingResponse:
    preparations = coordinator(request)
    job = existing_job(preparations, identity)
    cursor = request.headers.get("Last-Event-ID")
    try:
        after = int(cursor) if cursor is not None else 0
        preparations.events(identity, after=after)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return StreamingResponse(
        event_stream(request, preparations, identity, after, job if cursor is None else None),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
