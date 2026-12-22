"""Shared SQLite layer: WAL pragmas, user_version migrations, transactions, concurrency,
corrupt-cache recovery, online backup, and Windows handle teardown (ADR-0078, P3, P6)."""

from __future__ import annotations

import json
import logging
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import BaseModel

from etsy_listings.core.workspace import Workspace, layout
from etsy_listings.core.workspace.sqlite import (
    CACHE_MIGRATIONS,
    KV_EXTENSION_HEALTH,
    KV_FOLLOW_UPS_SYNC,
    KV_INTAKE_HEALTH,
    KV_RECEIPTS_SYNC,
    KV_SCHEDULE,
    KV_SEND_WATCH,
    STATE_MIGRATIONS,
    WorkspaceDb,
    backup_sqlite,
    cache_db,
    cache_db_at,
    close_all_dbs,
    close_workspace_dbs,
    export_state_tables,
    kv_delete,
    kv_get,
    kv_set,
    promote_state_snapshot,
    state_db,
    state_db_at,
)
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.trees import remove_tree


def _create_items(conn: sqlite3.Connection) -> None:
    conn.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT NOT NULL)")


def _add_note_column(conn: sqlite3.Connection) -> None:
    conn.execute("ALTER TABLE items ADD COLUMN note TEXT NOT NULL DEFAULT ''")


def test_layout_exposes_cache_db_and_removes_unused_runs_db(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    assert layout.CACHE_DB_FILE == "cache.db"
    assert not hasattr(layout, "RUNS_DB")
    assert workspace.cache_db_file() == workspace.root / layout.CACHE_DIR / "cache.db"


def test_cache_db_applies_wal_pragmas_and_initial_schema(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = cache_db(workspace)

    with db.read() as conn:
        journal = conn.execute("PRAGMA journal_mode").fetchone()[0]
        busy = conn.execute("PRAGMA busy_timeout").fetchone()[0]
        sync = conn.execute("PRAGMA synchronous").fetchone()[0]
        fk = conn.execute("PRAGMA foreign_keys").fetchone()[0]
        temp = conn.execute("PRAGMA temp_store").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }

    assert journal.lower() == "wal"
    assert busy == 5000
    assert sync == 0  # OFF
    assert fk == 1
    assert temp == 2  # MEMORY
    assert version == len(CACHE_MIGRATIONS)
    assert {
        "design_backdrops",
        "template_swatches",
        "pixel_digests",
        "fit_digests",
        "printify_catalog",
        "market_search",
        "market_stats",
        "market_snapshots",
        "listing_index",
        "listing_index_deps",
        "etsy_states",
    } <= tables


def test_migrations_run_once_in_order_and_upgrade_existing_databases(tmp_path: Path) -> None:
    path = tmp_path / "app.db"
    ran: list[int] = []

    def m1(conn: sqlite3.Connection) -> None:
        ran.append(1)
        _create_items(conn)

    def m2(conn: sqlite3.Connection) -> None:
        ran.append(2)
        _add_note_column(conn)

    db_v1 = WorkspaceDb(path, role="test", synchronous="FULL", migrations=((1, m1),))
    with db_v1.write() as conn:
        conn.execute("INSERT INTO items (id, label) VALUES (1, 'first')")
    with db_v1.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 1
        assert conn.execute("PRAGMA synchronous").fetchone()[0] == 2  # FULL

    db_v2 = WorkspaceDb(path, role="test", synchronous="FULL", migrations=((1, m1), (2, m2)))
    with db_v2.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 2
        assert conn.execute("SELECT id, label, note FROM items").fetchall() == [(1, "first", "")]

    assert ran == [1, 2]


def test_write_transaction_rolls_back_on_exception(tmp_path: Path) -> None:
    db = WorkspaceDb(
        tmp_path / "tx.db",
        role="test",
        synchronous="FULL",
        migrations=((1, _create_items),),
    )

    def _failing_write() -> None:
        with db.write() as conn:
            conn.execute("INSERT INTO items (id, label) VALUES (1, 'rolled-back')")
            raise RuntimeError("boom")

    with pytest.raises(RuntimeError, match="boom"):
        _failing_write()

    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0


def test_concurrent_multithread_reads_and_writes_succeed(tmp_path: Path) -> None:
    db = WorkspaceDb(
        tmp_path / "concurrent.db",
        role="test",
        synchronous="OFF",
        migrations=((1, _create_items),),
    )
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0

    def worker(worker_id: int) -> int:
        for offset in range(15):
            row_id = worker_id * 100 + offset
            with db.write() as conn:
                conn.execute(
                    "INSERT INTO items (id, label) VALUES (?, ?)", (row_id, f"w{worker_id}")
                )
            with db.read() as conn:
                count: int = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
                assert count >= 1
        return worker_id

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(worker, range(6)))

    assert results == list(range(6))
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 90


