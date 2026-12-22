"""Shared SQLite connection, migration, backup and handle-teardown layer (ADR-0078).

Connections are thread-local and tracked under a module lock so Windows teardown can close
every open handle before ``remove_tree`` or pytest ``tmp_path`` cleanup unlinks the files."""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
import threading
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal, TypeVar

from etsy_listings.core.workspace import layout

if TYPE_CHECKING:
    from etsy_listings.core.workspace.workspace import Workspace

MigrationFn = Callable[[sqlite3.Connection], None]
Migration = tuple[int, MigrationFn]
SyncMode = Literal["OFF", "FULL"]
_T = TypeVar("_T")

BUSY_TIMEOUT_MS = 5000
_SIDECAR_SUFFIXES = ("-wal", "-shm")
# SQLite primary result codes: SQLITE_CORRUPT (11) and SQLITE_NOTADB (26).
_CORRUPT_RESULT_CODES = frozenset({11, 26})
_CORRUPT_MESSAGES = ("database disk image is malformed", "file is not a database")


@dataclass
class _Handle:
    conn: sqlite3.Connection
    path: Path
    identity: tuple[int, int] | None
    # Serializes queries on this thread's connection against cross-thread close_*_dbs teardown:
    # CPython's sqlite3.Connection segfaults if close() races an active execute() on another thread.
    lock: threading.RLock = field(default_factory=threading.RLock)
    closed: bool = False


_REGISTRY_LOCK = threading.Lock()
_CONNECTIONS: dict[tuple[int, str, str], _Handle] = {}
_MIGRATED: dict[tuple[str, str], tuple[int, tuple[int, int] | None]] = {}


def _path_key(path: Path) -> str:
    return str(path.resolve()).casefold()


def _file_identity(path: Path) -> tuple[int, int] | None:
    try:
        stat = path.stat()
    except OSError:
        return None
    return (stat.st_dev, stat.st_ino)


def _is_corrupt_error(exc: sqlite3.DatabaseError) -> bool:
    if isinstance(
        exc,
        sqlite3.IntegrityError
        | sqlite3.ProgrammingError
        | sqlite3.DataError
        | sqlite3.NotSupportedError,
    ):
        return False
    code = getattr(exc, "sqlite_errorcode", None)
    if isinstance(code, int) and (code & 0xFF) in _CORRUPT_RESULT_CODES:
        return True
    lowered = str(exc).lower()
    return any(marker in lowered for marker in _CORRUPT_MESSAGES)


def _sidecar_paths(path: Path) -> tuple[Path, ...]:
    return tuple(path.with_name(path.name + suffix) for suffix in _SIDECAR_SUFFIXES)


def _unlink_db_files(path: Path) -> None:
    for target in (path, *_sidecar_paths(path)):
        with suppress(OSError):
            target.unlink(missing_ok=True)


def _close_handles(handles: list[_Handle]) -> None:
    for handle in handles:
        with handle.lock:
            if handle.closed:
                continue
            handle.closed = True
            with suppress(sqlite3.Error):
                handle.conn.close()


def _pop_for_path_locked(path_key: str) -> list[_Handle]:
    keys = [key for key in _CONNECTIONS if key[1] == path_key]
    handles = [_CONNECTIONS.pop(key) for key in keys]
    for mkey in [key for key in _MIGRATED if key[0] == path_key]:
        _MIGRATED.pop(mkey, None)
    return handles


def _close_path(path: Path) -> None:
    key = _path_key(path)
    with _REGISTRY_LOCK:
        handles = _pop_for_path_locked(key)
    _close_handles(handles)


def close_workspace_dbs(root: Path) -> None:
    """Close every open SQLite handle under ``root`` so Windows can unlink the tree (P3)."""
    resolved = root.resolve()
    with _REGISTRY_LOCK:
        keys = [key for key, handle in _CONNECTIONS.items() if handle.path.is_relative_to(resolved)]
        handles = [_CONNECTIONS.pop(key) for key in keys]
        removed_paths = {key[1] for key in keys}
        for mkey in [key for key in _MIGRATED if key[0] in removed_paths]:
            _MIGRATED.pop(mkey, None)
    _close_handles(handles)


def close_all_dbs() -> None:
    """Close every tracked SQLite handle in this process (server shutdown and test teardown)."""
    with _REGISTRY_LOCK:
        handles = list(_CONNECTIONS.values())
        _CONNECTIONS.clear()
        _MIGRATED.clear()
    _close_handles(handles)


