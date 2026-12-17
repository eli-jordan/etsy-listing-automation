"""SQLite-backed listing index persistence and serialization in ``.cache/cache.db`` (ADR-0078)."""

from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Collection, Sequence
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ValidationError

from etsy_listings.core.application.design_backdrops import Backdrop
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import Severity, Tab
from etsy_listings.core.config.media import MediaEntry
from etsy_listings.core.engine.status import ListingGesture, ListingStatus
from etsy_listings.core.workspace.file_version import TreeVersion
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace

INDEX_SCHEMA = 1
FileStamp = tuple[int | str, ...] | None
FileDep = tuple[Path, FileStamp]
DirDep = tuple[Path, TreeVersion | None]

_SELECT_ROWS = (
    "SELECT listing_name, facts_key, etsy_state, row_json, lead_picture_json FROM listing_index"
)
_SELECT_DEPS = "SELECT listing_name, dep_kind, dep_path, stamp_json FROM listing_index_deps"
_SELECT_ONE_ROW = (
    "SELECT listing_name, facts_key, etsy_state, row_json, lead_picture_json "
    "FROM listing_index WHERE listing_name = ?"
)
_SELECT_ONE_DEPS = (
    "SELECT dep_kind, dep_path, stamp_json FROM listing_index_deps WHERE listing_name = ?"
)


class SerializedIssue(BaseModel):
    severity: Severity
    tab: Tab
    where: str
    message: str


class SerializedRow(BaseModel):
    name: str
    listing: Listing | None
    status: ListingStatus
    issues: list[SerializedIssue]
    gestures: tuple[ListingGesture, ...]
    etsy_listing_id: int | None
    printify_product_id: str | None
    design_backdrop: Backdrop | None = None
    design_version: str | None = None


class SerializedPictureVersions(BaseModel):
    scene: str
    layered: str | None = None


class SerializedLeadPicture(BaseModel):
    entry: MediaEntry
    versions: SerializedPictureVersions | None = None


@dataclass(frozen=True)
class PersistedIndexEntry:
    listing_name: str
    facts_key: str
    etsy_state: str | None
    row_json: str
    lead_picture_json: str | None
    file_deps: tuple[FileDep, ...]
    dir_deps: tuple[DirDep, ...]

    def file_stamp_for(self, path: Path) -> tuple[bool, FileStamp]:
        target = str(path).casefold()
        for dep_path, stamp in self.file_deps:
            if str(dep_path).casefold() == target:
                return True, stamp
        return False, None


@dataclass(frozen=True)
class IndexWrite:
    listing_name: str
    facts_key: str
    etsy_state: str | None
    row_json: str
    lead_picture_json: str | None
    file_deps: tuple[FileDep, ...]
    dir_deps: tuple[DirDep, ...]


@dataclass(frozen=True)
class IndexChanges:
    writes: Sequence[IndexWrite] = ()
    backdrop_updates: Sequence[tuple[str, str]] = ()
    prune_names: Collection[str] = ()

    @property
    def empty(self) -> bool:
        return not (self.writes or self.backdrop_updates or self.prune_names)


def decode_row(raw: str, *, currency: str) -> SerializedRow | None:
    if not raw:
        return None
    try:
        return SerializedRow.model_validate_json(raw, context={"currency": currency})
    except (ValidationError, ValueError):
        return None


def decode_lead_picture(raw: str | None) -> tuple[bool, SerializedLeadPicture | None]:
    if raw is None:
        return True, None
    try:
        return True, SerializedLeadPicture.model_validate_json(raw)
    except (ValidationError, ValueError):
        return False, None


def _encode_file_stamp(stamp: FileStamp) -> str:
    return json.dumps(
        list(stamp) if stamp is not None else None, separators=(",", ":"), ensure_ascii=False
    )


def _encode_dir_stamp(version: TreeVersion | None) -> str:
    payload = [list(item) for item in version] if version is not None else None
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False)


def _is_stamp_atom(value: object) -> bool:
    return isinstance(value, str) or (isinstance(value, int) and not isinstance(value, bool))


def _decode_file_stamp(raw: str) -> tuple[bool, FileStamp]:
    try:
        parsed = json.loads(raw)
    except ValueError:
        return False, None
    if parsed is None:
        return True, None
    if not isinstance(parsed, list) or not all(_is_stamp_atom(item) for item in parsed):
        return False, None
    return True, tuple(parsed)


def _is_tree_entry(item: object) -> bool:
    if not isinstance(item, list) or len(item) != 3:  # noqa: PLR2004 -- (path, size, mtime_ns)
        return False
    return (
        isinstance(item[0], str)
        and isinstance(item[1], int)
        and not isinstance(item[1], bool)
        and isinstance(item[2], int)
        and not isinstance(item[2], bool)
    )


def _decode_dir_stamp(raw: str) -> tuple[bool, TreeVersion | None]:
    try:
        parsed = json.loads(raw)
    except ValueError:
        return False, None
    if parsed is None:
        return True, None
    if not isinstance(parsed, list) or not all(_is_tree_entry(item) for item in parsed):
        return False, None
    return True, tuple((item[0], item[1], item[2]) for item in parsed)


