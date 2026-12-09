from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from etsy_listings.core.application.refusals import (
    AddLabelRefusedError,
)
from etsy_listings.core.batches import (
    BatchRecords,
    StagingSession,
    StagingStore,
    Upload,
    stage_into_batch,
    stage_pngs,
    upload_path,
)
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.workspace import Workspace


def stage_upload(
    staging: StagingStore,
    listing_template: str,
    uploads: Iterable[Upload],
    *,
    now: datetime | None = None,
) -> StagingSession:
    """The template's write lock is never held while the upload streams in."""
    if not staging.workspace.listing_template_file(listing_template).is_file():
        raise MissingError(f"no listing template {listing_template!r}")
    return stage_pngs(staging, listing_template, uploads, now=now)


def stage_batch_upload(
    records: BatchRecords,
    batch_id: str,
    uploads: Iterable[Upload],
    *,
    now: datetime | None = None,
) -> StagingSession:
    """Stage designs to add to ``batch_id``. Refused while the batch has an unfinished add."""
    records.staging.workspace.batch_file(batch_id)  # refuses an id that is not a path segment
    try:
        return stage_into_batch(records.staging, records.batches, batch_id, uploads, now=now)
    except KeyError as exc:
        raise MissingError(f"no batch {batch_id!r}") from exc


def read_staging(workspace: Workspace, staging: StagingStore, session_id: str) -> StagingSession:
    workspace.staging_dir(session_id)  # refuses an id that is not a path segment
    session = staging.load(session_id)
    if session is None:
        raise MissingError(f"no staging session {session_id!r}")
    return session


@dataclass(frozen=True)
class StagingEdit:
    label: str | None = None
    names: Mapping[str, str] = field(default_factory=dict)
    remove: Sequence[str] = ()


def edit_staging(
    workspace: Workspace,
    staging: StagingStore,
    session_id: str,
    edit: StagingEdit,
    *,
    now: datetime | None = None,
) -> StagingSession:
    """Relabel, type names, remove rows, in that order, saving all or none. An add's label is
    its batch's, and is not edited here."""
    now = now or datetime.now(UTC)
    with staging.lock(session_id):
        session = read_staging(workspace, staging, session_id)
        if edit.label is not None and session.batch is not None:
            raise AddLabelRefusedError
        try:
            if edit.label is not None:
                session = session.relabelled(edit.label.strip() or session.label, now=now)
            for row, name in edit.names.items():
                session = session.renamed(row, name, now=now)
            for row in edit.remove:
                session = session.removed(row, now=now)
        except KeyError as exc:
            raise MissingError(f"no staged row {exc.args[0]!r}") from exc
        staging.save(session)
    return session


def cancel_staging(workspace: Workspace, staging: StagingStore, session_id: str) -> None:
    with staging.lock(session_id):
        read_staging(workspace, staging, session_id)
        staging.remove(session_id)


def staged_upload(workspace: Workspace, staging: StagingStore, session_id: str, row: str) -> Path:
    session = read_staging(workspace, staging, session_id)
    try:
        return upload_path(workspace, session, row)
    except KeyError as exc:
        raise MissingError(f"no staged row {row!r}") from exc