def _corrupt_state_error(path: Path) -> sqlite3.DatabaseError:
    return sqlite3.DatabaseError(
        f"Database {path} is corrupt; restore from backup with 'etsy-listings backup restore'."
    )


def promote_state_snapshot(db_path: Path, snapshot_path: Path) -> bool:
    """Atomically promote a restored ``state.snapshot.db`` into ``state.db`` when ``state.db`` is
    absent, clearing any stale WAL/SHM sidecars first (ADR-0078)."""
    with _REGISTRY_LOCK:
        if db_path.exists() or not snapshot_path.is_file():
            return False
        for sidecar in (*_sidecar_paths(db_path), *_sidecar_paths(snapshot_path)):
            with suppress(OSError):
                sidecar.unlink(missing_ok=True)
        try:
            snapshot_path.replace(db_path)
        except FileNotFoundError:
            if db_path.is_file():
                return False
            raise
        return True


def backup_sqlite(source: Path, dest: Path) -> None:
    """Snapshot ``source`` into ``dest`` via SQLite's online backup API, leaving no WAL sidecars."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(
        dir=dest.parent, prefix=f".{dest.name}.", suffix=".tmp"
    )
    os.close(descriptor)
    temp_path = Path(temporary)
    src_conn: sqlite3.Connection | None = None
    dst_conn: sqlite3.Connection | None = None
    try:
        src_conn = sqlite3.connect(str(source), timeout=BUSY_TIMEOUT_MS / 1000)
        src_conn.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
        dst_conn = sqlite3.connect(str(temp_path), timeout=BUSY_TIMEOUT_MS / 1000)
        src_conn.backup(dst_conn)
    except BaseException:
        _close_pair(dst_conn, src_conn)
        _unlink_db_files(temp_path)
        raise
    _close_pair(dst_conn, src_conn)
    temp_path.replace(dest)
    for sidecar in _sidecar_paths(dest):
        with suppress(OSError):
            sidecar.unlink(missing_ok=True)


def _close_pair(first: sqlite3.Connection | None, second: sqlite3.Connection | None) -> None:
    for conn in (first, second):
        if conn is not None:
            with suppress(sqlite3.Error):
                conn.close()


def _configure_connection(conn: sqlite3.Connection, synchronous: SyncMode) -> None:
    # Set busy_timeout before WAL activation so cross-process first-open waits cleanly.
    conn.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
    mode = conn.execute("PRAGMA journal_mode").fetchone()
    if mode is None or str(mode[0]).lower() != "wal":
        conn.execute("PRAGMA journal_mode = WAL")
    conn.execute(f"PRAGMA synchronous = {synchronous}")
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA temp_store = MEMORY")


def _apply_migrations(conn: sqlite3.Connection, migrations: tuple[Migration, ...]) -> None:
    if not migrations:
        return
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = int(conn.execute("PRAGMA user_version").fetchone()[0])
        for version, apply in migrations:
            if version > current:
                apply(conn)
                conn.execute(f"PRAGMA user_version = {version}")
                current = version
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            with suppress(sqlite3.Error):
                conn.execute("ROLLBACK")
        raise


class WorkspaceDb:
    """Thread-local SQLite access for one workspace database file."""

    def __init__(
        self,
        path: Path,
        *,
        role: str,
        synchronous: SyncMode,
        migrations: Sequence[Migration] = (),
        recover_on_corrupt: bool = False,
    ) -> None:
        self.path = path.resolve()
        self._path_key = _path_key(self.path)
        self._role = role
        self._synchronous = synchronous
        self._migrations = tuple(sorted(migrations, key=lambda item: item[0]))
        self._target_version = self._migrations[-1][0] if self._migrations else 0
        self._recover_on_corrupt = recover_on_corrupt

    @contextmanager
    def _acquire(self) -> Iterator[sqlite3.Connection]:
        while True:
            handle = self._handle()
            with handle.lock:
                if handle.closed:
                    continue
                yield handle.conn
                return

    @contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        try:
            with self._acquire() as conn:
                yield conn
        except sqlite3.DatabaseError as exc:
            self._handle_error(exc)
            raise

    @contextmanager
    def write(self) -> Iterator[sqlite3.Connection]:
        try:
            with self._acquire() as conn:
                conn.execute("BEGIN IMMEDIATE")
                try:
                    yield conn
                    conn.execute("COMMIT")
                except BaseException:
                    if conn.in_transaction:
                        with suppress(sqlite3.Error):
                            conn.execute("ROLLBACK")
                    raise
        except sqlite3.DatabaseError as exc:
            self._handle_error(exc)
            raise

    def read_with_recovery(self, action: Callable[[sqlite3.Connection], _T]) -> _T:
        """Run ``action`` inside ``read()``, recreating a recoverable DB once on mid-query
        corruption."""
        try:
            with self.read() as conn:
                return action(conn)
        except sqlite3.DatabaseError as exc:
            if not (self._recover_on_corrupt and _is_corrupt_error(exc)):
                raise
            with self.read() as conn:
                return action(conn)

    def write_with_recovery(self, action: Callable[[sqlite3.Connection], _T]) -> _T:
        """Run ``action`` inside ``write()``, recreating a recoverable DB once on mid-query
        corruption."""
        try:
            with self.write() as conn:
                return action(conn)
        except sqlite3.DatabaseError as exc:
            if not (self._recover_on_corrupt and _is_corrupt_error(exc)):
                raise
            with self.write() as conn:
                return action(conn)

    def _handle(self) -> _Handle:
        try:
            return self._open_or_reuse()
        except sqlite3.DatabaseError as exc:
            if not _is_corrupt_error(exc):
                raise
            if not self._recover_on_corrupt:
                raise _corrupt_state_error(self.path) from exc
            self._reset_corrupt_db()
            return self._open_or_reuse()

    def _handle_error(self, exc: sqlite3.DatabaseError) -> None:
        if not _is_corrupt_error(exc):
            return
        if self._recover_on_corrupt:
            self._reset_corrupt_db()
            return
        raise _corrupt_state_error(self.path) from exc

    def _reset_corrupt_db(self) -> None:
        _close_path(self.path)
        _unlink_db_files(self.path)

    def _open_or_reuse(self) -> _Handle:
        key = (threading.get_ident(), self._path_key, self._role)
        current_id = _file_identity(self.path)
        with _REGISTRY_LOCK:
            reused, stale = self._lookup_locked(key, current_id)
        if reused is not None:
            return reused
        if stale is not None:
            _close_handles([stale])
        return self._open_fresh(key)

    def _lookup_locked(
        self, key: tuple[int, str, str], current_id: tuple[int, int] | None
    ) -> tuple[_Handle | None, _Handle | None]:
        existing = _CONNECTIONS.get(key)
        if existing is None:
            return None, None
        if current_id is None or existing.identity != current_id:
            return None, _CONNECTIONS.pop(key)
        self._ensure_migrated_locked(existing.conn, current_id)
        return existing, None

    def _ensure_migrated_locked(
        self, conn: sqlite3.Connection, identity: tuple[int, int] | None
    ) -> tuple[int, int] | None:
        if not self._migrations:
            return identity
        if _MIGRATED.get((self._path_key, self._role)) == (self._target_version, identity):
            return identity
        _apply_migrations(conn, self._migrations)
        updated = _file_identity(self.path)
        _MIGRATED[(self._path_key, self._role)] = (self._target_version, updated)
        return updated

    def _prepare_open(self) -> None:
        return

    def _open_fresh(self, key: tuple[int, str, str]) -> _Handle:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._prepare_open()
        # check_same_thread=False lets teardown close idle handles from the main thread.
        conn = sqlite3.connect(
            str(self.path),
            timeout=BUSY_TIMEOUT_MS / 1000,
            isolation_level=None,
            check_same_thread=False,
        )
        try:
            with _REGISTRY_LOCK:
                _configure_connection(conn, self._synchronous)
                identity = _file_identity(self.path)
                identity = self._ensure_migrated_locked(conn, identity)
                handle = _Handle(conn=conn, path=self.path, identity=identity)
                _CONNECTIONS[key] = handle
        except BaseException:
            with suppress(sqlite3.Error):
                conn.close()
            raise
        return handle


_CACHE_V1_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS design_backdrops (
        path_key TEXT PRIMARY KEY,
        file_stamp TEXT NOT NULL,
        backdrop TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS template_swatches (
        path_key TEXT PRIMARY KEY,
        file_stamp TEXT NOT NULL,
        hex TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS pixel_digests (
        kind TEXT NOT NULL,
        path_key TEXT NOT NULL,
        file_stamp TEXT NOT NULL,
        digest TEXT NOT NULL,
        PRIMARY KEY (kind, path_key)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS fit_digests (
        fit_key TEXT PRIMARY KEY,
        fit_stamp TEXT NOT NULL,
        digest TEXT NOT NULL
    )
    """,
)