def _append_dep_row(row: tuple[Any, ...], files: list[FileDep], dirs: list[DirDep]) -> bool:
    dep_kind, dep_path, stamp_json = row
    if dep_kind == "file":
        ok, stamp = _decode_file_stamp(str(stamp_json))
        if not ok:
            return False
        files.append((Path(str(dep_path)), stamp))
        return True
    if dep_kind == "dir":
        ok_dir, version = _decode_dir_stamp(str(stamp_json))
        if not ok_dir:
            return False
        dirs.append((Path(str(dep_path)), version))
        return True
    return False


def _decode_dep_rows(
    rows: Sequence[tuple[Any, ...]],
) -> tuple[tuple[FileDep, ...], tuple[DirDep, ...]] | None:
    files: list[FileDep] = []
    dirs: list[DirDep] = []
    for row in rows:
        if not _append_dep_row(row, files, dirs):
            return None
    return tuple(files), tuple(dirs)


def _build_entry(
    row: tuple[Any, ...], dep_rows: Sequence[tuple[Any, ...]]
) -> PersistedIndexEntry | None:
    decoded = _decode_dep_rows(dep_rows)
    if decoded is None:
        return None
    file_deps, dir_deps = decoded
    name, facts_key, etsy_state, row_json, lead_picture_json = row
    return PersistedIndexEntry(
        listing_name=str(name),
        facts_key=str(facts_key),
        etsy_state=str(etsy_state) if etsy_state is not None else None,
        row_json=str(row_json),
        lead_picture_json=str(lead_picture_json) if lead_picture_json is not None else None,
        file_deps=file_deps,
        dir_deps=dir_deps,
    )


def load_all(workspace: Workspace) -> dict[str, PersistedIndexEntry]:
    """Bulk-load all persisted listing rows and dependency stamps in two queries."""

    def query(conn: sqlite3.Connection) -> tuple[list[tuple[Any, ...]], list[tuple[Any, ...]]]:
        return (
            conn.execute(_SELECT_ROWS).fetchall(),
            conn.execute(_SELECT_DEPS).fetchall(),
        )

    with suppress(OSError, sqlite3.Error):
        raw_rows, raw_deps = cache_db(workspace).read_with_recovery(query)
        grouped: dict[str, list[tuple[Any, ...]]] = {}
        for listing_name, dep_kind, dep_path, stamp_json in raw_deps:
            grouped.setdefault(str(listing_name), []).append((dep_kind, dep_path, stamp_json))
        entries: dict[str, PersistedIndexEntry] = {}
        for row in raw_rows:
            entry = _build_entry(row, grouped.get(str(row[0]), ()))
            if entry is not None:
                entries[entry.listing_name] = entry
        return entries
    return {}


def load_one(workspace: Workspace, name: str) -> PersistedIndexEntry | None:
    """Load one listing's index row and dependency stamps."""

    def query(conn: sqlite3.Connection) -> tuple[tuple[Any, ...] | None, list[tuple[Any, ...]]]:
        row = conn.execute(_SELECT_ONE_ROW, (name,)).fetchone()
        if row is None:
            return None, []
        return row, conn.execute(_SELECT_ONE_DEPS, (name,)).fetchall()

    with suppress(OSError, sqlite3.Error):
        raw_row, raw_deps = cache_db(workspace).read_with_recovery(query)
        if raw_row is None:
            return None
        return _build_entry(raw_row, raw_deps)
    return None


def _dep_tuples(entry: IndexWrite) -> list[tuple[str, str, str, str]]:
    rows = [
        (entry.listing_name, "file", str(path), _encode_file_stamp(stamp))
        for path, stamp in entry.file_deps
    ]
    rows.extend(
        (entry.listing_name, "dir", str(path), _encode_dir_stamp(version))
        for path, version in entry.dir_deps
    )
    return rows


def _write_entry(conn: sqlite3.Connection, entry: IndexWrite, now: float) -> None:
    conn.execute(
        "INSERT OR REPLACE INTO listing_index "
        "(listing_name, facts_key, etsy_state, row_json, lead_picture_json, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (
            entry.listing_name,
            entry.facts_key,
            entry.etsy_state,
            entry.row_json,
            entry.lead_picture_json,
            now,
        ),
    )
    conn.execute("DELETE FROM listing_index_deps WHERE listing_name = ?", (entry.listing_name,))
    deps = _dep_tuples(entry)
    if deps:
        conn.executemany(
            "INSERT INTO listing_index_deps "
            "(listing_name, dep_kind, dep_path, stamp_json) VALUES (?, ?, ?, ?)",
            deps,
        )


def _apply_changes(conn: sqlite3.Connection, changes: IndexChanges, now: float) -> None:
    for entry in changes.writes:
        _write_entry(conn, entry, now)
    for name, row_json in changes.backdrop_updates:
        conn.execute(
            "UPDATE listing_index SET row_json = ?, updated_at = ? WHERE listing_name = ?",
            (row_json, now, name),
        )
    if changes.prune_names:
        conn.executemany(
            "DELETE FROM listing_index WHERE listing_name = ?",
            [(name,) for name in changes.prune_names],
        )


def save_batch(workspace: Workspace, changes: IndexChanges) -> None:
    """Persist new/updated listing rows, backdrop refreshes and orphan deletions in one tx."""
    if changes.empty or not workspace.root.is_dir():
        return
    now = time.time()
    with suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(lambda conn: _apply_changes(conn, changes, now))
