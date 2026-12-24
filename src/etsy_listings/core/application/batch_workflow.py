from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import ValidationError

from etsy_listings.core.ai.listing_inputs import ListingAiInputs
from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.batch_queue import BatchQueue
from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.application.refusals import (
    AiDraftingBlockedError,
    BatchRowNotReviewableError,
    BatchSectionRefusedError,
    NothingToDeployError,
    NothingToRetryError,
)
from etsy_listings.core.batches import (
    RETRYABLE,
    Batch,
    BatchRecords,
    BatchRow,
    BatchStore,
    NotReviewableError,
    StagingStore,
    Standing,
    confirm,
    has_listing,
    retry_row,
    reviewable,
    row_upload,
    standing,
)
from etsy_listings.core.engine.status import has_undeployed_changes
from etsy_listings.core.errors import MissingError, UserFacingError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace

ProposalState = Literal["ready", "stale", "resolved"]


def confirm_batch(
    workspace: Workspace,
    records: BatchRecords,
    session_id: str,
    *,
    queue: BatchQueue,
) -> Batch:
    workspace.staging_dir(session_id)  # refuses an id that is not a path segment
    if records.batches.load(session_id) is None:
        blocked = queue.blocked()
        if blocked is not None:
            raise AiDraftingBlockedError(blocked.message)
    try:
        batch = confirm(workspace, records.staging, records.batches, session_id)
    except KeyError as exc:
        raise MissingError(f"no staging session {session_id!r}") from exc
    queue.wake()
    return batch


def retry_batch_row(
    workspace: Workspace,
    records: BatchRecords,
    batch_id: str,
    row_id: str,
    *,
    queue: BatchQueue,
) -> Batch:
    batch = read_batch(workspace, records.batches, batch_id)
    target = _row(batch, row_id)
    if target.creation == "failed":
        _recreate(workspace, records, batch_id, {row_id}, queue=queue)
    elif target.ai in RETRYABLE and not target.deleted:
        queue.retry(batch_id, row_id)
    else:
        raise NothingToRetryError(target.name)
    return read_batch(workspace, records.batches, batch_id)


def retry_batch(
    workspace: Workspace,
    records: BatchRecords,
    batch_id: str,
    *,
    queue: BatchQueue,
) -> Batch:
    batch = read_batch(workspace, records.batches, batch_id)
    failed = {row.id for row in batch.rows if row.creation == "failed"}
    _recreate(workspace, records, batch_id, failed, queue=queue)
    queue.retry(batch_id)
    return read_batch(workspace, records.batches, batch_id)


def _recreate(
    workspace: Workspace,
    records: BatchRecords,
    batch_id: str,
    rows: Iterable[str],
    *,
    queue: BatchQueue,
) -> None:
    for row in rows:
        retry_row(workspace, records.staging, records.batches, batch_id, row)
    queue.wake()


def cancel_batch(
    workspace: Workspace, batches: BatchStore, batch_id: str, *, queue: BatchQueue
) -> Batch:
    read_batch(workspace, batches, batch_id)
    queue.cancel(batch_id)
    return read_batch(workspace, batches, batch_id)


def resume_batch(
    workspace: Workspace, batches: BatchStore, batch_id: str, *, queue: BatchQueue
) -> Batch:
    read_batch(workspace, batches, batch_id)
    queue.resume(batch_id)
    return read_batch(workspace, batches, batch_id)


def delete_batch(
    workspace: Workspace, records: BatchRecords, batch_id: str, *, queue: BatchQueue
) -> None:
    """Its unfinished add goes with it."""
    batches = records.batches
    read_batch(workspace, batches, batch_id)
    queue.cancel(batch_id)
    with batches.lock(batch_id):
        batches.remove(batch_id)
        pending = records.staging.adding_to(batch_id)
        if pending is not None:
            with records.staging.lock(pending.id):
                records.staging.remove(pending.id)
    queue.wake()


def rename_batch(workspace: Workspace, batches: BatchStore, batch_id: str, label: str) -> Batch:
    with batches.lock(batch_id):
        batch = read_batch(workspace, batches, batch_id)
        label = label.strip()
        if label and label != batch.label:
            batch = batch.model_copy(update={"label": label})
            batches.save(batch)
    return batch


def set_batch_section(
    workspace: Workspace, batches: BatchStore, batch_id: str, section: str | None
) -> Batch:
    """Every listing the batch made into ``section``, locally; the rest still move when one
    refuses."""
    batch = read_batch(workspace, batches, batch_id)
    names = dict.fromkeys(row.name for row in batch.rows if has_listing(row))
    patch = {"etsy": {"section": section}}
    refused = [name for name in names if edit_listing(workspace, name, patch, batches=batches)]
    if refused:
        raise BatchSectionRefusedError(refused)
    return batch