def test_corrupt_cache_db_is_automatically_recreated(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db_path = workspace.cache_db_file()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_path.write_bytes(b"not a valid sqlite database header")
    db_path.with_name("cache.db-wal").write_bytes(b"stale wal")
    db_path.with_name("cache.db-shm").write_bytes(b"stale shm")

    db = cache_db(workspace)
    with db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("a.png", "v1", "dark"),
        )
    with db.read() as conn:
        row = conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'a.png'"
        ).fetchone()

    assert row == ("dark",)


def test_non_recoverable_corrupt_db_raises_without_deleting_file(tmp_path: Path) -> None:
    db_path = tmp_path / "state.db"
    db_path.write_bytes(b"corrupt durable state")
    db = WorkspaceDb(
        db_path,
        role="state",
        synchronous="FULL",
        migrations=((1, _create_items),),
        recover_on_corrupt=False,
    )

    with pytest.raises(sqlite3.DatabaseError, match="backup restore"), db.read():
        pass

    assert db_path.read_bytes() == b"corrupt durable state"


def test_backup_sqlite_produces_valid_snapshot_without_wal_or_shm(tmp_path: Path) -> None:
    source_path = tmp_path / "live" / "cache.db"
    dest_path = tmp_path / "copy" / "cache.db"
    db = WorkspaceDb(
        source_path,
        role="cache",
        synchronous="OFF",
        migrations=((1, _create_items),),
    )
    with db.write() as conn:
        conn.execute("INSERT INTO items (id, label) VALUES (7, 'kept')")

    # Keep a live read handle open while snapshotting, as the server does.
    with db.read():
        backup_sqlite(source_path, dest_path)

    assert dest_path.is_file()
    assert not dest_path.with_name("cache.db-wal").exists()
    assert not dest_path.with_name("cache.db-shm").exists()

    copied = WorkspaceDb(dest_path, role="cache", synchronous="OFF")
    with copied.read() as conn:
        assert conn.execute("SELECT id, label FROM items").fetchall() == [(7, "kept")]


def test_close_workspace_dbs_allows_remove_tree_on_windows(tmp_path: Path) -> None:
    root = tmp_path / "ws"
    db_path = root / ".cache" / "cache.db"
    db = WorkspaceDb(
        db_path,
        role="cache",
        synchronous="OFF",
        migrations=((1, _create_items),),
    )

    def write_on_worker() -> None:
        with db.write() as conn:
            conn.execute("INSERT INTO items (id, label) VALUES (1, 'from-worker')")

    with ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(write_on_worker).result()
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 1

    close_workspace_dbs(root)
    shutil.rmtree(root)

    assert not root.exists()


def test_remove_tree_closes_sqlite_handles_inside_deleted_subtree(tmp_path: Path) -> None:
    root = tmp_path / "ws"
    cache_dir = root / ".cache"
    db = WorkspaceDb(
        cache_dir / "cache.db",
        role="cache",
        synchronous="OFF",
        migrations=((1, _create_items),),
    )
    with db.write() as conn:
        conn.execute("INSERT INTO items (id, label) VALUES (1, 'open')")

    remove_tree(cache_dir)

    assert not cache_dir.exists()
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone() == (0,)


def test_concurrent_first_open_on_new_database_never_locks(tmp_path: Path) -> None:
    """Multiple threads opening a brand-new WAL database simultaneously must not race on
    ``PRAGMA journal_mode = WAL``."""
    for iteration in range(10):
        db = WorkspaceDb(
            tmp_path / f"fresh-{iteration}.db",
            role="cache",
            synchronous="OFF",
            migrations=CACHE_MIGRATIONS,
            recover_on_corrupt=True,
        )

        def write_one(worker_id: int, target: WorkspaceDb = db) -> None:
            with target.write() as conn:
                conn.execute(
                    "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) "
                    "VALUES (?, ?, ?)",
                    (f"art-{worker_id}.png", "v1", "dark"),
                )

        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(write_one, worker) for worker in range(6)]
            for future in futures:
                future.result()

        with db.read() as conn:
            assert conn.execute("SELECT COUNT(*) FROM design_backdrops").fetchone() == (6,)
        close_all_dbs()


