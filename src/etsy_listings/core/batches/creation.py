from __future__ import annotations

import hashlib
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from etsy_listings.core.batches.naming import allocate
from etsy_listings.core.batches.records import (
    Batch,
    BatchRow,
    BatchStore,
    StagingSession,
    StagingStore,
)
from etsy_listings.core.batches.staging import review, taken_for, workspace_names
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.errors import ConflictError, UserFacingError
from etsy_listings.core.listing_templates import FrozenListingTemplate
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace


class ConfirmRefusedError(ConflictError, ValueError):
    pass


def _revalidate(frozen: FrozenListingTemplate, name: str) -> None:
    issues = frozen.issues(facts=WorkspaceFacts.gather(frozen.workspace))
    blocking = [issue.message for issue in issues if issue.severity == "block"]
    if blocking:
        raise ConfirmRefusedError(
            f"{name} as staged can no longer make listings: {' '.join(blocking)}"
        )


def confirm(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    session_id: str,
    *,
    now: datetime | None = None,
) -> Batch:
    with staging.lock(session_id):
        session = staging.load(session_id)
    if session is not None and session.batch is not None:
        return _confirm_add(workspace, staging, batches, session_id, session.batch)
    with staging.lock(session_id), batches.lock(session_id):
        batch = batches.load(session_id)
        if batch is None:
            batch = _start(workspace, staging, batches, session_id, now or datetime.now(UTC))
    return create_rows(workspace, staging, batches, session_id)


def _start(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    session_id: str,
    now: datetime,
) -> Batch:
    session = staging.load(session_id)
    if session is None:
        raise KeyError(session_id)
    rows = _staged_rows(workspace, session, set())
    frozen = FrozenListingTemplate.restore(
        workspace,
        session.template,
        workspace.staging_template_dir(session_id),
        session.template_saved_at,
    )
    frozen.copy_to(workspace.batch_template_dir(session_id))
    batch = Batch(
        id=session_id,
        listing_template=session.listing_template,
        template=session.template,
        template_saved_at=session.template_saved_at,
        label=session.label,
        created_at=now,
        rows=rows,
    )
    batches.save(batch)
    return batch


def _confirm_add(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    session_id: str,
    batch_id: str,
) -> Batch:
    with staging.lock(session_id), batches.lock(batch_id):
        added = _append(workspace, staging, batches, session_id, batch_id)
    batch = create_rows(workspace, staging, batches, batch_id, only=added)
    if all(_materialised(workspace, batch, row) for row in batch.rows if row.id in added):
        with staging.lock(session_id):
            staging.remove(session_id)
    return batch


def _append(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    session_id: str,
    batch_id: str,
) -> set[str]:
    """Appends the add's rows under their staged ids, so a repeat finds them and appends
    nothing; each upload is kept beside the batch first, for creation and Retry once the
    session goes. Answers the ids of the add's rows."""
    session = staging.load(session_id)
    if session is None:
        raise KeyError(session_id)
    batch = batches.load(batch_id)
    if batch is None:
        raise ConfirmRefusedError(
            f"The batch {session.label} no longer exists, so nothing was created."
        )
    added = {row.id for row in session.rows} & {row.id for row in batch.rows}
    if added:
        return added
    rows = _staged_rows(
        workspace, session, {row.name.casefold() for row in batch.rows if not row.deleted}
    )
    for row in rows:
        write_bytes_atomic(
            workspace.batch_upload_file(batch_id, row.sha256),
            workspace.staging_upload_file(session_id, row.sha256).read_bytes(),
        )
    batch.rows.extend(rows)
    batches.save(batch)
    return {row.id for row in rows}


