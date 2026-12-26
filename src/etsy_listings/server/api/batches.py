"""Staging and batch endpoints.

A confirm and an editor's create of the same name wait for each other on the
listing's document lock (``core/workspace/listing_documents.py``).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, Response

from etsy_listings.core.application import batch_review, batch_staging, batch_workflow
from etsy_listings.core.application.ai.batch_queue import BatchQueue
from etsy_listings.core.application.batch_review_edits import ReviewedRow, Words
from etsy_listings.core.application.batch_workflow import RecentBatch
from etsy_listings.core.application.dependencies import EtsyStates
from etsy_listings.core.application.design_backdrops import Backdrop, design_backdrop
from etsy_listings.core.application.listing_reads import design_file_version, listing_lead_picture
from etsy_listings.core.application.refusals import InvalidDocumentEditError
from etsy_listings.core.batches import (
    Batch,
    BatchRecords,
    BatchRow,
    BatchStore,
    StagingSession,
    Upload,
    has_listing,
    review,
    reviewable,
    standing,
)
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.etsystate import CachedStates, remembered_states
from etsy_listings.server.api.refusal_status import (
    SaveRefusal,
    StagingRefusal,
    refusals,
    save_refused,
)
from etsy_listings.server.api.schemas import (
    BatchDetail,
    BatchIndexEntry,
    BatchPatch,
    BatchReview,
    BatchRowDetail,
    BatchSectionRequest,
    FlagRequest,
    LeadPicture,
    ListingBatch,
    PictureVersions,
    ReviewedRequest,
    ReviewListing,
    SetupRequest,
    StagingDetail,
    StagingPatch,
    WordsRequest,
    WorkflowStep,
    from_object,
)

router = APIRouter(tags=["batches"])


def _queue(request: Request) -> BatchQueue:
    return app_state.services(request).ai.queue


def _staging_detail(request: Request, session: StagingSession) -> StagingDetail:
    workspace = app_state.workspace(request)
    reviewed = review(workspace, session)
    batch = (
        app_state.services(request).batch_store.load(session.batch)
        if session.batch is not None
        else None
    )
    return from_object(
        StagingDetail,
        session,
        batch_label=batch.label if batch is not None else None,
        ai_blocked=_queue(request).blocked(),
        rows=reviewed.rows,
    )


def _steps(request: Request, row: BatchRow) -> list[WorkflowStep]:
    if row.ai == "running":
        registry = app_state.services(request).ai.registry
        run = registry.latest(row.name)
        if run is not None and run.origin == "batch" and not run.finished:
            return run.steps
    return [WorkflowStep.model_validate(step.model_dump()) for step in row.ai_steps]


def _lead_picture(workspace: Workspace, facts: WorkspaceFacts, row: BatchRow) -> LeadPicture | None:
    if row.creation != "created" or row.deleted:
        return None
    lead = listing_lead_picture(workspace, facts, row.name)
    if lead is None:
        return None
    versions = (
        PictureVersions(scene=lead.versions.scene, layered=lead.versions.layered)
        if lead.versions is not None
        else None
    )
    return LeadPicture(entry=lead.entry, versions=versions)


def _row_design_meta(workspace: Workspace, row: BatchRow) -> tuple[Backdrop | None, str | None]:
    if row.creation != "created" or row.deleted:
        return None, None
    path = workspace.design_file(row.design)
    if not path.is_file():
        return None, None
    return design_backdrop(workspace, path), design_file_version(path)


def _batch_detail(request: Request, batch: Batch) -> BatchDetail:
    queue = _queue(request)
    concurrency = queue.concurrency()
    positions = {slot: place for place, slot in enumerate(queue.order(), start=1)}
    workspace = app_state.workspace(request)
    facts = WorkspaceFacts.gather(workspace)
    proposals = app_state.services(request).proposal_store
    rows = []
    for row in batch.rows:
        proposal, stale = batch_workflow.row_proposal(workspace, proposals, row, facts=facts)
        backdrop, design_version = _row_design_meta(workspace, row)
        rows.append(
            BatchRowDetail.model_validate(
                {
                    **row.model_dump(),
                    "ai_steps": _steps(request, row),
                    "queue_position": positions.get((batch.id, row.id)),
                    "waiting_for_backup": queue.waiting_for_backup(row),
                    "proposal": proposal,
                    "stale_reasons": stale,
                    "reviewable": reviewable(row),
                    "deployable": batch_workflow.deployable(workspace, row),
                    "flagged": batch_review.is_flagged(workspace, facts, row),
                    "lead_picture": _lead_picture(workspace, facts, row),
                    "design_backdrop": backdrop,
                    "design_version": design_version,
                }
            )
        )
    return from_object(
        BatchDetail,
        batch,
        rows=rows,
        concurrency=concurrency,
        status=standing(batch.rows).status,
        pending_add=_pending_add(request, batch.id),
    )


def _pending_add(request: Request, batch_id: str) -> str | None:
    pending = app_state.services(request).staging_store.adding_to(batch_id)
    return pending.id if pending is not None else None


@router.post(
    "/api/staging",
    response_model=StagingDetail,
    responses={422: {"model": StagingRefusal}},
)
def create_staging(
    request: Request,
    listing_template: Annotated[str, Form()],
    files: list[UploadFile] | None = None,
) -> StagingDetail:
    """Stage one ZIP or loose PNGs (spec, *Accepted input*)."""
    with _refusals():
        session = batch_staging.stage_upload(
            app_state.services(request).staging_store, listing_template, _uploads(files)
        )
    return _staging_detail(request, session)


@router.post(
    "/api/batches/{batch_id}/staging",
    response_model=StagingDetail,
    responses={
        409: {"description": "The batch already has an unfinished add"},
        422: {"model": StagingRefusal},
    },
)
def add_to_batch(
    request: Request, batch_id: str, files: list[UploadFile] | None = None
) -> StagingDetail:
    """Stage designs to add to the batch, against its frozen template. Refused
    while the batch has an unfinished add, which ``pending_add`` names."""
    with _refusals():
        session = batch_staging.stage_batch_upload(
            BatchRecords(
                app_state.services(request).staging_store, app_state.services(request).batch_store
            ),
            batch_id,
            _uploads(files),
        )
    return _staging_detail(request, session)


def _uploads(files: list[UploadFile] | None) -> list[Upload]:
    return [Upload(filename=f.filename or "unnamed.png", stream=f.file) for f in files or []]


@contextmanager
def _refusals() -> Iterator[None]:
    try:
        yield
    except ConfigLoadError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/api/staging/{session_id}", response_model=StagingDetail)
def get_staging(request: Request, session_id: str) -> StagingDetail:
    """A reload reattaches here (spec, *Frozen staging*)."""
    session = batch_staging.read_staging(
        app_state.workspace(request), app_state.services(request).staging_store, session_id
    )
    return _staging_detail(request, session)


@router.patch("/api/staging/{session_id}", response_model=StagingDetail)
def patch_staging(request: Request, session_id: str, body: StagingPatch) -> StagingDetail:
    """Edit the label, type names, remove rows. Every edit moves the
    session's expiry to seven days from now. An add's label is refused."""
    session = batch_staging.edit_staging(
        app_state.workspace(request),
        app_state.services(request).staging_store,
        session_id,
        batch_staging.StagingEdit(label=body.label, names=body.names, remove=body.remove),
    )
    return _staging_detail(request, session)


@router.delete("/api/staging/{session_id}", status_code=204)
def cancel_staging(request: Request, session_id: str) -> Response:
    """Cancel staging: the uploads go at once. The seller's own files
    were never touched."""
    batch_staging.cancel_staging(
        app_state.workspace(request), app_state.services(request).staging_store, session_id
    )
    return Response(status_code=204)


@router.post(
    "/api/staging/{session_id}/confirm",
    response_model=BatchDetail,
    responses={409: {"description": "The session cannot be confirmed yet"}},
)
def confirm_staging(request: Request, session_id: str) -> BatchDetail:
    """Create N listings (UI doc §6). Repeating it -- a double click, a retry
    after a dropped response -- finishes the same batch rather than making a
    second one."""
    batch = batch_workflow.confirm_batch(
        app_state.workspace(request),
        BatchRecords(
            app_state.services(request).staging_store, app_state.services(request).batch_store
        ),
        session_id,
        queue=_queue(request),
    )
    _warm_scenes(request, batch.rows)
    return _batch_detail(request, batch)


def _warm_scenes(request: Request, rows: Iterable[BatchRow]) -> None:
    warmer = app_state.services(request).scene_warmer
    for row in filter(has_listing, rows):
        warmer.request(row.name)


@router.get("/api/batches/{batch_id}", response_model=BatchDetail)
def get_batch(request: Request, batch_id: str) -> BatchDetail:
    batch = batch_workflow.read_batch(
        app_state.workspace(request), app_state.services(request).batch_store, batch_id
    )
    return _batch_detail(request, batch)


@router.get("/api/batches/{batch_id}/review", response_model=BatchReview)
def review_batch(request: Request, batch_id: str) -> BatchReview:
    """The whole batch, for going from listing to listing without another read. Etsy is never
    asked: a state nobody has read yet counts as not published."""
    review = batch_review.review_batch(
        app_state.workspace(request),
        _batch_store(request),
        batch_id,
        etsy_states=_known_states(request),
    )
    # sorted() keeps the batch's order: the listings still waiting, then the approved ones.
    shown = sorted(review.listings, key=lambda listing: listing.reviewed)
    warmer = app_state.services(request).scene_warmer
    warmer.request_ahead({listing.name: listing.scenes_state() for listing in shown})
    return from_object(BatchReview, review)


@router.post(
    "/api/batches/{batch_id}/rows/{row}/retry",
    response_model=BatchDetail,
    responses={409: {"description": "The row has nothing to retry"}},
)
def retry_batch_row(request: Request, batch_id: str, row: str) -> BatchDetail:
    """Retry one row (UI doc §7): its creation, if that failed -- which
    queues it once it exists -- else its AI, keeping the saved brief."""
    batch = batch_workflow.retry_batch_row(
        app_state.workspace(request),
        _records(request),
        batch_id,
        row,
        queue=_queue(request),
    )
    _warm_scenes(request, (made for made in batch.rows if made.id == row))
    return _batch_detail(request, batch)


def _records(request: Request) -> BatchRecords:
    services = app_state.services(request)
    return BatchRecords(services.staging_store, services.batch_store)


def _batch_store(request: Request) -> BatchStore:
    return app_state.services(request).batch_store


def _known_states(request: Request) -> EtsyStates:
    """Without asking Etsy."""
    workspace = app_state.workspace(request)
    states = CachedStates(workspace.cache_db_file())
    return lambda ids: remembered_states(workspace.root, ids, states)


_BATCH_ACTIONS: dict[str, tuple[Callable[..., Batch], Callable[[Request], object], str]] = {
    "retry": (
        batch_workflow.retry_batch,
        _records,
        "**Retry N failed**: every row whose creation or AI failed.",
    ),
    "cancel": (
        batch_workflow.cancel_batch,
        _batch_store,
        "**Cancel batch** (spec, *Cancellation and deletion*): queued rows are stopped and "
        "running ones asked to stop. Everything written stays.",
    ),
    "resume": (
        batch_workflow.resume_batch,
        _batch_store,
        "**Resume**: stopped and cancelled rows join the queue again.",
    ),
}


def _batch_action(
    act: Callable[..., Batch], store: Callable[[Request], object]
) -> Callable[[Request, str], BatchDetail]:
    def run(request: Request, batch_id: str) -> BatchDetail:
        batch = act(app_state.workspace(request), store(request), batch_id, queue=_queue(request))
        return _batch_detail(request, batch)

    return run


for _action, (_act, _store, _summary) in _BATCH_ACTIONS.items():
    router.post(
        f"/api/batches/{{batch_id}}/{_action}",
        response_model=BatchDetail,
        name=f"{_action}_batch",
        description=_summary,
    )(_batch_action(_act, _store))


@router.get("/api/batches", response_model=list[BatchIndexEntry])
def list_batches(request: Request) -> list[BatchIndexEntry]:
    """The Batches page: every batch, and every staging session not confirmed
    yet except an add, newest first, each with its derived status."""
    return [
        _index_entry(entry)
        for entry in batch_workflow.recent_batches(
            app_state.workspace(request),
            app_state.services(request).staging_store,
            app_state.services(request).batch_store,
            now=datetime.now(UTC),
        )
    ]


def _index_entry(entry: RecentBatch) -> BatchIndexEntry:
    fields = asdict(entry)
    fields.update(fields.pop("standing") or {"status": "staging"})
    return BatchIndexEntry(**fields)


@router.patch("/api/batches/{batch_id}", response_model=BatchDetail)
def rename_batch(request: Request, batch_id: str, body: BatchPatch) -> BatchDetail:
    """Rename the batch (UI doc §7): the label only, so its id -- and every
    link to it -- stays. A blank label keeps the one it had, as staging's
    does."""
    batch = batch_workflow.rename_batch(
        app_state.workspace(request), app_state.services(request).batch_store, batch_id, body.label
    )
    return _batch_detail(request, batch)


@router.delete("/api/batches/{batch_id}", status_code=204)
def delete_batch(request: Request, batch_id: str) -> Response:
    """Delete batch record (spec, *Cancellation and deletion*): its queued
    and running work is cancelled first, then only the record goes."""
    batch_workflow.delete_batch(
        app_state.workspace(request),
        BatchRecords(
            app_state.services(request).staging_store, app_state.services(request).batch_store
        ),
        batch_id,
        queue=_queue(request),
    )
    return Response(status_code=204)


@router.put(
    "/api/batches/{batch_id}/section",
    response_model=BatchDetail,
    responses={409: {"description": "A listing refused the section; the others moved"}},
)
def set_batch_section(request: Request, batch_id: str, body: BatchSectionRequest) -> BatchDetail:
    """Move every listing the batch made into one shop section, in their ``listing.yaml``
    only: Etsy hears of it on the next deploy."""
    batch = batch_workflow.set_batch_section(
        app_state.workspace(request), _batch_store(request), batch_id, body.section
    )
    return _batch_detail(request, batch)


@router.put(
    "/api/batches/{batch_id}/rows/{row}/reviewed",
    response_model=BatchDetail,
    responses={
        409: {"description": "The row is still queued or drafting, deleted, or never created"}
    },
)
def set_reviewed(request: Request, batch_id: str, row: str, body: ReviewedRequest) -> BatchDetail:
    """Approve, or take the approval back."""
    batch = batch_workflow.mark_reviewed(
        app_state.workspace(request),
        app_state.services(request).batch_store,
        batch_id,
        row,
        reviewed=body.reviewed,
    )
    return _batch_detail(request, batch)


_REVIEW_WRITE: dict[int | str, dict[str, Any]] = {
    **refusals(
        {
            404: "No such batch, row or image",
            409: "The row has no listing to review, or this can't be done to it",
        }
    ),
    422: {"model": SaveRefusal, "description": "The listing can't be read, or not be so written"},
}


def _review_write(
    request: Request, batch_id: str, row: str, write: Callable[[ReviewedRow], None]
) -> ReviewListing | JSONResponse:
    workspace, batches = app_state.workspace(request), _batch_store(request)
    try:
        write(ReviewedRow(workspace, batches, batch_id, row))
    except InvalidDocumentEditError as exc:
        return save_refused(exc, {})
    listing = batch_review.review_row(
        workspace, batches, batch_id, row, etsy_states=_known_states(request)
    )
    return from_object(ReviewListing, listing)


@router.put(
    "/api/batches/{batch_id}/rows/{row}/flags",
    response_model=ReviewListing,
    responses=_REVIEW_WRITE,
)
def flag_image(
    request: Request, batch_id: str, row: str, body: FlagRequest
) -> ReviewListing | JSONResponse:
    """Mark an image as wrong, or take the mark off. A flag takes the listing's approval away, and
    approving it takes its flags off."""

    def write(reviewed: ReviewedRow) -> None:
        change = reviewed.flag if body.flagged else reviewed.unflag
        change(body.image)

    return _review_write(request, batch_id, row, write)


@router.put(
    "/api/batches/{batch_id}/rows/{row}/setup",
    response_model=ReviewListing,
    responses=_REVIEW_WRITE,
)
def answer_setup(
    request: Request, batch_id: str, row: str, body: SetupRequest
) -> ReviewListing | JSONResponse:
    """Settle a part of the setup that isn't the batch's. ``batch`` is refused for a garment, and
    for prices while the garment is another."""
    return _review_write(
        request, batch_id, row, lambda reviewed: reviewed.answer_setup(body.part, body.choice)
    )


@router.put(
    "/api/batches/{batch_id}/rows/{row}/words",
    response_model=ReviewListing,
    responses=_REVIEW_WRITE,
)
def write_words(
    request: Request, batch_id: str, row: str, body: WordsRequest
) -> ReviewListing | JSONResponse:
    """The title, the description's lead and the tags. The rest of the description stays, and so
    does an approval. Words Etsy wouldn't take are a 422 with the editor's ``field_errors``."""
    words = Words(**body.model_dump())
    return _review_write(request, batch_id, row, lambda reviewed: reviewed.write_words(words))


@router.get("/api/listings/{name}/batch", response_model=ListingBatch | None)
def listing_batch(request: Request, name: str) -> ListingBatch | None:
    """The batch that made ``name``, for the editor's row above the head
    (UI doc §8), or ``null``."""
    found = batch_workflow.listing_batch(
        app_state.workspace(request), app_state.services(request).batch_store, name
    )
    if found is None:
        return None
    return ListingBatch(
        batch_id=found.batch.id,
        label=found.batch.label,
        row_id=found.row.id,
        reviewed=found.row.reviewed,
        reviewable=reviewable(found.row),
    )
