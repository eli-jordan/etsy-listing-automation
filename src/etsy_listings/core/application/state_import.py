"""Automatic idempotent startup import of legacy ``.state/`` JSON/JSONL records into
``.state/state.db`` (ADR-0078, P6).

A file is archived only once every complete record in it is in ``state.db``. One that is not (it
won't parse, or ``state.db`` already holds newer rows) stays where it was, and every start logs it.
A file or folder that can't be read at all aborts the import, so the next start tries again.
"""

from __future__ import annotations

import json
import logging
import sqlite3
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Final

from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.ai.proposals import SCHEMA as PROPOSAL_SCHEMA
from etsy_listings.core.ai.proposals import ProposalRecord
from etsy_listings.core.batches.records import SCHEMA as BATCH_SCHEMA
from etsy_listings.core.batches.records import Batch, batch_status
from etsy_listings.core.clock import utc_now
from etsy_listings.core.conversations.model import ENTRY, Message, Sent
from etsy_listings.core.market import snapshot as market_snapshot
from etsy_listings.core.orders.model import SCHEMA as ORDER_SCHEMA
from etsy_listings.core.orders.model import Event, Order
from etsy_listings.core.push.devices import DEVICES_FILE, Device
from etsy_listings.core.push.keys import KEY_FILE
from etsy_listings.core.push.notifier import STATE_FILE as NOTIFIED_FILE
from etsy_listings.core.push.notifier import NotifiedState
from etsy_listings.core.workspace import jsonl
from etsy_listings.core.workspace.atomic import read_bytes_retrying, retrying
from etsy_listings.core.workspace.sqlite import (
    KV_EXTENSION_HEALTH,
    KV_FOLLOW_UPS_SYNC,
    KV_INTAKE_HEALTH,
    KV_RECEIPTS_SYNC,
    KV_SCHEDULE,
    KV_SEND_WATCH,
    state_db,
)
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

META_LEGACY_IMPORTED: Final = "legacy_imported"
META_ARCHIVE_PENDING: Final = "legacy_archive_pending"
"""Committed with the rows and removed once every file has moved, so a start after a crash part
way through the moves finishes them."""
META_KEPT: Final = "legacy_import_kept"
"""The files left in place and why, by path under ``.state/``."""
BUSY_WAIT_SECONDS: Final = 60.0
"""How long a second process waits for the first one's import, past SQLite's own timeout."""
_BACKUP_REWRITES_FILE = "backup-rewrites.json"
_DEVICE_LIST = TypeAdapter(list[Device])
_ALREADY_STORED: Final = "state.db already holds newer rows for it"


@dataclass(frozen=True)
class StateImportResult:
    """Outcome of :func:`ensure_state_imported`."""

    imported: bool
    backup_dir: Path | None = None
    files_archived: int = 0
    kept: tuple[str, ...] = ()
    """The legacy files not wholly imported, left in place, by path under ``.state/``."""


@dataclass(frozen=True)
class _LegacyFiles:
    orders: tuple[tuple[int, Path | None, Path | None], ...]
    conversations: tuple[tuple[int, Path], ...]
    batches: tuple[Path, ...]
    proposals: tuple[Path, ...]
    push_vapid: Path | None
    push_devices: Path | None
    push_notified: Path | None
    kv: tuple[tuple[str, Path], ...]
    retired: tuple[Path, ...]

    def all_paths(self) -> list[Path]:
        order_files = [path for _, *files in self.orders for path in files]
        push_files = [self.push_vapid, self.push_devices, self.push_notified]
        return [
            *(path for path in (*order_files, *push_files) if path is not None),
            *(path for _, path in (*self.conversations, *self.kv)),
            *self.batches,
            *self.proposals,
            *self.retired,
        ]