def _staged_rows(workspace: Workspace, session: StagingSession, held: set[str]) -> list[BatchRow]:
    """The session's creatable rows, named against the workspace and ``held``, the casefolded
    names a batch's rows already use. Refuses while any row needs a name fixed."""
    reviewed = review(workspace, session)
    if reviewed.name_problems:
        count = reviewed.name_problems
        raise ConfirmRefusedError(
            f"Fix {count} {'name' if count == 1 else 'names'} to create the listings."
        )
    if reviewed.in_batch:
        count = reviewed.in_batch
        raise ConfirmRefusedError(
            f"Remove {count} {'design' if count == 1 else 'designs'} already in this batch "
            "to add the listings."
        )
    if not reviewed.creatable:
        raise ConfirmRefusedError("There is no design here that can become a listing.")
    frozen = FrozenListingTemplate.restore(
        workspace,
        session.template,
        workspace.staging_template_dir(session.id),
        session.template_saved_at,
    )
    _revalidate(frozen, session.listing_template)
    by_id = {row.id: row for row in session.rows}
    others = {row.name.casefold() for row in reviewed.creatable}
    allocated = set(held)
    rows: list[BatchRow] = []
    for row in reviewed.creatable:
        with ListingDocuments(workspace).lock(row.name):
            taken = taken_for(workspace_names(workspace), row.reuse)
            name = allocate(row.name, taken | allocated | (others - {row.name.casefold()}))
        allocated.add(name.casefold())
        staged = by_id[row.id]
        rows.append(
            BatchRow(
                id=row.id,
                sha256=staged.sha256,
                sources=staged.sources,
                base=row.name,
                name=name,
                design=row.reuse or name,
            )
        )
    return rows


def retry_row(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    batch_id: str,
    row_id: str,
) -> Batch:
    batch = batches.load(batch_id)
    if batch is None or all(row.id != row_id for row in batch.rows):
        raise KeyError(row_id)
    return create_rows(workspace, staging, batches, batch_id, only={row_id})


def create_rows(
    workspace: Workspace,
    staging: StagingStore,
    batches: BatchStore,
    batch_id: str,
    *,
    only: set[str] | None = None,
) -> Batch:
    workspace = workspace.snapshot()
    with batches.lock(batch_id):
        batch = batches.load(batch_id)
        if batch is None:
            raise KeyError(batch_id)
        frozen = FrozenListingTemplate.restore(
            workspace,
            batch.template,
            workspace.batch_template_dir(batch.id),
            batch.template_saved_at,
        )
        for index, row in enumerate(batch.rows):
            if row.creation == "created" or (only is not None and row.id not in only):
                continue
            try:
                updated = _create(workspace, batches, batch, index, frozen)
            except (OSError, ConfigLoadError, ValidationError, UserFacingError) as exc:
                updated = batch.rows[index].model_copy(
                    update={"creation": "failed", "error": _failure(row, exc)}
                )
                _keep_input(workspace, batch, updated)
            batch.rows[index] = updated
            batches.save(batch)
    if all(_materialised(workspace, batch, row) for row in batch.rows):
        with staging.lock(batch_id):
            staging.remove(batch_id)
    return batch


def _failure(row: BatchRow, exc: Exception) -> str:
    if isinstance(exc, OSError):
        detail = exc.strerror or str(exc)
        where = exc.filename or f"{layout.LISTINGS_DIR}/{row.name}/"
        return f"Couldn't write {where}: {detail}. Fix that, then Retry."
    return f"Couldn't create {row.name}: {exc}"


def row_upload(workspace: Workspace, batch: Batch, row_id: str) -> Path:
    row = next((r for r in batch.rows if r.id == row_id), None)
    if row is None:
        raise KeyError(row_id)
    return _input(workspace, batch, row)


def _input(workspace: Workspace, batch: Batch, row: BatchRow) -> Path:
    kept = workspace.batch_upload_file(batch.id, row.sha256)
    return kept if kept.is_file() else workspace.staging_upload_file(batch.id, row.sha256)


def _keep_input(workspace: Workspace, batch: Batch, row: BatchRow) -> None:
    source = workspace.staging_upload_file(batch.id, row.sha256)
    target = workspace.batch_upload_file(batch.id, row.sha256)
    if source.is_file() and not target.is_file():
        with suppress(OSError):
            write_bytes_atomic(target, source.read_bytes())