def test_close_all_dbs_closes_handles_and_allows_reopen(tmp_path: Path) -> None:
    db_path = tmp_path / "reopen.db"
    db = WorkspaceDb(
        db_path,
        role="test",
        synchronous="OFF",
        migrations=((1, _create_items),),
    )
    with db.write() as conn:
        conn.execute("INSERT INTO items (id, label) VALUES (1, 'ok')")

    close_all_dbs()

    with db.read() as conn:
        assert conn.execute("SELECT label FROM items WHERE id = 1").fetchone() == ("ok",)


def test_read_and_write_with_recovery_recreate_on_mid_query_corrupt(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = cache_db(workspace)
    with db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("a.png", "v1", "light"),
        )

    calls = 0

    def corrupt_once(conn: sqlite3.Connection) -> tuple[str] | None:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise sqlite3.DatabaseError("database disk image is malformed")
        return conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'a.png'"
        ).fetchone()

    assert db.read_with_recovery(corrupt_once) is None
    assert calls == 2

    write_calls = 0

    def corrupt_write_once(conn: sqlite3.Connection) -> None:
        nonlocal write_calls
        write_calls += 1
        if write_calls == 1:
            raise sqlite3.DatabaseError("database disk image is malformed")
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("b.png", "v2", "dark"),
        )

    db.write_with_recovery(corrupt_write_once)
    assert write_calls == 2
    with db.read() as conn:
        assert conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'b.png'"
        ).fetchone() == ("dark",)


def test_integrity_error_is_not_treated_as_corruption(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = cache_db(workspace)
    with db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("a.png", "v1", "light"),
        )

    with pytest.raises(sqlite3.IntegrityError):
        db.write_with_recovery(
            lambda conn: conn.execute(
                "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
                ("a.png", "v1", "dark"),
            )
        )

    with db.read() as conn:
        assert conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'a.png'"
        ).fetchone() == ("light",)


def test_recreates_schema_after_external_file_replacement(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = cache_db(workspace)
    with db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("a.png", "v1", "light"),
        )

    close_workspace_dbs(workspace.root)
    workspace.cache_db_file().unlink()

    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM design_backdrops").fetchone() == (0,)


def test_cache_db_migrates_v1_database_to_v2(tmp_path: Path) -> None:
    path = tmp_path / "cache.db"
    v1_db = WorkspaceDb(
        path,
        role="cache",
        synchronous="OFF",
        migrations=(CACHE_MIGRATIONS[0],),
        recover_on_corrupt=True,
    )
    with v1_db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("a.png", "v1", "light"),
        )
    close_all_dbs()

    upgraded = cache_db_at(path)
    with upgraded.read() as conn:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }
        backdrop = conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'a.png'"
        ).fetchone()

    assert version == len(CACHE_MIGRATIONS)
    assert {
        "printify_catalog",
        "market_search",
        "market_stats",
        "market_snapshots",
        "listing_index",
        "listing_index_deps",
    } <= tables
    assert backdrop == ("light",)


def test_cache_db_migrates_v2_database_to_v3_with_cascade_delete(tmp_path: Path) -> None:
    path = tmp_path / "cache.db"
    v2_db = WorkspaceDb(
        path,
        role="cache",
        synchronous="OFF",
        migrations=CACHE_MIGRATIONS[:2],
        recover_on_corrupt=True,
    )
    with v2_db.write() as conn:
        conn.execute(
            "INSERT INTO market_snapshots (listing_name, updated_at, payload_json) "
            "VALUES (?, ?, ?)",
            ("trail-tee", "2026-12-17T00:00:00Z", "{}"),
        )
    close_all_dbs()

    upgraded = cache_db_at(path)
    with upgraded.write() as conn:
        conn.execute(
            "INSERT INTO listing_index "
            "(listing_name, facts_key, etsy_state, row_json, lead_picture_json, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ("trail-tee", "fk-1", "draft", "{}", None, 1.0),
        )
        conn.execute(
            "INSERT INTO listing_index_deps (listing_name, dep_kind, dep_path, stamp_json) "
            "VALUES (?, ?, ?, ?)",
            ("trail-tee", "file", "listings/trail-tee/listing.yaml", "[1, 2]"),
        )
        conn.execute("DELETE FROM listing_index WHERE listing_name = ?", ("trail-tee",))
        remaining_deps = conn.execute(
            "SELECT COUNT(*) FROM listing_index_deps WHERE listing_name = ?",
            ("trail-tee",),
        ).fetchone()[0]
        snapshot = conn.execute(
            "SELECT payload_json FROM market_snapshots WHERE listing_name = ?",
            ("trail-tee",),
        ).fetchone()
        version = conn.execute("PRAGMA user_version").fetchone()[0]

    assert version == len(CACHE_MIGRATIONS)
    assert remaining_deps == 0
    assert snapshot == ("{}",)