@dataclass
class _Import:
    """One import transaction: its connection, its time and the files it couldn't wholly store."""

    conn: sqlite3.Connection
    at: str
    kept: dict[Path, str] = field(default_factory=dict)

    def keep(self, path: Path, reason: object) -> None:
        self.kept[path] = str(reason)

    def has(self, table: str, column: str, key: object) -> bool:
        query = f"SELECT 1 FROM {table} WHERE {column} = ? LIMIT 1"
        return self.conn.execute(query, (key,)).fetchone() is not None

    def insert(self, path: Path, sql: str, rows: Sequence[tuple[Any, ...]]) -> None:
        """Every row stored, or ``path`` is kept."""
        before = self.conn.total_changes
        self.conn.executemany(sql, rows)
        stored = self.conn.total_changes - before
        if stored != len(rows):
            self.keep(path, f"{_ALREADY_STORED} ({stored} of {len(rows)} stored)")


def ensure_state_imported(
    workspace: Workspace,
    *,
    clock: Callable[[], datetime] = utc_now,
) -> StateImportResult:
    """Import legacy ``.state/`` JSON/JSONL records into ``state.db`` once, transactionally, then
    archive the imported files under ``.state/legacy-backup/<UTC-timestamp>/`` (ADR-0078). Safe
    to call from several processes at once: one imports and the others wait for it."""
    deadline = time.monotonic() + BUSY_WAIT_SECONDS
    while True:
        try:
            imported = _import_once(workspace, clock)
            break
        except sqlite3.OperationalError as exc:
            if not _is_busy(exc) or time.monotonic() >= deadline:
                raise
    _adopt_market_snapshots(workspace)
    meta = _read_meta(workspace)
    backup_dir, archived = _finish_archive(workspace, meta.get(META_ARCHIVE_PENDING))
    kept: dict[str, str] = json.loads(meta.get(META_KEPT, "{}"))
    for relative, reason in kept.items():
        logger.error(
            "legacy .state/%s was not wholly imported, left in place: %s", relative, reason
        )
    if imported:
        logger.info("imported legacy .state; archived %d file(s) in %s", archived, backup_dir)
    return StateImportResult(imported, backup_dir, archived, tuple(kept))


def _adopt_market_snapshots(workspace: Workspace) -> None:
    """Research evidence, not a record, so failing to keep it never stops a start."""
    try:
        market_snapshot.adopt_files(workspace)
    except (OSError, sqlite3.Error) as exc:
        logger.warning("saved market research can't be kept yet: %s", exc)


def _is_busy(exc: sqlite3.OperationalError) -> bool:
    return (getattr(exc, "sqlite_errorcode", 0) & 0xFF) == sqlite3.SQLITE_BUSY


def _import_once(workspace: Workspace, clock: Callable[[], datetime]) -> bool:
    if META_LEGACY_IMPORTED in _read_meta(workspace):
        return False
    with state_db(workspace).write() as conn:
        # Another process may have imported while this one waited for the write lock.
        done = conn.execute("SELECT 1 FROM meta WHERE key = ?", (META_LEGACY_IMPORTED,)).fetchone()
        if done is not None:
            return False
        legacy = _discover_legacy_files(workspace)
        paths = legacy.all_paths()
        if not paths:
            _set_meta(conn, META_LEGACY_IMPORTED, "1")
            return False
        now = clock()
        run = _Import(conn, now.isoformat())
        _import_all(run, legacy)
        _set_meta(conn, META_LEGACY_IMPORTED, run.at)
        _record_files(workspace, run, paths, now)
    return True


def _record_files(workspace: Workspace, run: _Import, paths: list[Path], now: datetime) -> None:
    """Which files to archive and which stay, committed with the rows they describe."""
    root = workspace.state_dir()
    if run.kept:
        kept = {path.relative_to(root).as_posix(): why for path, why in run.kept.items()}
        _set_meta(run.conn, META_KEPT, json.dumps(kept))
    archive = [path.relative_to(root).as_posix() for path in paths if path not in run.kept]
    if archive:
        stamp = now.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
        folder = _unique_backup_dir(workspace.legacy_backup_dir(), stamp).name
        _set_meta(run.conn, META_ARCHIVE_PENDING, json.dumps({"folder": folder, "files": archive}))


