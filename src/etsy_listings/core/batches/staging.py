from __future__ import annotations

import hashlib
import re
import uuid
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import BinaryIO, Literal

from pydantic import with_config

from etsy_listings.core.batches import archive as archive_file
from etsy_listings.core.batches.archive import PNG_MAGIC, ArchiveRefusedError
from etsy_listings.core.batches.naming import allocate
from etsy_listings.core.batches.records import (
    Batch,
    BatchRow,
    BatchStore,
    StagingRow,
    StagingSession,
    StagingStore,
)
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing_validation import check_design_resolution
from etsy_listings.core.config.slug import slugify
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.listing_templates import FrozenListingTemplate
from etsy_listings.core.wire import WIRE
from etsy_listings.core.workspace.atomic import read_bytes_retrying
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace

# ADR-0051: safety limits, not settings. Module attributes so a test can lower them.
MAX_DESIGNS = 25
MAX_PNG_BYTES = 64 * 1024 * 1024
MAX_UPLOAD_BYTES = 512 * 1024 * 1024

_ZIP_MAGICS = (b"PK\x03\x04", b"PK\x05\x06")
_CHUNK = 1024 * 1024

_UNDO = "Nothing was uploaded or changed."


class StagingRefusedError(RefusedError):
    def __init__(self, message: str, remedy: str) -> None:
        self.message = message
        self.remedy = remedy
        super().__init__(f"{message} {remedy}")


class AddPendingError(ConflictError, ValueError):
    def __init__(self, batch: Batch, session: str) -> None:
        super().__init__(
            f"Designs are already being added to {batch.label}. Continue that add, or cancel it."
        )
        self.session = session


@dataclass(frozen=True)
class Upload:
    filename: str
    stream: BinaryIO


def _stem(filename: str) -> str:
    return PurePosixPath(filename.replace("\\", "/")).stem


class _Received:
    def __init__(self, workspace: Workspace, session: str, total_limit: int | None) -> None:
        self._workspace = workspace
        self._session = session
        self._total_limit = total_limit
        self._total = 0
        self.rows: dict[str, StagingRow] = {}
        self._incoming = workspace.staging_upload_file(session, "incoming")
        self._incoming.parent.mkdir(parents=True, exist_ok=True)

    def add(self, name: str, chunks: Iterable[bytes]) -> None:
        digest = hashlib.sha256()
        size = 0
        with self._incoming.open("wb") as out:
            for chunk in chunks:
                size += len(chunk)
                self._total += len(chunk)
                if size > MAX_PNG_BYTES:
                    raise StagingRefusedError(
                        f"{name} is larger than {MAX_PNG_BYTES // 2**20} MiB.",
                        f"Export it smaller, or leave it out. {_UNDO}",
                    )
                if self._total_limit is not None and self._total > self._total_limit:
                    raise StagingRefusedError(
                        f"These files are larger than {self._total_limit // 2**20} MiB together.",
                        f"Stage fewer at a time. {_UNDO}",
                    )
                digest.update(chunk)
                out.write(chunk)
        sha = digest.hexdigest()
        if sha in self.rows:
            self.rows[sha].sources.append(name)
            self._incoming.unlink()
            return
        self._incoming.replace(self._workspace.staging_upload_file(self._session, sha))
        self.rows[sha] = StagingRow(
            id=sha[:16], sha256=sha, sources=[name], base=slugify(_stem(name))
        )


def _chunks(head: bytes, stream: BinaryIO) -> Iterator[bytes]:
    chunk = head
    while chunk:
        yield chunk
        chunk = stream.read(_CHUNK)


def _is_zip(upload: Upload, head: bytes) -> bool:
    return head.startswith(_ZIP_MAGICS) or upload.filename.lower().endswith(".zip")


@dataclass(frozen=True)
class _Receipt:
    rows: list[StagingRow]
    ignored: list[str]
    archive: str | None
    """The ZIP's own name, without folders or ``.zip``, which leads the default label; ``None``
    for loose PNGs."""


def _archive_name(filename: str) -> str:
    name = re.split(r"[\\/]", filename)[-1]
    return name[: -len(".zip")] if name.lower().endswith(".zip") else name


def _receive(
    workspace: Workspace, session: str, uploads: Iterable[Upload], *, adding: bool
) -> _Receipt:
    heads = [(upload, upload.stream.read(len(PNG_MAGIC))) for upload in uploads]
    zips = [upload for upload, head in heads if _is_zip(upload, head)]
    if len(zips) > 1:
        raise StagingRefusedError(
            f"These are {len(zips)} ZIPs, and a batch takes one.",
            f"Start a batch for each ZIP. {_UNDO}",
        )
    if zips and len(heads) > 1:
        raise StagingRefusedError(
            "These are a ZIP and loose files together, and a batch takes one or the other.",
            f"Put the PNGs in the ZIP, or drop them without it. {_UNDO}",
        )
    if zips:
        ((upload, head),) = heads
        received = _Received(workspace, session, total_limit=None)
        ignored = _receive_zip(workspace, session, upload, head, received)
        _limit(
            received,
            "It holds",
            "Split the export into {} ZIPs and start a batch for each.",
            adding=adding,
        )
        return _Receipt(list(received.rows.values()), ignored, _archive_name(upload.filename))
    return _receive_pngs(workspace, session, heads, adding=adding)