def _materialised(workspace: Workspace, batch: Batch, row: BatchRow) -> bool:
    return row.creation == "created" or workspace.batch_upload_file(batch.id, row.sha256).is_file()


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _holds(workspace: Workspace, design: str, sha256: str) -> bool:
    path = workspace.design_file(design)
    return path.is_file() and _sha256(path) == sha256


def _may_write_at_name(workspace: Workspace, row: BatchRow) -> bool:
    design = workspace.design_file(row.design)
    if design.is_file() and _sha256(design) != row.sha256:
        return False
    documents = ListingDocuments(workspace)
    if documents.is_free(row.name):
        return True
    if not documents.exists(row.name):
        return row.claimed and not workspace.lock_file(row.name).exists()
    return documents.read(row.name).get("design") == {"default": workspace.design_ref(row.design)}


def _create(
    workspace: Workspace,
    batches: BatchStore,
    batch: Batch,
    index: int,
    frozen: FrozenListingTemplate,
) -> BatchRow:
    row = batch.rows[index]
    while True:
        with ListingDocuments(workspace).lock(row.name):
            if _may_write_at_name(workspace, row):
                if not row.claimed:
                    row = row.model_copy(update={"claimed": True})
                    batch.rows[index] = row
                    batches.save(batch)
                _write(workspace, batch, row, frozen)
                # Queued in the same save as created: a crash then leaves no unqueued listing.
                return row.model_copy(update={"creation": "created", "error": None, "ai": "queued"})
        row = _renamed(workspace, batch, index, row)
        batch.rows[index] = row
        batches.save(batch)


def _renamed(workspace: Workspace, batch: Batch, index: int, row: BatchRow) -> BatchRow:
    others = {r.name.casefold() for i, r in enumerate(batch.rows) if i != index}
    design = row.design if _holds(workspace, row.design, row.sha256) else None
    taken = taken_for(workspace_names(workspace), design)
    name = allocate(row.base, taken | others)
    return row.model_copy(update={"name": name, "design": design or name, "claimed": False})


def _put(workspace: Workspace, target: Path, write: Callable[[], object]) -> None:
    try:
        write()
    except OSError as exc:
        where = target.relative_to(workspace.root).as_posix()
        raise OSError(exc.errno, exc.strerror or str(exc), where) from exc


def _copy(workspace: Workspace, target: Path, data: bytes) -> None:
    _put(workspace, target, lambda: write_bytes_atomic(target, data))


def _write(
    workspace: Workspace, batch: Batch, row: BatchRow, frozen: FrozenListingTemplate
) -> None:
    listing_dir = workspace.listing_dir(row.name)
    listing_dir.mkdir(parents=True, exist_ok=True)
    design = workspace.design_file(row.design)
    if not design.is_file():
        _copy(workspace, design, _input(workspace, batch, row).read_bytes())
    for asset in frozen.assets():
        _copy(
            workspace,
            workspace.resolve_ref(asset.ref, listing_dir=listing_dir),
            asset.source.read_bytes(),
        )
    document = _listing_document(workspace, frozen.template, row.design)
    _put(
        workspace,
        workspace.listing_file(row.name),
        lambda: ListingDocuments(workspace).write(row.name, document),
    )


def _listing_document(
    workspace: Workspace, template: ListingTemplate, design: str
) -> dict[str, Any]:
    body = template.model_dump(mode="json", exclude_defaults=True)
    etsy = body.pop("etsy", {})
    description = etsy.pop("description", {})
    return {
        "garment_profile": body.pop("garment_profile"),
        "design": {"default": workspace.design_ref(design)},
        "colors": body.pop("colors"),
        "brief": "",
        **{key: value for key, value in body.items() if key != "media"},
        "etsy": {"title": "", "description": {"lead": "", **description}, "tags": [], **etsy},
        "media": body["media"],
    }