def _finish_archive(workspace: Workspace, pending: str | None) -> tuple[Path | None, int]:
    """Moves what an import committed and has not moved yet. The rows are safe by now, so a file
    that won't move waits for the next start instead of stopping this one."""
    if pending is None:
        return None, 0
    plan = json.loads(pending)
    folder = workspace.legacy_backup_dir() / plan["folder"]
    moved, left = 0, 0
    for relative in plan["files"]:
        try:
            moved += _archive(workspace.state_dir() / relative, folder / relative)
        except OSError as exc:
            left += 1
            logger.warning("legacy .state/%s: can't archive it yet: %s", relative, exc)
    if not left:
        with state_db(workspace).write() as conn:
            conn.execute("DELETE FROM meta WHERE key = ?", (META_ARCHIVE_PENDING,))
    return folder, moved


def _archive(source: Path, destination: Path) -> bool:
    destination.parent.mkdir(parents=True, exist_ok=True)
    try:
        retrying(lambda: source.replace(destination))
    except FileNotFoundError:
        return False  # An earlier start or another process moved it.
    return True


def _read_meta(workspace: Workspace) -> dict[str, str]:
    with state_db(workspace).read() as conn:
        rows = conn.execute("SELECT key, value FROM meta").fetchall()
    return {str(key): str(value) for key, value in rows}


def _set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def _if_file(path: Path) -> Path | None:
    return path if path.is_file() else None


def _scan(directory: Path) -> list[Path]:
    """``directory``'s entries by name; none when it is missing. Any other failure raises:
    ``Workspace``'s listings answer it with none, which here would mark records as imported."""
    try:
        return sorted(retrying(lambda: list(directory.iterdir())))
    except FileNotFoundError:
        return []


def _files(directory: Path, suffix: str) -> list[Path]:
    return [p for p in _scan(directory) if p.suffix.lower() == suffix and p.is_file()]


def _discover_orders(workspace: Workspace) -> tuple[tuple[int, Path | None, Path | None], ...]:
    found: list[tuple[int, Path | None, Path | None]] = []
    folders = _scan(workspace.orders_dir())
    for receipt in sorted(int(f.name) for f in folders if f.name.isdigit() and f.is_dir()):
        order_file = _if_file(workspace.order_file(receipt))
        events_file = _if_file(workspace.order_events_file(receipt))
        if order_file is not None or events_file is not None:
            found.append((receipt, order_file, events_file))
    return tuple(found)


def _discover_conversations(workspace: Workspace) -> tuple[tuple[int, Path], ...]:
    files = _files(workspace.conversations_dir(), ".jsonl")
    return tuple(sorted((int(path.stem), path) for path in files if path.stem.isdigit()))


def _discover_kv(workspace: Workspace) -> tuple[tuple[str, Path], ...]:
    candidates = (
        (KV_SCHEDULE, workspace.schedule_file()),
        (KV_RECEIPTS_SYNC, workspace.receipts_file()),
        (KV_INTAKE_HEALTH, workspace.intake_health_file()),
        (KV_FOLLOW_UPS_SYNC, workspace.follow_ups_sync_file()),
        (KV_EXTENSION_HEALTH, workspace.extension_health_file()),
        (KV_SEND_WATCH, workspace.send_watch_file()),
    )
    return tuple((key, path) for key, path in candidates if path.is_file())


def _discover_legacy_files(workspace: Workspace) -> _LegacyFiles:
    push_dir = workspace.push_dir()
    rewrites = _if_file(workspace.state_dir() / _BACKUP_REWRITES_FILE)
    return _LegacyFiles(
        orders=_discover_orders(workspace),
        conversations=_discover_conversations(workspace),
        batches=tuple(_files(workspace.batches_dir(), ".json")),
        proposals=tuple(_files(workspace.proposals_dir(), ".json")),
        push_vapid=_if_file(push_dir / KEY_FILE),
        push_devices=_if_file(push_dir / DEVICES_FILE),
        push_notified=_if_file(push_dir / NOTIFIED_FILE),
        kv=_discover_kv(workspace),
        retired=(rewrites,) if rewrites is not None else (),
    )