def _migrate_cache_v1(conn: sqlite3.Connection) -> None:
    for statement in _CACHE_V1_TABLES:
        conn.execute(statement)


_CACHE_V2_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS printify_catalog (
        cache_key TEXT PRIMARY KEY,
        fetched_at REAL NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS market_search (
        query_key TEXT PRIMARY KEY,
        fetched_at REAL NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS market_stats (
        listing_id INTEGER PRIMARY KEY,
        fetched_at REAL NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS market_snapshots (
        listing_name TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
)


def _migrate_cache_v2(conn: sqlite3.Connection) -> None:
    for statement in _CACHE_V2_TABLES:
        conn.execute(statement)


_CACHE_V3_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS listing_index (
        listing_name TEXT PRIMARY KEY,
        facts_key TEXT NOT NULL,
        etsy_state TEXT,
        row_json TEXT NOT NULL,
        lead_picture_json TEXT,
        updated_at REAL NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS listing_index_deps (
        listing_name TEXT NOT NULL REFERENCES listing_index(listing_name) ON DELETE CASCADE,
        dep_kind TEXT NOT NULL,
        dep_path TEXT NOT NULL,
        stamp_json TEXT NOT NULL,
        PRIMARY KEY (listing_name, dep_kind, dep_path)
    )
    """,
)


def _migrate_cache_v3(conn: sqlite3.Connection) -> None:
    for statement in _CACHE_V3_TABLES:
        conn.execute(statement)


def _migrate_cache_v4(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS etsy_states (
            listing_id INTEGER PRIMARY KEY,
            state TEXT,
            fetched_at REAL NOT NULL
        )
        """
    )


def _migrate_cache_v5(conn: sqlite3.Connection) -> None:
    """The shop's active listings' Etsy signals for the Pinterest shortlist (technical design,
    *Signals*): a listing missing from the table is not active."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS pinterest_signals (
            listing_id INTEGER PRIMARY KEY,
            created_at INTEGER,
            views INTEGER,
            favourites INTEGER,
            fetched_at INTEGER
        )
        """
    )


CACHE_MIGRATIONS: tuple[Migration, ...] = (
    (1, _migrate_cache_v1),
    (2, _migrate_cache_v2),
    (3, _migrate_cache_v3),
    (4, _migrate_cache_v4),
    (5, _migrate_cache_v5),
)


def cache_db_at(path: Path) -> WorkspaceDb:
    """Open a disposable cache database at ``path``."""
    return WorkspaceDb(
        path,
        role="cache",
        synchronous="OFF",
        migrations=CACHE_MIGRATIONS,
        recover_on_corrupt=True,
    )


def cache_db(workspace: Workspace) -> WorkspaceDb:
    """The workspace's disposable metadata and index cache database (`.cache/cache.db`)."""
    return cache_db_at(workspace.cache_db_file())


_STATE_V1_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
    """,
)


def _migrate_state_v1(conn: sqlite3.Connection) -> None:
    for statement in _STATE_V1_TABLES:
        conn.execute(statement)


_STATE_V2_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS kv_state (
        key TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS push_keys (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS push_devices (
        id TEXT PRIMARY KEY,
        endpoint TEXT NOT NULL UNIQUE,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS push_notified (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload_json TEXT NOT NULL
    )
    """,
)


def _migrate_state_v2(conn: sqlite3.Connection) -> None:
    for statement in _STATE_V2_TABLES:
        conn.execute(statement)


_STATE_V3_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS batches (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        label TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS batch_rows (
        batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
        row_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        listing_name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (batch_id, row_id)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_batch_rows_listing ON batch_rows(listing_name)",
    """
    CREATE TABLE IF NOT EXISTS proposals (
        listing_name TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
)


def _migrate_state_v3(conn: sqlite3.Connection) -> None:
    for statement in _STATE_V3_TABLES:
        conn.execute(statement)


_STATE_V4_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS orders (
        receipt INTEGER PRIMARY KEY,
        has_custom INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_orders_custom ON orders(has_custom) WHERE has_custom = 1",
    """
    CREATE TABLE IF NOT EXISTS order_events (
        receipt INTEGER NOT NULL REFERENCES orders(receipt) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (receipt, seq)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS conversations (
        receipt INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        entry_kind TEXT NOT NULL,
        message_id TEXT,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (receipt, seq)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_conversations_msg "
    "ON conversations(receipt, message_id) WHERE message_id IS NOT NULL",
)


def _migrate_state_v4(conn: sqlite3.Connection) -> None:
    for statement in _STATE_V4_TABLES:
        conn.execute(statement)


# Pinterest pin weeks (technical design, *Data model*). "Pin week", never "batch": the listing
# batches own ``batches`` and ``batch_rows`` (plan, P8).
_STATE_V5_TABLES: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS pinterest_weeks (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        thread_id TEXT,
        created_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS pinterest_pins (
        id TEXT PRIMARY KEY,
        week_id TEXT NOT NULL REFERENCES pinterest_weeks(id) ON DELETE CASCADE,
        slot_at TEXT,
        listing_name TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_pinterest_pins_week ON pinterest_pins(week_id)",
    "CREATE INDEX IF NOT EXISTS idx_pinterest_pins_listing_status "
    "ON pinterest_pins(listing_name, status)",
    """
    CREATE TABLE IF NOT EXISTS pinterest_boards (
        name TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS pinterest_seo (
        listing_name TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL
    )
    """,
)


def _migrate_state_v5(conn: sqlite3.Connection) -> None:
    for statement in _STATE_V5_TABLES:
        conn.execute(statement)


STATE_MIGRATIONS: tuple[Migration, ...] = (
    (1, _migrate_state_v1),
    (2, _migrate_state_v2),
    (3, _migrate_state_v3),
    (4, _migrate_state_v4),
    (5, _migrate_state_v5),
)

_EXPORTABLE_STATE_TABLES: dict[str, tuple[str, ...]] = {
    "batches": ("id", "created_at", "label", "status", "payload_json"),
    "batch_rows": ("batch_id", "row_id", "position", "listing_name", "payload_json"),
    "proposals": ("listing_name", "updated_at", "payload_json"),
    # Pins are about listings only (technical design, *Security and privacy*).
    "pinterest_weeks": ("id", "status", "thread_id", "created_at", "payload_json"),
    "pinterest_pins": ("id", "week_id", "slot_at", "listing_name", "status", "payload_json"),
    "pinterest_boards": ("name", "payload_json"),
    "pinterest_seo": ("listing_name", "payload_json"),
}


def _read_exported_tables(
    source: Path, tables: tuple[str, ...]
) -> list[tuple[str, tuple[str, ...], list[tuple[Any, ...]]]]:
    src = sqlite3.connect(str(source), timeout=BUSY_TIMEOUT_MS / 1000)
    try:
        src.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
        src.execute("PRAGMA query_only = ON")
        present = {
            str(row[0])
            for row in src.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        }
        collected: list[tuple[str, tuple[str, ...], list[tuple[Any, ...]]]] = []
        for table in tables:
            if table not in present:
                continue
            columns = _EXPORTABLE_STATE_TABLES[table]
            cols = ", ".join(columns)
            rows = src.execute(f"SELECT {cols} FROM {table}").fetchall()
            collected.append((table, columns, rows))
        return collected
    finally:
        with suppress(sqlite3.Error):
            src.close()


def export_state_tables(
    source: Path,
    dest: Path,
    tables: Sequence[str],
    *,
    meta: Mapping[str, str] | None = None,
) -> None:
    """Copy selected non-buyer tables from ``source`` into a fresh ``state.db`` at ``dest``
    without mutating ``source`` and leaving no open handles on ``dest`` (ADR-0078)."""
    requested = tuple(tables)
    unknown = [table for table in requested if table not in _EXPORTABLE_STATE_TABLES]
    if unknown:
        raise ValueError(f"tables are not exportable: {', '.join(unknown)}")
    copied = _read_exported_tables(source, requested)
    dest_db = state_db_at(dest)
    try:
        with dest_db.write() as dst:
            for table, columns, rows in copied:
                if not rows:
                    continue
                cols = ", ".join(columns)
                placeholders = ", ".join("?" for _ in columns)
                dst.executemany(
                    f"INSERT INTO {table} ({cols}) VALUES ({placeholders})",
                    rows,
                )
            for key, value in (meta or {}).items():
                dst.execute(
                    "INSERT INTO meta (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, value),
                )
    finally:
        _close_path(dest)


KV_SCHEDULE = "schedule"
KV_RECEIPTS_SYNC = "receipts_sync"
KV_INTAKE_HEALTH = "intake_health"
KV_FOLLOW_UPS_SYNC = "follow_ups_sync"
KV_EXTENSION_HEALTH = "extension_health"
KV_SEND_WATCH = "send_watch"
KV_OUTBOX = "outbox"
KV_EXTENSION_SEEN = "extension_seen"
KV_PINTEREST_SCENES = "pinterest_scenes"
"""This month's Kittl AI scenes used, ``{month, used}`` (technical design, *The scene budget*)."""
KV_PINTEREST_AUTO = "pinterest_auto"
"""Auto-adjust's balance and mix with their reasons (technical design, *Auto-adjust*)."""


def kv_get(conn: sqlite3.Connection, key: str) -> str | None:
    """Return ``key``'s JSON payload from ``kv_state``, or ``None`` when absent."""
    row = conn.execute("SELECT payload_json FROM kv_state WHERE key = ?", (key,)).fetchone()
    return None if row is None else str(row[0])


def kv_set(
    conn: sqlite3.Connection,
    key: str,
    payload_json: str,
    *,
    updated_at: str | None = None,
) -> None:
    """Insert or replace ``key``'s JSON payload in ``kv_state``."""
    stamp = updated_at if updated_at is not None else datetime.now(UTC).isoformat()
    conn.execute(
        "INSERT INTO kv_state (key, updated_at, payload_json) VALUES (?, ?, ?) "
        "ON CONFLICT(key) DO UPDATE SET "
        "updated_at = excluded.updated_at, payload_json = excluded.payload_json",
        (key, stamp, payload_json),
    )


def kv_delete(conn: sqlite3.Connection, key: str) -> bool:
    """Remove ``key`` from ``kv_state``; True when a row existed."""
    cursor = conn.execute("DELETE FROM kv_state WHERE key = ?", (key,))
    return cursor.rowcount > 0


class _StateWorkspaceDb(WorkspaceDb):
    """Durable state database that promotes ``state.snapshot.db`` before opening when absent."""

    def __init__(self, path: Path, *, snapshot_path: Path) -> None:
        super().__init__(
            path,
            role="state",
            synchronous="FULL",
            migrations=STATE_MIGRATIONS,
            recover_on_corrupt=False,
        )
        self._snapshot_path = snapshot_path.resolve()

    def _prepare_open(self) -> None:
        promote_state_snapshot(self.path, self._snapshot_path)


def state_db_at(path: Path, *, snapshot_path: Path | None = None) -> WorkspaceDb:
    """Open a durable operational state database at ``path``."""
    snapshot = snapshot_path or path.with_name(layout.STATE_SNAPSHOT_FILE)
    promote_state_snapshot(path, snapshot)
    return _StateWorkspaceDb(path, snapshot_path=snapshot)


def state_db(workspace: Workspace) -> WorkspaceDb:
    """The workspace's durable operational state database (`.state/state.db`, ADR-0078)."""
    return state_db_at(workspace.state_db_file(), snapshot_path=workspace.state_snapshot_file())


class JsonTtlCache:
    """Shared TTL, clock and schema-versioned JSON decoding for SQLite cache tables."""

    def __init__(
        self,
        db: WorkspaceDb,
        *,
        schema: int,
        ttl: timedelta,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.db = db
        self.schema = schema
        self.ttl_seconds = ttl.total_seconds()
        self.clock = clock

    def now(self) -> float:
        return self.clock()

    def age(self, fetched_at: float) -> float:
        return self.clock() - fetched_at

    def decode(self, raw: str) -> dict[str, Any] | None:
        """The decoded JSON object, or ``None`` for invalid JSON or an older schema."""
        try:
            payload = json.loads(raw)
        except ValueError:
            return None
        if not isinstance(payload, dict) or payload.get("schema") != self.schema:
            return None
        return payload