def test_layout_exposes_state_db_snapshot_and_legacy_backup_paths(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    assert layout.STATE_DB_FILE == "state.db"
    assert layout.STATE_SNAPSHOT_FILE == "state.snapshot.db"
    assert layout.LEGACY_BACKUP_DIR == "legacy-backup"
    assert not hasattr(layout, "BACKUP_REWRITES_FILE")
    assert not hasattr(workspace, "backup_rewrites_file")
    assert workspace.state_db_file() == workspace.root / layout.STATE_DIR / "state.db"
    assert (
        workspace.state_snapshot_file() == workspace.root / layout.STATE_DIR / "state.snapshot.db"
    )


def test_state_db_applies_full_sync_wal_pragmas_and_meta_table(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = state_db(workspace)

    with db.write() as conn:
        conn.execute("INSERT INTO meta (key, value) VALUES (?, ?)", ("schema_origin", "pr4"))

    with db.read() as conn:
        journal = conn.execute("PRAGMA journal_mode").fetchone()[0]
        busy = conn.execute("PRAGMA busy_timeout").fetchone()[0]
        sync = conn.execute("PRAGMA synchronous").fetchone()[0]
        fk = conn.execute("PRAGMA foreign_keys").fetchone()[0]
        temp = conn.execute("PRAGMA temp_store").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        row = conn.execute("SELECT value FROM meta WHERE key = ?", ("schema_origin",)).fetchone()
        tables = {
            name[0]
            for name in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }

    assert journal.lower() == "wal"
    assert busy == 5000
    assert sync == 2  # FULL
    assert fk == 1
    assert temp == 2  # MEMORY
    assert version == len(STATE_MIGRATIONS) == 5
    assert row == ("pr4",)
    assert {
        "meta",
        "kv_state",
        "push_keys",
        "push_devices",
        "push_notified",
        "batches",
        "batch_rows",
        "proposals",
        "orders",
        "order_events",
        "conversations",
    } <= tables


def test_corrupt_state_db_raises_backup_restore_guidance_without_deleting_file(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db_path = workspace.state_db_file()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db_path.write_bytes(b"corrupt state database")

    db = state_db(workspace)
    with pytest.raises(sqlite3.DatabaseError, match="etsy-listings backup restore"), db.read():
        pass

    assert db_path.read_bytes() == b"corrupt state database"


def test_mid_query_corrupt_state_db_raises_backup_restore_guidance(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = state_db(workspace)
    with db.write() as conn:
        conn.execute("INSERT INTO meta (key, value) VALUES ('k', 'v')")

    def raise_corrupt() -> None:
        with db.read():
            raise sqlite3.DatabaseError("database disk image is malformed")

    with pytest.raises(sqlite3.DatabaseError, match="etsy-listings backup restore"):
        raise_corrupt()

    assert workspace.state_db_file().is_file()


def test_state_db_promotes_snapshot_on_open_for_manual_restore(
    workspace_root: Path, tmp_path: Path
) -> None:
    live = Workspace.discover(root_override=workspace_root)
    live_db = state_db(live)
    with live_db.write() as conn:
        conn.execute("INSERT INTO meta (key, value) VALUES ('restored', 'yes')")

    restored_root = tmp_path / "manual-restore"
    shutil.copytree(workspace_root, restored_root, ignore=shutil.ignore_patterns(".state"))
    restored = Workspace.discover(root_override=restored_root)
    backup_sqlite(live.state_db_file(), restored.state_snapshot_file())
    # Stale WAL/SHM sidecars beside an absent state.db must be cleared before promotion.
    restored.state_db_file().with_name("state.db-wal").write_bytes(b"stale wal")
    restored.state_db_file().with_name("state.db-shm").write_bytes(b"stale shm")

    db = state_db(restored)
    with db.read() as conn:
        row = conn.execute("SELECT value FROM meta WHERE key = 'restored'").fetchone()

    assert row == ("yes",)
    assert restored.state_db_file().is_file()
    assert not restored.state_snapshot_file().exists()


def test_state_db_keeps_existing_database_when_snapshot_also_exists(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = state_db(workspace)
    with db.write() as conn:
        conn.execute("INSERT INTO meta (key, value) VALUES ('k', 'before-backup')")
    backup_sqlite(workspace.state_db_file(), workspace.state_snapshot_file())
    with db.write() as conn:
        conn.execute("UPDATE meta SET value = 'after-backup' WHERE key = 'k'")
    close_workspace_dbs(workspace.root)

    assert not promote_state_snapshot(workspace.state_db_file(), workspace.state_snapshot_file())
    reopened = state_db(workspace)
    with reopened.read() as conn:
        row = conn.execute("SELECT value FROM meta WHERE key = 'k'").fetchone()

    assert row == ("after-backup",)
    assert workspace.state_snapshot_file().is_file()


def test_state_db_migrates_v1_database_to_v2_and_enforces_constraints(tmp_path: Path) -> None:
    path = tmp_path / "state.db"
    v1_db = WorkspaceDb(
        path,
        role="state",
        synchronous="FULL",
        migrations=(STATE_MIGRATIONS[0],),
        recover_on_corrupt=False,
    )
    with v1_db.write() as conn:
        conn.execute("INSERT INTO meta (key, value) VALUES ('kept', 'v1')")
    close_all_dbs()

    upgraded = state_db_at(path)
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == len(STATE_MIGRATIONS)
        assert conn.execute("SELECT value FROM meta WHERE key = 'kept'").fetchone() == ("v1",)

    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute("INSERT INTO push_keys (id, payload_json) VALUES (2, '{}')")

    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute("INSERT INTO push_notified (id, payload_json) VALUES (2, '{}')")

    with upgraded.write() as conn:
        conn.execute(
            "INSERT INTO push_devices (id, endpoint, payload_json) VALUES (?, ?, ?)",
            ("d1", "https://web.push.apple.com/one", "{}"),
        )
    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute(
            "INSERT INTO push_devices (id, endpoint, payload_json) VALUES (?, ?, ?)",
            ("d2", "https://web.push.apple.com/one", "{}"),
        )


def test_kv_state_helpers_round_trip_overwrite_and_delete(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    db = state_db(workspace)
    assert {
        KV_SCHEDULE,
        KV_RECEIPTS_SYNC,
        KV_INTAKE_HEALTH,
        KV_FOLLOW_UPS_SYNC,
        KV_EXTENSION_HEALTH,
        KV_SEND_WATCH,
    } == {
        "schedule",
        "receipts_sync",
        "intake_health",
        "follow_ups_sync",
        "extension_health",
        "send_watch",
    }

    with db.read() as conn:
        assert kv_get(conn, KV_SCHEDULE) is None
    with db.write() as conn:
        kv_set(conn, KV_SCHEDULE, json.dumps({"n": 1}), updated_at="2026-12-17T00:00:00+00:00")
        assert kv_get(conn, KV_SCHEDULE) == '{"n": 1}'
        kv_set(conn, KV_SCHEDULE, json.dumps({"n": 2}))
        assert kv_get(conn, KV_SCHEDULE) == '{"n": 2}'
        assert kv_delete(conn, KV_SCHEDULE) is True
        assert kv_delete(conn, KV_SCHEDULE) is False
        assert kv_get(conn, KV_SCHEDULE) is None


class _CounterState(BaseModel):
    seen: list[str] = []


def test_kv_store_reads_writes_updates_and_logs_on_unreadable_json(
    workspace_root: Path, caplog: pytest.LogCaptureFixture
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    store = KvStore(KV_SCHEDULE, _CounterState, warn="starting empty")
    stamp = datetime(2026, 12, 17, 10, 0, tzinfo=UTC)

    assert store.read_or_none(workspace) is None
    assert store.read(workspace, _CounterState()) == _CounterState()

    store.write(workspace, _CounterState(seen=["a"]), updated_at=stamp)
    assert store.read_or_none(workspace) == _CounterState(seen=["a"])

    updated = store.update(
        workspace,
        _CounterState,
        lambda current: _CounterState(seen=[*current.seen, "b"]),
        updated_at=stamp,
    )
    assert updated == _CounterState(seen=["a", "b"])

    with state_db(workspace).write() as conn:
        kv_set(conn, KV_SCHEDULE, "{not json")

    with caplog.at_level(logging.WARNING):
        fallback = store.read(workspace, _CounterState())

    assert fallback == _CounterState()
    assert "schedule" in caplog.text
    assert "is unreadable" in caplog.text
    assert "starting empty" in caplog.text


def test_concurrent_kv_state_writes_commit_cleanly_under_begin_immediate(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    store = KvStore(KV_SCHEDULE, _CounterState)

    def worker(worker_id: int) -> None:
        for step in range(10):
            tag = f"w{worker_id}-{step}"
            store.update(
                workspace,
                _CounterState,
                lambda current, item=tag: _CounterState(seen=[*current.seen, item]),
            )

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(worker, idx) for idx in range(6)]
        for future in futures:
            future.result()

    final = store.read(workspace, _CounterState())
    assert len(final.seen) == 60
    assert len(set(final.seen)) == 60


def test_state_db_migrates_v2_database_to_v3_with_cascade_and_index(tmp_path: Path) -> None:
    path = tmp_path / "state.db"
    v2_db = WorkspaceDb(
        path,
        role="state",
        synchronous="FULL",
        migrations=STATE_MIGRATIONS[:2],
        recover_on_corrupt=False,
    )
    with v2_db.write() as conn:
        kv_set(conn, KV_SCHEDULE, '{"kept": true}')
    close_all_dbs()

    upgraded = state_db_at(path)
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == len(STATE_MIGRATIONS)
        assert kv_get(conn, KV_SCHEDULE) == '{"kept": true}'
        indexes = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'index'"
            ).fetchall()
        }
        assert "idx_batch_rows_listing" in indexes

    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute(
            "INSERT INTO batch_rows (batch_id, row_id, position, listing_name, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            ("missing-batch", "r1", 0, "cedar", "{}"),
        )

    with upgraded.write() as conn:
        conn.execute(
            "INSERT INTO batches (id, created_at, label, status, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            ("b1", "2026-12-17T00:00:00+00:00", "Batch 1", "in_review", "{}"),
        )
        conn.execute(
            "INSERT INTO batch_rows (batch_id, row_id, position, listing_name, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            ("b1", "r1", 0, "cedar", "{}"),
        )
        conn.execute(
            "INSERT INTO proposals (listing_name, updated_at, payload_json) VALUES (?, ?, ?)",
            ("cedar", "2026-12-17T00:00:00+00:00", "{}"),
        )
        conn.execute("DELETE FROM batches WHERE id = ?", ("b1",))
        remaining_rows = conn.execute(
            "SELECT COUNT(*) FROM batch_rows WHERE batch_id = ?", ("b1",)
        ).fetchone()[0]
        proposal = conn.execute(
            "SELECT payload_json FROM proposals WHERE listing_name = ?", ("cedar",)
        ).fetchone()

    assert remaining_rows == 0
    assert proposal == ("{}",)


def test_export_state_tables_copies_only_requested_tables_and_sets_meta(tmp_path: Path) -> None:
    source_path = tmp_path / "live" / "state.db"
    dest_path = tmp_path / "copy" / "state.db"
    source = state_db_at(source_path)
    with source.write() as conn:
        kv_set(conn, KV_SCHEDULE, '{"n": 1}')
        conn.execute("INSERT INTO push_keys (id, payload_json) VALUES (1, '{\"k\": 1}')")
        conn.execute(
            "INSERT INTO push_devices (id, endpoint, payload_json) "
            "VALUES ('d1', 'https://p/1', '{}')"
        )
        conn.execute("INSERT INTO push_notified (id, payload_json) VALUES (1, '{}')")
        conn.execute("INSERT INTO meta (key, value) VALUES ('other', 'secret')")
        conn.execute(
            "INSERT INTO batches (id, created_at, label, status, payload_json) "
            "VALUES ('b1', '2026-12-17T00:00:00+00:00', 'B1', 'in_review', '{}')"
        )
        conn.execute(
            "INSERT INTO batch_rows (batch_id, row_id, position, listing_name, payload_json) "
            "VALUES ('b1', 'r1', 0, 'cedar', '{}')"
        )
        conn.execute(
            "INSERT INTO proposals (listing_name, updated_at, payload_json) "
            "VALUES ('cedar', '2026-12-17T00:00:00+00:00', '{}')"
        )

    export_state_tables(
        source_path,
        dest_path,
        ("batches", "batch_rows", "proposals"),
        meta={"legacy_imported": "1"},
    )

    assert not dest_path.with_name("state.db-wal").exists()
    assert not dest_path.with_name("state.db-shm").exists()

    dest = state_db_at(dest_path)
    with dest.read() as conn:
        assert conn.execute("SELECT id, label FROM batches").fetchall() == [("b1", "B1")]
        assert conn.execute("SELECT batch_id, row_id, listing_name FROM batch_rows").fetchall() == [
            ("b1", "r1", "cedar")
        ]
        assert conn.execute("SELECT listing_name FROM proposals").fetchall() == [("cedar",)]
        assert conn.execute("SELECT key, value FROM meta").fetchall() == [("legacy_imported", "1")]
        assert conn.execute("SELECT COUNT(*) FROM kv_state").fetchone() == (0,)
        assert conn.execute("SELECT COUNT(*) FROM push_keys").fetchone() == (0,)
        assert conn.execute("SELECT COUNT(*) FROM push_devices").fetchone() == (0,)
        assert conn.execute("SELECT COUNT(*) FROM push_notified").fetchone() == (0,)

    with pytest.raises(ValueError, match="not exportable"):
        export_state_tables(source_path, dest_path, ("push_keys",))

    # Exporting from an older v2 source skips missing tables without mutating source.
    v2_source = tmp_path / "v2" / "state.db"
    v2_db = WorkspaceDb(
        v2_source,
        role="state",
        synchronous="FULL",
        migrations=STATE_MIGRATIONS[:2],
        recover_on_corrupt=False,
    )
    with v2_db.write() as conn:
        kv_set(conn, KV_SCHEDULE, '{"v": 2}')
    close_all_dbs()
    v2_dest = tmp_path / "v2-copy" / "state.db"
    export_state_tables(
        v2_source, v2_dest, ("batches", "batch_rows", "proposals"), meta={"legacy_imported": "1"}
    )
    with v2_db.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 2
    with state_db_at(v2_dest).read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM batches").fetchone() == (0,)
        assert conn.execute("SELECT key, value FROM meta").fetchall() == [("legacy_imported", "1")]


def test_state_db_migrates_v3_database_to_v4_with_orders_events_and_conversations(
    tmp_path: Path,
) -> None:
    path = tmp_path / "state.db"
    v3_db = WorkspaceDb(
        path,
        role="state",
        synchronous="FULL",
        migrations=STATE_MIGRATIONS[:3],
        recover_on_corrupt=False,
    )
    with v3_db.write() as conn:
        conn.execute(
            "INSERT INTO proposals (listing_name, updated_at, payload_json) VALUES (?, ?, ?)",
            ("cedar", "2026-12-17T00:00:00+00:00", "{}"),
        )
    close_all_dbs()

    upgraded = state_db_at(path)
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == len(STATE_MIGRATIONS)
        assert conn.execute(
            "SELECT payload_json FROM proposals WHERE listing_name = ?", ("cedar",)
        ).fetchone() == ("{}",)
        indexes = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'index'"
            ).fetchall()
        }
        assert {"idx_orders_custom", "idx_conversations_msg"} <= indexes

    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute(
            "INSERT INTO order_events (receipt, seq, at, payload_json) VALUES (?, ?, ?, ?)",
            (999, 1, "2026-12-17T00:00:00+00:00", "{}"),
        )

    with upgraded.write() as conn:
        conn.execute(
            "INSERT INTO orders (receipt, has_custom, updated_at, payload_json) "
            "VALUES (?, ?, ?, ?)",
            (42, 1, "2026-12-17T00:00:00+00:00", "{}"),
        )
        conn.execute(
            "INSERT INTO order_events (receipt, seq, at, payload_json) VALUES (?, ?, ?, ?)",
            (42, 1, "2026-12-17T00:00:00+00:00", "{}"),
        )
        conn.execute(
            "INSERT INTO conversations (receipt, seq, entry_kind, message_id, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            (999, 1, "message", "m1", "{}"),
        )
        conn.execute("DELETE FROM orders WHERE receipt = ?", (42,))
        remaining_events = conn.execute(
            "SELECT COUNT(*) FROM order_events WHERE receipt = ?", (42,)
        ).fetchone()[0]
        conversation_row = conn.execute(
            "SELECT entry_kind, message_id FROM conversations WHERE receipt = ? AND seq = 1",
            (999,),
        ).fetchone()

    assert remaining_events == 0
    assert conversation_row == ("message", "m1")

    with pytest.raises(ValueError, match="not exportable"):
        export_state_tables(path, tmp_path / "out.db", ("orders",))
    with pytest.raises(ValueError, match="not exportable"):
        export_state_tables(path, tmp_path / "out.db", ("order_events",))
    with pytest.raises(ValueError, match="not exportable"):
        export_state_tables(path, tmp_path / "out.db", ("conversations",))


def test_state_db_migrates_v4_database_to_v5_with_the_pinterest_tables(tmp_path: Path) -> None:
    path = tmp_path / "state.db"
    v4_db = WorkspaceDb(
        path,
        role="state",
        synchronous="FULL",
        migrations=STATE_MIGRATIONS[:4],
        recover_on_corrupt=False,
    )
    with v4_db.write() as conn:
        conn.execute(
            "INSERT INTO batches (id, created_at, label, status, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            ("b1", "2026-12-20T00:00:00+00:00", "Christmas", "open", "{}"),
        )
    close_all_dbs()

    upgraded = state_db_at(path)
    with upgraded.read() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 5
        assert conn.execute("SELECT label FROM batches WHERE id = 'b1'").fetchone() == (
            "Christmas",
        )
        tables = {
            row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
        indexes = {
            row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'")
        }
    assert {"pinterest_weeks", "pinterest_pins", "pinterest_boards", "pinterest_seo"} <= tables
    assert {"idx_pinterest_pins_week", "idx_pinterest_pins_listing_status"} <= indexes

    with pytest.raises(sqlite3.IntegrityError), upgraded.write() as conn:
        conn.execute(
            "INSERT INTO pinterest_pins (id, week_id, slot_at, listing_name, status, "
            "payload_json) VALUES (?, ?, ?, ?, ?, ?)",
            ("2026-12-28-1", "2026-12-28", None, "moss", "pending", "{}"),
        )


def test_the_pinterest_tables_export_without_buyer_data(tmp_path: Path) -> None:
    source = tmp_path / "state.db"
    with state_db_at(source).write() as conn:
        conn.execute(
            "INSERT INTO pinterest_weeks (id, status, thread_id, created_at, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            ("2026-12-28", "ready", "t-1", "2026-12-26T09:00:00", "{}"),
        )
        conn.execute(
            "INSERT INTO pinterest_boards (name, payload_json) VALUES (?, ?)",
            ("Christmas shirts", "{}"),
        )
    close_all_dbs()

    tables = ("pinterest_weeks", "pinterest_pins", "pinterest_boards", "pinterest_seo")
    export_state_tables(source, tmp_path / "out.db", tables)

    with state_db_at(tmp_path / "out.db").read() as conn:
        assert conn.execute("SELECT id, status FROM pinterest_weeks").fetchall() == [
            ("2026-12-28", "ready")
        ]
        assert conn.execute("SELECT name FROM pinterest_boards").fetchall() == [
            ("Christmas shirts",)
        ]


def test_the_cache_keeps_pinterest_signals(tmp_path: Path) -> None:
    db = cache_db_at(tmp_path / "cache.db")
    with db.write() as conn:
        conn.execute(
            "INSERT INTO pinterest_signals (listing_id, created_at, views, favourites, "
            "fetched_at) VALUES (?, ?, ?, ?, ?)",
            (4630158848, 1796000000, 120, 9, 1798000000),
        )
    with db.read() as conn:
        assert conn.execute("SELECT views, favourites FROM pinterest_signals").fetchall() == [
            (120, 9)
        ]


def test_close_all_dbs_serializes_against_active_worker_queries(tmp_path: Path) -> None:
    db = state_db_at(tmp_path / "state.db")
    with db.write() as conn:
        kv_set(conn, KV_SCHEDULE, '{"ok": true}')

    def reader() -> None:
        for _ in range(40):
            with db.read() as conn:
                assert kv_get(conn, KV_SCHEDULE) == '{"ok": true}'

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(reader) for _ in range(4)]
        for _ in range(25):
            close_all_dbs()
        for future in futures:
            future.result()