def _import_all(run: _Import, legacy: _LegacyFiles) -> None:
    for receipt, order_file, events_file in legacy.orders:
        _import_order(run, receipt, order_file, events_file)
    for receipt, path in legacy.conversations:
        _import_conversation(run, receipt, path)
    for path in legacy.batches:
        _import_batch(run, path)
    for path in legacy.proposals:
        _import_proposal(run, path)
    _import_push(run, legacy)
    for key, path in legacy.kv:
        _import_kv(run, key, path)


def _import_push(run: _Import, legacy: _LegacyFiles) -> None:
    if legacy.push_vapid is not None:
        _import_push_key(run, legacy.push_vapid)
    if legacy.push_devices is not None:
        _import_push_devices(run, legacy.push_devices)
    if legacy.push_notified is not None:
        _import_push_notified(run, legacy.push_notified)


def _import_order(
    run: _Import, receipt: int, order_file: Path | None, events_file: Path | None
) -> None:
    """An order and its events together: the events of one that wasn't stored are kept with it."""
    problem = _store_order(run, receipt, order_file)
    if problem is not None and order_file is not None:
        run.keep(order_file, problem)
    if events_file is None:
        return
    if problem is not None:
        run.keep(events_file, f"its order was not imported: {problem}")
        return
    events = _parse_lines(run, events_file, Event.model_validate_json)
    run.insert(
        events_file,
        "INSERT OR IGNORE INTO order_events (receipt, seq, at, payload_json) VALUES (?, ?, ?, ?)",
        [
            (receipt, seq, event.at.isoformat(), event.model_dump_json())
            for seq, event in enumerate(events, start=1)
        ],
    )


def _store_order(run: _Import, receipt: int, path: Path | None) -> str | None:
    """Why the order wasn't stored, or ``None`` once it is."""
    if path is None:
        return "it has no order.json"
    if run.has("orders", "receipt", receipt):
        return _ALREADY_STORED
    try:
        raw = json.loads(read_bytes_retrying(path))
        if not isinstance(raw, dict) or raw.get("schema") != ORDER_SCHEMA:
            return "unexpected schema"
        order = Order.model_validate(raw)
    except ValueError as exc:
        return str(exc)
    if order.receipt != receipt:
        return f"it is receipt {order.receipt}'s order"
    run.conn.execute(
        "INSERT INTO orders (receipt, has_custom, updated_at, payload_json) VALUES (?, ?, ?, ?)",
        (receipt, int(order.custom is not None), run.at, order.model_dump_json(by_alias=True)),
    )
    return None


def _parse_lines[T](run: _Import, path: Path, parse: Callable[[bytes], T]) -> list[T]:
    """The file's readable records. A complete line that won't parse keeps the file; a torn last
    line never held a whole record and is skipped, as the stores did."""
    parsed: list[T] = []
    bad: list[str] = []
    lines = jsonl.read_lines(path)
    for number, line in enumerate(lines, start=1):
        try:
            parsed.append(parse(line))
        except ValueError as exc:
            bad.append(f"record {number}: {exc}")
    if bad:
        run.keep(path, f"{len(bad)} of {len(lines)} records unreadable; {bad[0]}")
    return parsed


def _import_conversation(run: _Import, receipt: int, path: Path) -> None:
    if run.has("conversations", "receipt", receipt):
        run.keep(path, _ALREADY_STORED)
        return
    entries = _parse_lines(run, path, ENTRY.validate_json)
    run.insert(
        path,
        "INSERT OR IGNORE INTO conversations "
        "(receipt, seq, entry_kind, message_id, payload_json) VALUES (?, ?, ?, ?, ?)",
        [
            (
                receipt,
                seq,
                entry.type,
                entry.message_id if isinstance(entry, Message | Sent) else None,
                ENTRY.dump_json(entry, by_alias=True).decode("utf-8"),
            )
            for seq, entry in enumerate(entries, start=1)
        ],
    )


