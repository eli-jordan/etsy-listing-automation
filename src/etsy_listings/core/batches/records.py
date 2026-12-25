from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable, Collection, Iterator, Sequence
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from etsy_listings.core.config.template_refs import rename_template_refs
from etsy_listings.core.workspace.atomic import read_model, write_model
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace

SCHEMA = 1

STAGING_LIFETIME = timedelta(days=7)
"""staging expiry: a staging session expires seven days after its last edit."""


class _Record(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")
    id: str
    listing_template: str
    template: dict[str, Any]
    """The listing template's document as it was when staging began; its owned files are frozen
    beside the record."""
    template_saved_at: datetime
    label: str


class StagingRow(BaseModel):
    id: str
    sha256: str
    sources: list[str]
    base: str
    """The name the review starts from: the first source's stem through
    `slugify`, or what the seller typed."""
    typed: bool = False
    """A typed name is flagged when it is taken, never changed."""
    error: str | None = None


class StagingSession(_Record):
    created_at: datetime
    updated_at: datetime
    rows: list[StagingRow]
    ignored: list[str] = Field(default_factory=list)
    """A ZIP's files that are not PNGs, by their path in it: listed on the staging page, never
    rows."""
    batch: str | None = None
    """The batch this session adds designs to; ``None`` for a session that starts a batch. The
    session's own id is never the batch's."""

    @property
    def expires_at(self) -> datetime:
        return self.updated_at + STAGING_LIFETIME

    def _row_index(self, row: str) -> int:
        for index, candidate in enumerate(self.rows):
            if candidate.id == row:
                return index
        raise KeyError(row)

    def renamed(self, row: str, name: str, *, now: datetime) -> Self:
        rows = list(self.rows)
        index = self._row_index(row)
        rows[index] = rows[index].model_copy(update={"base": name.strip(), "typed": True})
        return self.model_copy(update={"rows": rows, "updated_at": now})

    def removed(self, row: str, *, now: datetime) -> Self:
        index = self._row_index(row)
        rows = [*self.rows[:index], *self.rows[index + 1 :]]
        return self.model_copy(update={"rows": rows, "updated_at": now})

    def relabelled(self, label: str, *, now: datetime) -> Self:
        return self.model_copy(update={"label": label, "updated_at": now})


Creation = Literal["pending", "created", "failed"]

AiState = Literal[
    "queued", "running", "done", "failed", "stopped", "cancelled", "cancelled_by_deploy"
]
"""Where a created row's AI work is, set by the batch queue.
``stopped`` is a queued row **Cancel batch** took out of the queue;
``cancelled`` is a run that was stopped part-way. **Resume** queues both
again. ``cancelled_by_deploy`` is work a UI deploy of the listing cancelled,
queued or running: Resume leaves it, so no proposal lands on a listing
after its deploy, and only the row's own Retry queues it again."""

RETRYABLE: frozenset[AiState] = frozenset({"failed", "stopped", "cancelled", "cancelled_by_deploy"})
"""The AI states a row's own **Retry** queues again: a failed, stopped or
cancelled run, and work a deploy cancelled."""


class AiStep(BaseModel):
    id: str
    state: str
    detail: str | None = None


class ImageFlag(BaseModel):
    """The seller's mark on a gallery image that something is wrong with."""

    image: str
    """The gallery entry's id, or a file's ref: never its position, so a new order of images
    leaves the flag where it was."""
    version: str | None
    """The picture's when it was flagged. Another one now means the image was changed since."""


SetupPart = Literal["garment", "description", "pricing"]


class SetupAnswer(BaseModel):
    """What the seller chose for a part of a listing's setup that isn't its batch's."""

    choice: Literal["batch", "listing"]
    had: dict[str, Any]
    """The part's fields as ``listing.yaml`` had them then: what Undo puts back after ``batch``,
    and what ``listing`` was said about."""


class BatchRow(BaseModel):
    id: str
    sha256: str
    sources: list[str]
    base: str
    """What a re-allocation suffixes, so a second clash gives ``-3`` rather
    than ``-2-2``."""
    name: str
    design: str
    """The design's stem under ``designs/``: the listing's name, unless the row's bytes were
    already in ``designs/`` and the listing reuses that file."""
    creation: Creation = "pending"
    claimed: bool = False
    """Set before ``listings/<name>/`` is made, so a directory found there on resume with no
    ``listing.yaml`` is this row's own."""
    error: str | None = None
    ai: AiState | None = None
    """``None`` until the listing exists; only created rows enter the AI queue."""
    ai_error: str | None = None
    ai_steps: list[AiStep] = Field(default_factory=list)
    reviewed: bool = False
    """The seller's judgement: set and cleared by Mark reviewed / Mark needs review, and set by a
    full apply (:meth:`BatchStore.mark_deployed`). No edit or proposal sets it, only Mark
    needs review and a flag clear it, and ``plan`` and ``apply`` never read it."""
    flags: list[ImageFlag] = Field(default_factory=list)
    """Empty on a reviewed row: :class:`BatchStore` keeps the two apart."""
    setup: dict[SetupPart, SetupAnswer] = Field(default_factory=dict)
    deleted: bool = False
    """The listing was deleted. The row stays, struck through, so the
    batch still says what it made; nothing follows or queues it again."""


DRAFTING: frozenset[AiState | None] = frozenset({"queued", "running"})
UNDRAFTED: frozenset[AiState | None] = frozenset({"stopped", "cancelled"})
BatchStatus = Literal["drafting", "in_review", "complete", "stopped"]


def has_listing(row: BatchRow) -> bool:
    return row.creation == "created" and not row.deleted


def reviewable(row: BatchRow) -> bool:
    return has_listing(row) and row.ai not in DRAFTING


def drafting(row: BatchRow) -> bool:
    """Its listing isn't made yet, or its words aren't. A failed creation waits for the seller."""
    if row.deleted or row.creation == "failed":
        return False
    return row.creation == "pending" or row.ai in DRAFTING


def batch_status(rows: Sequence[BatchRow]) -> BatchStatus:
    live = [row for row in rows if has_listing(row)]
    if any(row.ai in DRAFTING for row in live):
        return "drafting"
    if live and all(row.reviewed for row in live):
        return "complete"
    if any(row.ai in UNDRAFTED for row in live):
        return "stopped"
    return "in_review"


class NotReviewableError(ValueError): ...


class Batch(_Record):
    created_at: datetime
    rows: list[BatchRow]


class _Store[R: _Record]:
    def __init__(
        self,
        workspace: Workspace,
        model: type[R],
        file: Callable[[str], Path],
        ids: Callable[[], list[str]],
    ) -> None:
        self._workspace = workspace
        self._model = model
        self._file = file
        self._ids = ids

    @property
    def workspace(self) -> Workspace:
        return self._workspace

    @contextmanager
    def lock(self, record: str) -> Iterator[None]:
        # Shared by every store over this file (the UI server's, an apply's
        # mark_deployed); like core/workspace/locks.py's, it does not reach a second process.
        with keyed_lock(str(self._file(record).absolute()).casefold()):
            yield

    def load(self, record: str) -> R | None:
        found = read_model(self._file(record), self._model, None)
        return found if found is not None and found.schema_version == SCHEMA else None

    def save(self, record: R) -> None:
        write_model(self._file(record.id), record, by_alias=True)

    def rename_listing_template(self, old: str, new: str) -> None:
        """Every record made from ``old`` now says ``new``, each under its own lock. Only the
        name moves: the frozen ``template`` and its files are the record's snapshot, and the
        label is the seller's."""
        for record_id in self._ids():
            with self.lock(record_id):
                record = self.load(record_id)
                if record is not None and record.listing_template == old:
                    self.save(record.model_copy(update={"listing_template": new}))

    def rename_mockup_template(self, old: str, new: str) -> None:
        """A mockup template renamed: frozen documents naming ``old`` now say
        ``new``. Unlike a listing template's rename this does touch the frozen
        copy, because that copy points at a directory it does not own, and
        confirming or retrying a batch makes listings from it."""
        for record_id in self._ids():
            with self.lock(record_id):
                record = self.load(record_id)
                renamed = (
                    None if record is None else rename_template_refs(record.template, old, new)
                )
                if record is not None and renamed is not None:
                    self.save(record.model_copy(update={"template": renamed}))


class StagingStore(_Store[StagingSession]):
    def __init__(self, workspace: Workspace) -> None:
        super().__init__(
            workspace, StagingSession, workspace.staging_session_file, workspace.staging_ids
        )

    def remove(self, session: str) -> None:
        directory = self._workspace.staging_dir(session)
        if directory.is_dir():
            remove_tree(directory)

    def adding_to(self, batch: str) -> StagingSession | None:
        """The batch's unfinished add: at most one exists."""
        for session in self._workspace.staging_ids():
            record = self.load(session)
            if record is not None and record.batch == batch:
                return record
        return None

    def sweep(self, *, now: datetime) -> None:
        for session in self._workspace.staging_ids():
            record = self.load(session)
            if record is not None:
                expired = record.expires_at < now
            else:
                modified = self._workspace.staging_dir(session).stat().st_mtime
                expired = datetime.fromtimestamp(modified, tz=now.tzinfo) + STAGING_LIFETIME < now
            if expired:
                with self.lock(session):
                    self.remove(session)


def _decode_batch(meta_json: str, row_payloads: Sequence[str]) -> Batch | None:
    try:
        meta = json.loads(meta_json)
        if not isinstance(meta, dict):
            return None
        rows = [BatchRow.model_validate_json(payload) for payload in row_payloads]
        batch = Batch.model_validate({**meta, "rows": rows})
    except (ValidationError, ValueError):
        return None
    return batch if batch.schema_version == SCHEMA else None


def _write_batch(conn: sqlite3.Connection, batch: Batch) -> None:
    meta = batch.model_dump(mode="json", by_alias=True, exclude={"rows"})
    conn.execute(
        "INSERT INTO batches (id, created_at, label, status, payload_json) "
        "VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET "
        "created_at = excluded.created_at, label = excluded.label, "
        "status = excluded.status, payload_json = excluded.payload_json",
        (
            batch.id,
            batch.created_at.isoformat(),
            batch.label,
            batch_status(batch.rows),
            json.dumps(meta),
        ),
    )
    conn.execute("DELETE FROM batch_rows WHERE batch_id = ?", (batch.id,))
    conn.executemany(
        "INSERT INTO batch_rows (batch_id, row_id, position, listing_name, payload_json) "
        "VALUES (?, ?, ?, ?, ?)",
        [
            (batch.id, row.id, position, row.name, row.model_dump_json())
            for position, row in enumerate(batch.rows)
        ],
    )


def _rename_rows_in_db(conn: sqlite3.Connection, old: str, new: str) -> None:
    rows = conn.execute(
        "SELECT batch_id, row_id, payload_json FROM batch_rows WHERE listing_name = ?",
        (old,),
    ).fetchall()
    updates: list[tuple[str, str, str, str]] = []
    for batch_id, row_id, payload_json in rows:
        try:
            row = BatchRow.model_validate_json(str(payload_json))
        except (ValidationError, ValueError):
            continue
        if row.name == old and not row.deleted:
            updated = row.model_copy(update={"name": new})
            updates.append((new, updated.model_dump_json(), str(batch_id), str(row_id)))
    if updates:
        conn.executemany(
            "UPDATE batch_rows SET listing_name = ?, payload_json = ? "
            "WHERE batch_id = ? AND row_id = ?",
            updates,
        )


def _flags_without(row: BatchRow, images: Collection[str]) -> list[ImageFlag]:
    return [flag for flag in row.flags if flag.image not in images]


class BatchStore(_Store[Batch]):
    """Persists confirmed batches and their rows in ``state.db`` while keeping frozen templates
    and failed uploads under ``.state/batches/<id>/`` (ADR-0078, P5)."""

    def __init__(self, workspace: Workspace) -> None:
        self._db = state_db(workspace)
        super().__init__(workspace, Batch, workspace.batch_file, self._batch_ids)

    def _batch_ids(self) -> list[str]:
        with self._db.read() as conn:
            rows = conn.execute("SELECT id FROM batches ORDER BY id").fetchall()
        return [str(row[0]) for row in rows]

    def _ids_for_listing(self, listing: str) -> list[str]:
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT DISTINCT batch_id FROM batch_rows WHERE listing_name = ? ORDER BY batch_id",
                (listing,),
            ).fetchall()
        return [str(row[0]) for row in rows]

    def load(self, record: str) -> Batch | None:
        with self._db.read() as conn:
            meta = conn.execute(
                "SELECT payload_json FROM batches WHERE id = ?", (record,)
            ).fetchone()
            if meta is None:
                return None
            row_payloads = [
                str(row[0])
                for row in conn.execute(
                    "SELECT payload_json FROM batch_rows WHERE batch_id = ? ORDER BY position",
                    (record,),
                ).fetchall()
            ]
        return _decode_batch(str(meta[0]), row_payloads)

    def save(self, record: Batch) -> None:
        with self._db.write() as conn:
            _write_batch(conn, record)

    def all(self) -> list[Batch]:
        with self._db.read() as conn:
            metas = conn.execute("SELECT id, payload_json FROM batches ORDER BY id").fetchall()
            rows_by_batch: dict[str, list[str]] = {}
            for batch_id, payload_json in conn.execute(
                "SELECT batch_id, payload_json FROM batch_rows ORDER BY batch_id, position"
            ).fetchall():
                rows_by_batch.setdefault(str(batch_id), []).append(str(payload_json))
        loaded: list[Batch] = []
        for batch_id, meta_json in metas:
            batch = _decode_batch(str(meta_json), rows_by_batch.get(str(batch_id), ()))
            if batch is not None:
                loaded.append(batch)
        return loaded

    def remove(self, batch: str) -> None:
        with self._db.write() as conn:
            conn.execute("DELETE FROM batches WHERE id = ?", (batch,))
        directory = self._workspace.batch_dir(batch)
        if directory.is_dir():
            remove_tree(directory)

    def review(self, batch_id: str, row_id: str, *, reviewed: bool) -> Batch:
        cleared: dict[str, object] = {"flags": []} if reviewed else {}
        return self._change_row(batch_id, row_id, lambda _: {"reviewed": reviewed, **cleared})

    def flag(self, batch_id: str, row_id: str, image: str, version: str | None) -> Batch:
        flag = ImageFlag(image=image, version=version)
        return self._change_row(
            batch_id,
            row_id,
            lambda row: {"reviewed": False, "flags": [*_flags_without(row, {image}), flag]},
        )

    def unflag(self, batch_id: str, row_id: str, image: str) -> Batch:
        return self._change_row(
            batch_id, row_id, lambda row: {"flags": _flags_without(row, {image})}
        )

    def answer(
        self, batch_id: str, row_id: str, part: SetupPart, answer: SetupAnswer | None
    ) -> Batch:
        given = {} if answer is None else {part: answer}
        return self._change_row(
            batch_id,
            row_id,
            lambda row: {"setup": {k: v for k, v in row.setup.items() if k != part} | given},
        )

    def _change_row(
        self, batch_id: str, row_id: str, change: Callable[[BatchRow], dict[str, object]]
    ) -> Batch:
        with self.lock(batch_id):
            batch = self.load(batch_id)
            rows = batch.rows if batch is not None else []
            index = next((i for i, row in enumerate(rows) if row.id == row_id), None)
            if batch is None or index is None:
                raise KeyError(row_id)
            if not reviewable(rows[index]):
                raise NotReviewableError(rows[index].name)
            rows[index] = rows[index].model_copy(update=change(rows[index]))
            self.save(batch)
            return batch

    def rename_listing(self, old: str, new: str) -> None:
        with self.following_rename(old, new):
            pass

    @contextmanager
    def following_rename(self, old: str, new: str) -> Iterator[None]:
        # Lock order: every batch's lock, then the listing write locks, as creating a row
        # takes them; the rows follow only if the body (the move) returns.
        ids = self._ids_for_listing(old)
        with self._every_lock(ids):
            yield
            with self._db.write() as conn:
                _rename_rows_in_db(conn, old, new)

    @contextmanager
    def _every_lock(self, ids: list[str]) -> Iterator[None]:
        with ExitStack() as held:
            for batch_id in ids:
                held.enter_context(self.lock(batch_id))
            yield

    def mark_deployed(self, listing: str) -> None:
        self._each_row_for_listing(
            listing,
            lambda row: row.name == listing and reviewable(row) and not row.reviewed,
            lambda _: {"reviewed": True, "flags": []},
        )

    def drop_flags(self, listing: str, images: Collection[str]) -> None:
        """``images`` left the listing's gallery."""
        self._each_row_for_listing(
            listing,
            lambda row: row.name == listing and any(flag.image in images for flag in row.flags),
            lambda row: {"flags": _flags_without(row, images)},
        )

    def mark_deleted(self, listing: str) -> None:
        self._each_row_for_listing(
            listing,
            lambda row: row.name == listing and has_listing(row),
            lambda row: {"deleted": True} | ({"ai": "cancelled"} if row.ai == "queued" else {}),
        )

    def restore_listing(self, listing: str, design: str | None) -> None:
        self._each_row_for_listing(
            listing,
            lambda row: (
                row.deleted
                and row.name == listing
                and self._workspace.design_ref(row.design) == design
            ),
            lambda _: {"deleted": False},
        )

    def _each_row_for_listing(
        self,
        listing: str,
        which: Callable[[BatchRow], bool],
        change: Callable[[BatchRow], dict[str, object]],
    ) -> None:
        for batch_id in self._ids_for_listing(listing):
            with self.lock(batch_id):
                self._change_rows_locked(batch_id, which, change)

    def _change_rows_locked(
        self,
        batch_id: str,
        which: Callable[[BatchRow], bool],
        change: Callable[[BatchRow], dict[str, object]],
    ) -> None:
        batch = self.load(batch_id)
        if batch is None or not any(which(row) for row in batch.rows):
            return
        batch.rows[:] = [
            row.model_copy(update=change(row)) if which(row) else row for row in batch.rows
        ]
        self.save(batch)


@dataclass(frozen=True)
class BatchRecords:
    staging: StagingStore
    batches: BatchStore

    def rename_listing_template(self, old: str, new: str) -> None:
        self.staging.rename_listing_template(old, new)
        self.batches.rename_listing_template(old, new)

    def rename_mockup_template(self, old: str, new: str) -> None:
        self.staging.rename_mockup_template(old, new)
        self.batches.rename_mockup_template(old, new)