def _receive_pngs(
    workspace: Workspace, session: str, heads: list[tuple[Upload, bytes]], *, adding: bool
) -> _Receipt:
    received = _Received(workspace, session, total_limit=MAX_UPLOAD_BYTES)
    for upload, head in heads:
        if head != PNG_MAGIC:
            raise StagingRefusedError(
                f"{upload.filename} is not a PNG.", f"Drop only PNG design files. {_UNDO}"
            )
        received.add(upload.filename, _chunks(head, upload.stream))
    if not received.rows:
        raise StagingRefusedError("No files were dropped.", "Choose at least one PNG.")
    _limit(received, "They hold", "Split them into {} batches.", adding=adding)
    return _Receipt(list(received.rows.values()), [], None)


_SPLITS = {2: "two", 3: "three", 4: "four"}


def _limit(received: _Received, subject: str, remedy: str, *, adding: bool) -> None:
    count = len(received.rows)
    if count > MAX_DESIGNS and adding:
        raise StagingRefusedError(
            f"This upload has {count} PNGs.",
            f"A batch takes up to {MAX_DESIGNS} at a time: choose {MAX_DESIGNS} now and add "
            f"the rest after. {_UNDO}",
        )
    if count > MAX_DESIGNS:
        parts = -(-count // MAX_DESIGNS)
        raise StagingRefusedError(
            f"{subject} {count} different PNG designs, and a batch takes at most {MAX_DESIGNS}.",
            f"{remedy.format(_SPLITS.get(parts, str(parts)))} {_UNDO}",
        )


def _receive_zip(
    workspace: Workspace, session: str, upload: Upload, head: bytes, received: _Received
) -> list[str]:
    path = workspace.staging_archive_file(session)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        archive_file.receive(_chunks(head, upload.stream), path)
        with archive_file.open_archive(path) as archive:
            for name in archive.pngs:
                received.add(name, archive.read(name))
            return archive.ignored
    except ArchiveRefusedError as exc:
        raise StagingRefusedError(exc.message, f"{exc.remedy} {_UNDO}") from exc
    finally:
        path.unlink(missing_ok=True)


def _default_label(listing_template: str, now: datetime, archive: str | None = None) -> str:
    local = now.astimezone()
    label = f"{listing_template} · {local.day} {local:%b %H:%M}"
    return f"{archive} · {label}" if archive else label


def stage_pngs(
    store: StagingStore,
    listing_template: str,
    uploads: Iterable[Upload],
    *,
    now: datetime | None = None,
) -> StagingSession:
    workspace = store.workspace
    now = now or datetime.now(UTC)
    return _stage(
        store,
        uploads,
        _Target(
            freeze=lambda directory: FrozenListingTemplate.capture(
                workspace, listing_template, directory
            ),
            record=lambda session, frozen, receipt: StagingSession(
                id=session,
                listing_template=listing_template,
                template=frozen.template.model_dump(mode="json"),
                template_saved_at=frozen.saved_at,
                label=_default_label(listing_template, now, receipt.archive),
                created_at=now,
                updated_at=now,
                rows=receipt.rows,
                ignored=receipt.ignored,
            ),
            save=store.save,
            adding=False,
        ),
    )


def stage_into_batch(
    store: StagingStore,
    batches: BatchStore,
    batch_id: str,
    uploads: Iterable[Upload],
    *,
    now: datetime | None = None,
) -> StagingSession:
    """Stage designs to add to a batch, against the batch's own frozen template rather than
    the listing template's current document. Raises :class:`KeyError` for a missing batch."""
    workspace = store.workspace
    now = now or datetime.now(UTC)
    batch = _adding_to(store, batches, batch_id)
    held = {row.id for row in batch.rows}

    def freeze(directory: Path) -> FrozenListingTemplate:
        return FrozenListingTemplate.restore(
            workspace,
            batch.template,
            workspace.batch_template_dir(batch.id),
            batch.template_saved_at,
        ).copy_to(directory)

    def record(session: str, _frozen: FrozenListingTemplate, receipt: _Receipt) -> StagingSession:
        rows = [
            row.model_copy(update={"id": uuid.uuid4().hex[:16]}) if row.id in held else row
            for row in receipt.rows
        ]
        return StagingSession(
            id=session,
            listing_template=batch.listing_template,
            template=batch.template,
            template_saved_at=batch.template_saved_at,
            label=batch.label,
            created_at=now,
            updated_at=now,
            rows=rows,
            ignored=receipt.ignored,
            batch=batch.id,
        )

    def save(session: StagingSession) -> None:
        with batches.lock(batch_id):
            _adding_to(store, batches, batch_id)
            store.save(session)

    return _stage(store, uploads, _Target(freeze, record, save, adding=True))


def _adding_to(store: StagingStore, batches: BatchStore, batch_id: str) -> Batch:
    batch = batches.load(batch_id)
    if batch is None:
        raise KeyError(batch_id)
    pending = store.adding_to(batch_id)
    if pending is not None:
        raise AddPendingError(batch, pending.id)
    return batch


@dataclass(frozen=True)
class _Target:
    freeze: Callable[[Path], FrozenListingTemplate]
    record: Callable[[str, FrozenListingTemplate, _Receipt], StagingSession]
    save: Callable[[StagingSession], None]
    adding: bool


def _stage(store: StagingStore, uploads: Iterable[Upload], target: _Target) -> StagingSession:
    workspace = store.workspace
    session = uuid.uuid4().hex
    directory = workspace.staging_dir(session)
    try:
        frozen = target.freeze(workspace.staging_template_dir(session))
        name = frozen.template.garment_profile
        try:
            profile = workspace.load_garment_profile(name)
        except ConfigLoadError as exc:
            raise StagingRefusedError(f"{name} cannot be used: {exc}", _UNDO) from exc
        receipt = _receive(workspace, session, uploads, adding=target.adding)
        for row in receipt.rows:
            path = workspace.staging_upload_file(session, row.sha256)
            issues = check_design_resolution(path, profile)
            if issues:
                # The rule's own sentence, naming the file the seller dropped
                # rather than the hash it is stored under.
                message = issues[0].message.replace(str(path), path.name)
                row.error = message.replace(path.name, row.sources[0])
        staged = target.record(session, frozen, receipt)
        target.save(staged)
    except BaseException:
        if directory.exists():
            remove_tree(directory)
        raise
    return staged


RowState = Literal["ready", "name", "invalid"]


@dataclass(frozen=True)
@with_config(WIRE)
class RowReview:
    """One unique design on the staging page."""

    id: str
    sources: list[str]
    """Every uploaded file with these bytes; more than one is a merge."""
    name: str
    typed: bool
    state: RowState
    """``ready`` will be created; ``name`` blocks Create until fixed;
    ``invalid`` will not be created and blocks nothing."""
    message: str | None = None
    note: str | None = None
    suggestion: str | None = None
    reuse: str | None = None
    """The ``designs/`` stem with this row's exact bytes, which its listing
    will name instead of writing its own."""
    in_batch: str | None = None
    """For an add: the batch's listing already made from these bytes. The row
    is ``invalid``, and Create is refused until it is removed."""


@dataclass(frozen=True)
class StagingReview:
    session: StagingSession
    rows: list[RowReview]

    @property
    def creatable(self) -> list[RowReview]:
        return [row for row in self.rows if row.state == "ready"]

    @property
    def name_problems(self) -> int:
        return sum(1 for row in self.rows if row.state == "name")

    @property
    def in_batch(self) -> int:
        return sum(1 for row in self.rows if row.in_batch is not None)


def workspace_names(workspace: Workspace) -> dict[str, str]:
    taken = {path.stem.casefold(): "design" for path in workspace.design_files()}
    return taken | {name.casefold(): "listing" for name in workspace.listing_directory_names()}


def designs_by_content(workspace: Workspace, sizes: dict[str, int]) -> dict[str, str]:
    lengths = set(sizes.values())
    found: dict[str, str] = {}
    for path in sorted(workspace.design_files()):
        if path.stat().st_size not in lengths:
            continue
        # Windows refuses the open while a confirm atomically replaces the file.
        sha = hashlib.sha256(read_bytes_retrying(path)).hexdigest()
        if sha in sizes:
            found.setdefault(sha, path.stem)
    return found


def taken_for(workspace_taken: dict[str, str], reuse: str | None) -> set[str]:
    taken = set(workspace_taken)
    if reuse is not None and workspace_taken.get(reuse.casefold()) == "design":
        taken.discard(reuse.casefold())
    return taken


_HELD_BY = {
    "listing": "{} is already a listing.",
    "design": "{} is already a design in designs/.",
    "row": "{} is already used by another design in this batch.",
    "batch": "{} is already a listing in this batch.",
}


def _typed_problem(name: str, holder: str | None) -> str | None:
    if not name:
        return "Type a name for this listing."
    if slugify(name) != name:
        return f"{name} can only use lowercase letters, digits and hyphens."
    return _HELD_BY[holder].format(name) if holder is not None else None


@dataclass(frozen=True)
class _RowName:
    name: str
    state: RowState = "ready"
    message: str | None = None
    suggestion: str | None = None
    note: str | None = None


def _with_note(note: str | None, addition: str) -> str:
    return f"{note}; {addition}" if note else addition


@dataclass
class _NameAllocation:
    workspace_taken: dict[str, str]
    typed: dict[str, str]
    reused: dict[str, str]
    in_batch: dict[str, str] = field(default_factory=dict)
    """The target batch's live rows' listing names, by their bytes' sha256."""
    allocated: set[str] = field(default_factory=set)

    def review(self, row: StagingRow) -> RowReview:
        note = (
            f"{len(row.sources)} identical files, staged once: {', '.join(row.sources)}"
            if len(row.sources) > 1
            else None
        )
        if row.error is not None:
            return _row_review(row, _RowName(row.base, "invalid", row.error), None, None)
        held = self.in_batch.get(row.sha256)
        if held is not None:
            message = f"Already in this batch as {held}."
            return _row_review(row, _RowName(row.base, "invalid", message), note, None, held)
        reuse = self.reused.get(row.sha256)
        if reuse is not None:
            note = _with_note(
                note, f"Same image as designs/{reuse}.png. The listing reuses that file"
            )
        taken = taken_for(self.workspace_taken, reuse)
        claimed = taken | set(self.typed)
        if row.typed:
            named = self._typed(row, taken, claimed)
        elif not row.base:
            named = _RowName(
                row.base,
                "name",
                "The file name has no letters or digits. Type a name for this listing.",
            )
        else:
            named = self._generated(row, claimed)
        if named.note is not None:
            note = _with_note(note, named.note)
        return _row_review(row, named, note, reuse)

    def _typed(self, row: StagingRow, taken: set[str], claimed: set[str]) -> _RowName:
        folded = row.base.casefold()
        holder = (self.workspace_taken.get(folded) if folded in taken else None) or (
            "row" if self.typed.get(folded) != row.id else None
        )
        message = _typed_problem(row.base, holder)
        suggestion = None
        if message and slugify(row.base):
            suggestion = allocate(slugify(row.base), claimed | self.allocated)
        self.allocated.add(folded)
        return _RowName(row.base, "name" if message else "ready", message, suggestion)

    def _generated(self, row: StagingRow, claimed: set[str]) -> _RowName:
        name = allocate(row.base, claimed | self.allocated)
        self.allocated.add(name.casefold())
        if name == row.base:
            return _RowName(name)
        if self.workspace_taken.get(row.base.casefold()) == "batch":
            return _RowName(
                name, note=f"Taken by a listing in this batch; it will be saved as {name}"
            )
        return _RowName(
            name, note=f"{row.base} is taken, so {name.removeprefix(row.base)} was added"
        )


def _row_review(
    row: StagingRow,
    named: _RowName,
    note: str | None,
    reuse: str | None,
    in_batch: str | None = None,
) -> RowReview:
    return RowReview(
        id=row.id,
        sources=row.sources,
        name=named.name,
        typed=row.typed,
        state=named.state,
        message=named.message,
        note=note,
        suggestion=named.suggestion,
        reuse=reuse,
        in_batch=in_batch,
    )


def review(workspace: Workspace, session: StagingSession) -> StagingReview:
    """For an add, the target batch's rows count: their names are taken, and a row with a live
    row's bytes is flagged rather than created."""
    live = _live_rows(workspace, session.batch)
    workspace_taken = workspace_names(workspace) | {row.name.casefold(): "batch" for row in live}
    valid = [row for row in session.rows if row.error is None]
    typed: dict[str, str] = {}
    for row in valid:
        if row.typed and row.base:
            typed.setdefault(row.base.casefold(), row.id)
    reused = designs_by_content(
        workspace,
        {
            row.sha256: workspace.staging_upload_file(session.id, row.sha256).stat().st_size
            for row in valid
        },
    )
    names = _NameAllocation(workspace_taken, typed, reused, {row.sha256: row.name for row in live})
    reviews = [names.review(row) for row in session.rows]
    return StagingReview(session=session, rows=reviews)


def _live_rows(workspace: Workspace, batch_id: str | None) -> list[BatchRow]:
    batch = BatchStore(workspace).load(batch_id) if batch_id is not None else None
    return [row for row in batch.rows if not row.deleted] if batch is not None else []


def upload_path(workspace: Workspace, session: StagingSession, row: str) -> Path:
    for candidate in session.rows:
        if candidate.id == row:
            return workspace.staging_upload_file(session.id, candidate.sha256)
    raise KeyError(row)