def _import_batch(run: _Import, path: Path) -> None:
    try:
        batch = Batch.model_validate_json(read_bytes_retrying(path))
    except ValidationError as exc:
        run.keep(path, exc)
        return
    if batch.schema_version != BATCH_SCHEMA or batch.id != path.stem:
        run.keep(path, f"unexpected schema {batch.schema_version} or id {batch.id}")
        return
    if run.has("batches", "id", batch.id):
        run.keep(path, _ALREADY_STORED)
        return
    meta = json.dumps(batch.model_dump(mode="json", by_alias=True, exclude={"rows"}))
    run.conn.execute(
        "INSERT INTO batches (id, created_at, label, status, payload_json) VALUES (?, ?, ?, ?, ?)",
        (batch.id, batch.created_at.isoformat(), batch.label, batch_status(batch.rows), meta),
    )
    run.insert(
        path,
        "INSERT OR IGNORE INTO batch_rows "
        "(batch_id, row_id, position, listing_name, payload_json) VALUES (?, ?, ?, ?, ?)",
        [
            (batch.id, row.id, position, row.name, row.model_dump_json())
            for position, row in enumerate(batch.rows)
        ],
    )


def _import_proposal(run: _Import, path: Path) -> None:
    try:
        record = ProposalRecord.model_validate_json(read_bytes_retrying(path))
    except ValidationError as exc:
        run.keep(path, exc)
        return
    if (
        record.schema_version != PROPOSAL_SCHEMA
        or record.listing.casefold() != path.stem.casefold()
    ):
        run.keep(path, f"unexpected schema {record.schema_version} or listing {record.listing}")
        return
    run.insert(
        path,
        "INSERT OR IGNORE INTO proposals (listing_name, updated_at, payload_json) VALUES (?, ?, ?)",
        [(record.listing, run.at, record.model_dump_json(by_alias=True))],
    )


def _import_push_key(run: _Import, path: Path) -> None:
    parsed = _json_object(run, path)
    if parsed is None:
        return
    private_key = parsed.get("private_key")
    if not isinstance(private_key, str) or not private_key:
        run.keep(path, "it has no private_key")
        return
    run.insert(
        path,
        "INSERT OR IGNORE INTO push_keys (id, payload_json) VALUES (1, ?)",
        [(json.dumps({"private_key": private_key}),)],
    )


def _import_push_devices(run: _Import, path: Path) -> None:
    try:
        devices = _DEVICE_LIST.validate_json(read_bytes_retrying(path))
    except ValidationError as exc:
        run.keep(path, exc)
        return
    run.insert(
        path,
        "INSERT OR IGNORE INTO push_devices (id, endpoint, payload_json) VALUES (?, ?, ?)",
        [(device.id, device.subscription.endpoint, device.model_dump_json()) for device in devices],
    )


def _import_push_notified(run: _Import, path: Path) -> None:
    try:
        state = NotifiedState.model_validate_json(read_bytes_retrying(path))
    except ValidationError as exc:
        run.keep(path, exc)
        return
    run.insert(
        path,
        "INSERT OR IGNORE INTO push_notified (id, payload_json) VALUES (1, ?)",
        [(state.model_dump_json(),)],
    )


def _import_kv(run: _Import, key: str, path: Path) -> None:
    parsed = _json_object(run, path)
    if parsed is None:
        return
    run.insert(
        path,
        "INSERT OR IGNORE INTO kv_state (key, updated_at, payload_json) VALUES (?, ?, ?)",
        [(key, run.at, json.dumps(parsed))],
    )


def _json_object(run: _Import, path: Path) -> dict[str, Any] | None:
    try:
        parsed = json.loads(read_bytes_retrying(path))
    except ValueError as exc:
        run.keep(path, exc)
        return None
    if not isinstance(parsed, dict):
        run.keep(path, "it is not a JSON object")
        return None
    return parsed


def _unique_backup_dir(base: Path, stamp: str) -> Path:
    candidate = base / stamp
    suffix = 1
    while candidate.exists():
        suffix += 1
        candidate = base / f"{stamp}-{suffix}"
    return candidate