def mark_reviewed(
    workspace: Workspace, batches: BatchStore, batch_id: str, row_id: str, *, reviewed: bool
) -> Batch:
    read_batch(workspace, batches, batch_id)
    try:
        return batches.review(batch_id, row_id, reviewed=reviewed)
    except KeyError as exc:
        raise MissingError(f"no batch row {row_id!r}") from exc
    except NotReviewableError as exc:
        raise BatchRowNotReviewableError(exc.args[0]) from exc


def read_batch(workspace: Workspace, batches: BatchStore, batch_id: str) -> Batch:
    workspace.batch_file(batch_id)  # refuses an id that is not a path segment
    batch = batches.load(batch_id)
    if batch is None:
        raise MissingError(f"no batch {batch_id!r}")
    return batch


def batch_row_upload(workspace: Workspace, batches: BatchStore, batch_id: str, row_id: str) -> Path:
    batch = read_batch(workspace, batches, batch_id)
    try:
        path = row_upload(workspace, batch, row_id)
    except KeyError as exc:
        raise MissingError(f"no batch row {row_id!r}") from exc
    if not path.is_file():
        raise MissingError(f"batch row {row_id!r} has no upload kept")
    return path


def deployable(workspace: Workspace, row: BatchRow) -> bool:
    return (
        row.reviewed
        and reviewable(row)
        and workspace.listing_file(row.name).is_file()
        and has_undeployed_changes(workspace, row.name)
    )


def batch_deploy_listings(
    workspace: Workspace, batches: BatchStore, batch_id: str
) -> tuple[str, ...]:
    batch = read_batch(workspace, batches, batch_id)
    names = tuple(dict.fromkeys(row.name for row in batch.rows if deployable(workspace, row)))
    if not names:
        raise NothingToDeployError(batch.label)
    return names


@dataclass(frozen=True)
class ListingMembership:
    batch: Batch
    row: BatchRow


def listing_batch(workspace: Workspace, batches: BatchStore, name: str) -> ListingMembership | None:
    """Matches ``name`` exactly, as the rename and delete hooks do."""
    workspace.listing_dir(name)  # refuses a name that is not a path segment
    newest = sorted(batches.all(), key=lambda b: (b.created_at, b.id), reverse=True)
    for batch in newest:
        for row in batch.rows:
            if row.name == name and has_listing(row):
                return ListingMembership(batch=batch, row=row)
    return None


@dataclass(frozen=True)
class RecentBatch:
    """``standing`` and ``pending_add`` are set for a batch, ``expires_at`` for a staging
    session."""

    kind: Literal["staging", "batch"]
    id: str
    label: str
    listing_template: str
    created_at: datetime
    designs: int
    standing: Standing | None = None
    expires_at: datetime | None = None
    pending_add: str | None = None
    """The batch's unfinished add, a staging session listed only through its batch."""


def recent_batches(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    *,
    now: datetime | None = None,
) -> list[RecentBatch]:
    """A confirmed session shares its batch's id and is listed as the batch."""
    staging.sweep(now=now or datetime.now(UTC))
    recorded = batches.all()
    confirmed = {batch.id for batch in recorded}
    sessions = [
        session
        for session_id in workspace.staging_ids()
        if session_id not in confirmed and (session := staging.load(session_id)) is not None
    ]
    adds = {session.batch: session.id for session in sessions if session.batch is not None}
    entries = [
        RecentBatch(
            kind="batch",
            id=batch.id,
            label=batch.label,
            listing_template=batch.listing_template,
            created_at=batch.created_at,
            designs=len(batch.rows),
            standing=standing(batch.rows),
            pending_add=adds.get(batch.id),
        )
        for batch in recorded
    ]
    entries.extend(
        RecentBatch(
            kind="staging",
            id=session.id,
            label=session.label,
            listing_template=session.listing_template,
            created_at=session.created_at,
            designs=len(session.rows),
            expires_at=session.expires_at,
        )
        for session in sessions
        if session.batch is None
    )
    return sorted(entries, key=lambda entry: (entry.created_at, entry.id), reverse=True)


def row_proposal(
    workspace: Workspace, proposals: ProposalStore, row: BatchRow, *, facts: WorkspaceFacts
) -> tuple[ProposalState | None, list[str]]:
    """Judged as the editor judges it (ADR-0049)."""
    record = proposals.load(row.name) if has_listing(row) else None
    if record is None:
        return None, []
    try:
        judged = ListingAiInputs.read(workspace, row.name, facts=facts).judge(record)
    except (UserFacingError, OSError, ValidationError):
        return None, []
    if all(state != "pending" for state in judged.resolution.model_dump().values()):
        return "resolved", []
    if judged.stale.is_stale:
        return "stale", judged.stale.reasons
    return "ready", []


def reviewable_row(batch: Batch, row_id: str) -> BatchRow:
    row = _row(batch, row_id)
    if not reviewable(row):
        raise BatchRowNotReviewableError(row.name)
    return row


def _row(batch: Batch, row_id: str) -> BatchRow:
    row = next((r for r in batch.rows if r.id == row_id), None)
    if row is None:
        raise MissingError(f"no batch row {row_id!r}")
    return row
