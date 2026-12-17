# SQLite workspace storage technical design

Status: written 2026-12-17 against `perf/speed-up-slow-pages` (`65dedd21c`). The
[spec](spec.md) owns requirements and invariants, the [plan](plan.md) owns the PR sequence, and
[ADR-0076](../../adr/0076-store-workspace-state-and-caches-in-sqlite.md) records the decision
rationale.

## Shape

```mermaid
flowchart LR
  subgraph Callers["Server, Jobs & CLI"]
    API["FastAPI routes & warmers"]
    JOBS["Timed jobs (intake, push, retention)"]
    CLI["CLI (plan, apply, design, backup)"]
  end

  subgraph Core["core/workspace/sqlite.py"]
    DB["WorkspaceDb (WAL, busy_timeout, migrations)"]
  end

  subgraph Disk["Workspace on local disk"]
    CACHE[".cache/cache.db (synchronous=OFF)"]
    STATE[".state/state.db (synchronous=FULL)"]
    SNAP[".state/state.snapshot.db"]
    YAML["YAML + state.lock.json + binaries"]
  end

  API --> DB
  JOBS --> DB
  CLI --> DB
  DB --> CACHE
  DB --> STATE
  STATE -->|"BackupRunner: sqlite3.backup()"| SNAP
  SNAP -->|"restic backup (live DBs & cache.db excluded)"| RESTIC["restic repository"]
  YAML -. "stat-stamped lazy revalidation" .-> CACHE
```

Every store keeps its existing domain interface (`OrderStore`, `OrderLog`, `ConversationStore`,
`BatchStore`, `ProposalStore`, `DeviceStore`, `RememberedDigests`, `PositionFits`,
`listing_rows`, etc.) so routes, engine stages and UI callers stay unchanged. Only storage
internals move onto `core/workspace/sqlite.py`.

## Shared SQLite layer (`core/workspace/sqlite.py`)

One transport-independent module under `core/workspace/` owns every SQLite connection, pragma,
migration, backup and close operation. No other module calls `sqlite3.connect` directly.

### Connection settings and lifecycle

| Setting | `.cache/cache.db` | `.state/state.db` | Why |
|---|---|---|---|
| `journal_mode` | `WAL` | `WAL` | Concurrent readers never block writers across server threads and CLI processes |
| `busy_timeout` | `5000` (ms) | `5000` (ms) | Short cross-process writes queue instead of raising `OperationalError: database is locked` |
| `synchronous` | `OFF` | `FULL` | Cache is disposable and rebuildable; state is crash-safe |
| `foreign_keys` | `ON` | `ON` | Enforces parent-child integrity (`batch_rows -> batches`, `order_events -> orders`, `listing_index_deps -> listing_index`) |
| `temp_store` | `MEMORY` | `MEMORY` | Avoids temp files in workspace directories |
| `isolation_level` | `None` (autocommit) | `None` (autocommit) | Explicit `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` avoids deferred-upgrade deadlocks |

- **Thread-local connections keyed by resolved DB path:** Each thread holds at most one open
  `sqlite3.Connection` per `(resolved_path, role)` in a tracked registry under a module lock.
- **Explicit teardown (`close_workspace_dbs(root)` / `close_all_dbs()`):** Windows refuses to
  unlink an open SQLite file or `-shm`/`-wal` sidecar (`PermissionError` in `remove_tree` and
  pytest `tmp_path` teardown). `Workspace` and test fixtures call `close_workspace_dbs` before
  deleting a workspace tree; `server/api/app.py`'s lifespan closes all connections on shutdown.
- **Write transactions (`with db.write() as conn:`):** Issues `BEGIN IMMEDIATE`, commits on
  normal exit, rolls back on exception. Multi-step domain operations that also touch files on
  disk (such as order file writes or listing rename/delete) continue holding their existing
  `keyed_lock` around the combined file + DB unit of work.
- **Schema migrations (`PRAGMA user_version`):** Each database carries an ordered list of
  `(version, apply_fn)` tuples run inside a `BEGIN IMMEDIATE` transaction on first open per
  process.
- **Corrupt cache recovery:** If opening or querying `.cache/cache.db` raises
  `sqlite3.DatabaseError` (corrupt or truncated file after a hard power loss under
  `synchronous = OFF`), `cache_db(workspace)` closes handles, removes `.cache/cache.db*`, and
  recreates a fresh schema automatically. `.state/state.db` never auto-deletes on corruption;
  it raises a clear error pointing to `etsy-listings backup restore`.
- **Snapshot promotion on open:** Before opening `.state/state.db`, if `.state/state.db` does
  not exist and `.state/state.snapshot.db` does, `state_db(workspace)` atomically replaces
  `.state/state.snapshot.db` into `.state/state.db` (removing any stale `-wal`/`-shm` beside
  it). That handles both in-app restore and a manual `restic restore`.
- **Online backup (`backup_sqlite(source, dest)`):** Opens a read connection to `source`,
  streams `source.backup(dest_conn)` into a temp file beside `dest`, closes `dest_conn`, and
  atomically replaces `dest` with `os.replace`.

### Workspace layout (`core/workspace/layout.py` and `workspace.py`)

- Add `CACHE_DB_FILE = "cache.db"` (under `CACHE_DIR`), `STATE_DB_FILE = "state.db"` and
  `STATE_SNAPSHOT_FILE = "state.snapshot.db"` (under `STATE_DIR`), and
  `LEGACY_BACKUP_DIR = "legacy-backup"` (under `STATE_DIR`).
- Remove unused `RUNS_DB = "runs.db"` (never used; noted in ADR-0063).
- Add `Workspace.cache_db_file()`, `Workspace.state_db_file()` and
  `Workspace.state_snapshot_file()`.

## Phase 1: `.cache/cache.db`

### Schema (`user_version = 1`)

```sql
CREATE TABLE design_backdrops (
    path_key TEXT PRIMARY KEY,          -- casefolded path
    file_stamp TEXT NOT NULL,           -- repr(file_version(path))
    backdrop TEXT NOT NULL              -- 'light' | 'dark'
);

CREATE TABLE template_swatches (
    path_key TEXT PRIMARY KEY,          -- casefolded photo path
    file_stamp TEXT NOT NULL,
    hex TEXT NOT NULL
);

CREATE TABLE pixel_digests (
    kind TEXT NOT NULL,                 -- 'photo' | 'design'
    path_key TEXT NOT NULL,
    file_stamp TEXT NOT NULL,
    digest TEXT NOT NULL,
    PRIMARY KEY (kind, path_key)
);

CREATE TABLE fit_digests (
    fit_key TEXT PRIMARY KEY,           -- cache key for (template, generation, quad, photo)
    fit_stamp TEXT NOT NULL,            -- file_version of fit .npz
    digest TEXT NOT NULL                -- 64-char sha256 digest
);

CREATE TABLE printify_catalog (
    cache_key TEXT PRIMARY KEY,         -- e.g. 'blueprints', 'blueprint:<id>:providers', 'variants:<bp>:<pp>'
    fetched_at REAL NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE market_search (
    query_key TEXT PRIMARY KEY,
    fetched_at REAL NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE market_stats (
    listing_id INTEGER PRIMARY KEY,
    fetched_at REAL NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE market_snapshots (
    listing_name TEXT PRIMARY KEY,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE listing_index (
    listing_name TEXT PRIMARY KEY,
    facts_key TEXT NOT NULL,            -- hash of WorkspaceFacts stamps
    etsy_state TEXT,                    -- nullable remote state string
    row_json TEXT NOT NULL,             -- serialized ListingRow summary (no full Listing re-parse needed)
    lead_picture_json TEXT,             -- serialized LeadPicture | null
    updated_at REAL NOT NULL
);

CREATE TABLE listing_index_deps (
    listing_name TEXT NOT NULL REFERENCES listing_index(listing_name) ON DELETE CASCADE,
    dep_kind TEXT NOT NULL,             -- 'file' | 'dir'
    dep_path TEXT NOT NULL,
    stamp_json TEXT NOT NULL,           -- serialized file_version / tree_version
    PRIMARY KEY (listing_name, dep_kind, dep_path)
);
```

### Module ownership in Phase 1

| Module | Current storage | SQLite replacement |
|---|---|---|
| `core/application/design_backdrops.py` | `.cache/design-backdrops/<sha>.txt` + `_BY_FILE` | Keep `_BY_FILE` fast RAM hit; persist misses in `design_backdrops` table (single query on cold start; no `.txt` files written) |
| `core/workspace/template_swatch.py` | `.cache/swatches/<sha>.txt` + `_SWATCH_CACHE` | Keep `_SWATCH_CACHE` RAM hit; persist in `template_swatches` |
| `core/preparation/scene_cache.py` (`RememberedDigests`) | `.cache/pixel-digests/<kind>-<sha>.json` | Read/write `pixel_digests` table keyed by `(kind, path_key)`; verify `file_stamp` before returning |
| `core/preparation/position_fits.py` | `_FIT_DIGESTS` RAM-only (cold-reads `.npz` on restart) | Persist `fit_digests` keyed by `fit_key` + `fit_stamp` so `plan_scene` avoids reading `.npz` across restarts |
| `core/clients/printify/catalog.py` | `.cache/catalog/*.json` | Read/write `printify_catalog` with the same TTL semantics |
| `core/market/cache.py`, `core/market/snapshot.py` | `.cache/market/{search,stats,snapshots}/*.json` | Read/write `market_search`, `market_stats`, `market_snapshots`; update `core/listing_artifacts.py` rename/delete to move/delete the `market_snapshots` row inside a transaction |
| `core/application/listing_reads.py` | RAM-only `_ROW_CACHE` + `_LOCK_IDS` | Two-level cache: RAM `_ROW_CACHE` first, then `listing_index` + `listing_index_deps` in `cache.db`. On cold start, load all `listing_index` rows + deps in 2 bulk `SELECT` queries, verify stamps via a single `os.scandir` pass per listing/workspace facts, and recompute only rows whose deps changed. Also serve `listing_lead_picture` directly from `lead_picture_json` when valid. |

### `listing_index` serialization note

`ListingRow` currently carries `listing: Listing | None` alongside computed `status`, `issues`,
`gestures`, `etsy_listing_id`, `printify_product_id`, `design_backdrop`, and `design_version`.
Inspecting every caller of `listing_rows()` / `listing_row()` (`server/api/listings.py`,
`core/application/listing_reads.py`, `core/engine/`): `server/api/listings.py:_summary()` reads
only `garment_profile`, representative `design` stem, `colour_count`, `section`, `kind`, and
the computed row fields. Storing a compact `ListingSummaryFacts` payload inside `row_json` (or
serializing the `Listing` model JSON when `listing` is needed by callers) guarantees zero
semantic drift; `row_json` stores the full `Listing.model_dump(mode="json")` (typically ~1.5
KiB per listing, ~180 KiB total for 118 listings) plus the computed `ListingRow` fields so
`ListingRow` reconstructs identically without touching any caller's signature, and avoids YAML
parsing and all 20+ validation checks on cache hit.

### `backup_run.EXCLUDES` additions (Phase 1)

Add `.cache/cache.db`, `.cache/cache.db-wal`, and `.cache/cache.db-shm` to
`core/application/backup_run.py:EXCLUDES` (and update `tests/core/behaviour/test_backup_excludes.py`).

## Phase 2: `.state/state.db`

### Schema (`user_version = 1`)

```sql
CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE kv_state (
    key TEXT PRIMARY KEY,               -- 'schedule' | 'receipts_sync' | 'intake_health' | 'follow_ups_sync' | 'extension_health' | 'send_watch'
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE push_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL
);

CREATE TABLE push_devices (
    id TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL UNIQUE,
    payload_json TEXT NOT NULL
);

CREATE TABLE push_notified (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL
);

CREATE TABLE batches (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    label TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_json TEXT NOT NULL          -- Batch metadata (template snapshot, settings, pending_add)
);

CREATE TABLE batch_rows (
    batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
    row_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    listing_name TEXT NOT NULL,
    payload_json TEXT NOT NULL,         -- Full BatchRow model JSON
    PRIMARY KEY (batch_id, row_id)
);
CREATE INDEX idx_batch_rows_listing ON batch_rows(listing_name);

CREATE TABLE proposals (
    listing_name TEXT PRIMARY KEY,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE orders (
    receipt INTEGER PRIMARY KEY,
    has_custom INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL          -- Full Order model JSON (ADR-0070)
);
CREATE INDEX idx_orders_custom ON orders(has_custom) WHERE has_custom = 1;

CREATE TABLE order_events (
    receipt INTEGER NOT NULL REFERENCES orders(receipt) ON DELETE CASCADE,
    seq INTEGER NOT NULL,               -- 1-based monotonic per receipt (matches SSE Last-Event-ID)
    at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    PRIMARY KEY (receipt, seq)
);

CREATE TABLE conversations (
    receipt INTEGER NOT NULL,
    seq INTEGER NOT NULL,               -- 1-based append order per receipt
    entry_kind TEXT NOT NULL,           -- 'message' | 'sent' | 'reading'
    message_id TEXT,                    -- Etsy message id when present, for dedupe lookups
    payload_json TEXT NOT NULL,
    PRIMARY KEY (receipt, seq)
);
CREATE INDEX idx_conversations_msg ON conversations(receipt, message_id) WHERE message_id IS NOT NULL;
```

**Why JSON document columns beside indexed key columns.** Every domain model in this repo is
already a strictly validated `pydantic` v2 `BaseModel` (`Order`, `OrderEvent`, `ConversationEntry`,
`Batch`, `BatchRow`, `Proposal`, `Device`). Keeping indexed scalar columns for the real lookup
keys (`receipt`, `seq`, `has_custom`, `listing_name`, `batch_id`, `endpoint`, `message_id`) and
storing the validated model JSON in `payload_json` gives:

- zero ORM/column-drift burden whenever a feature adds an optional field to `Order` or `BatchRow`;
- fast indexed lookups (`WHERE has_custom = 1`, `WHERE receipt = ? AND seq > ?` for SSE replay,
  `WHERE listing_name = ?` for listing rename/delete);
- atomic multi-table commits (`orders` + `order_events`, `batches` + `batch_rows`, listing
  rename updating `proposals` and `batch_rows` together).

### Module ownership in Phase 2

| Module | Current storage | SQLite replacement |
|---|---|---|
| `core/application/scheduler.py` | `.state/schedule.json` | `kv_state['schedule']` |
| `core/application/orders/intake.py` | `.state/receipts-sync.json`, `.state/intake-health.json` | `kv_state['receipts_sync']`, `kv_state['intake_health']` |
| `core/application/receipts/sync.py` (or follow-ups sync) | `.state/follow-ups-sync.json` | `kv_state['follow_ups_sync']` |
| `core/application/browser_extension.py` | `.state/extension-health.json` | `kv_state['extension_health']` |
| `core/application/receipts/send_watch.py` | `.state/send-watch.json` | `kv_state['send_watch']` |
| `core/push/{keys,devices,notifier}.py` | `.state/push/{vapid,devices,notified}.json` | `push_keys`, `push_devices`, `push_notified` |
| `core/batches/records.py` (`BatchStore`) | `.state/batches/<id>.json` (keeps `.state/batches/<id>/` for frozen templates & failed uploads) | `batches` + `batch_rows` tables; rename updates `batch_rows` atomically |
| `core/ai/proposals.py` (`ProposalStore`) | `.state/proposals/<listing>.json` | `proposals` table; `core/listing_artifacts.py` moves/deletes rows |
| `core/orders/store.py`, `core/orders/log.py` | `.state/orders/<receipt>/{order.json,events.jsonl}` (keeps binary dirs under `.state/orders/<receipt>/`) | `orders` + `order_events` tables; `seq` assigned atomically inside `BEGIN IMMEDIATE` (`COALESCE(MAX(seq), 0) + 1`), eliminating torn-tail JSONL parsing and SSE full-file rescans |
| `core/conversations/store.py` | `.state/conversations/<receipt>.jsonl` | `conversations` table; `load`, `append`, `redact` keep their exact signatures and dedupe/linking rules, running atomically in `BEGIN IMMEDIATE` |

### Backup, restore and retention mechanics

1. **Exclusions (`core/application/backup_run.py:EXCLUDES`):**
   Add `.state/state.db`, `.state/state.db-wal`, and `.state/state.db-shm` alongside
   `.cache/cache.db*`.
2. **Pre-backup snapshot (`BackupRunner`):**
   Inside `BackupRunner`, after pausing background jobs via `JobGate` and immediately before
   calling `repository.backup(...)`, if `workspace.state_db_file().is_file()`, call
   `backup_sqlite(workspace.state_db_file(), workspace.state_snapshot_file())`. `restic` backs
   up `.state/state.snapshot.db` as one guaranteed-consistent file even if a CLI process or HTTP
   request reads `state.db` concurrently.
3. **Restore promotion (`core/application/backup_restore.py` & `core/workspace/sqlite.py`):**
   - After `repository.restore(...)` succeeds in `PreparedRestore.run()`, if
     `target / ".state" / "state.snapshot.db"` exists and `target / ".state" / "state.db"` does
     not, rename it to `state.db`.
   - `state_db(workspace)` performs the same promotion on first open so manual `restic restore`
     works identically.
4. **Removal of `restic rewrite` history scrubbing:**
   - Delete `core/application/backup_rewrites.py`, `layout.BACKUP_REWRITES_FILE`,
     `Workspace.backup_rewrites_file()`, and the rewrite hook in `backup_run.py` /
     `backup_overview.py` (and `restic.py` rewrite method if unused elsewhere; check callers).
   - Keep `core/application/orders/retention.py` clearing live buyer files (`photo/`,
     `versions/`, `proofs/`, design-run non-record files, Printify product) and redacting
     conversation words in `state.db` 90 days after delivery/cancellation, without enqueueing
     backup rewrites.

### Simulator workspace copy (`core/application/simulator/workspace_copy.py`)

- When copying `live` to `copy`:
  - Ignore `.cache/cache.db*` during `shutil.copytree`, then call
    `backup_sqlite(live_cache_db, copy_cache_db)` if `live_cache_db.is_file()` so the simulator
    starts with a clean, consistent warm cache.
  - In `_copy_kept_records(live, copy)`:
    1. Copy `.state/batches/<id>/` asset subdirectories (frozen templates & failed uploads).
    2. If `live` has `.state/state.db`, export only `batches`, `batch_rows`, and `proposals`
       rows into `copy`'s fresh `.state/state.db` (setting `meta['legacy_imported'] = '1'` so
       the simulator never triggers legacy import). Real orders, conversations, push
       keys/devices and watermarks stay completely out of the simulator.

### Automatic idempotent startup importer (`core/application/state_import.py`)

Runs via `ensure_state_imported(workspace)` on server lifespan startup (and CLI entrypoints
that read `.state/` records):

1. Check `meta['legacy_imported']`. If present, finish any pending archive (step 8) and return
   without scanning; with none pending this takes <1 ms.
2. Detect whether any legacy `.state/` JSON/JSONL records exist (`orders/*/order.json`,
   `orders/*/events.jsonl`, `conversations/*.jsonl`, `batches/*.json`, `proposals/*.json`,
   `push/*.json`, `schedule.json`, `receipts-sync.json`, `intake-health.json`,
   `follow-ups-sync.json`, `extension-health.json`, `send-watch.json`).
3. If none exist (fresh workspace), set `meta['legacy_imported'] = '1'` and return.
4. Otherwise, inside **one `BEGIN IMMEDIATE` transaction** on `.state/state.db`:
   - Parse and insert every legacy record using `INSERT OR IGNORE` (idempotent on retry),
     preserving `seq` order for `order_events` and `conversations` and skipping any malformed
     torn tail line with the same rule `OrderLog`/`ConversationStore` already use.
   - Set `meta['legacy_imported'] = utc_now().isoformat()`.
   - `COMMIT`.
5. Only **after** the transaction commits, move the imported legacy JSON/JSONL files into
   `.state/legacy-backup/<YYYYMMDDTHHMMSSZ>/` (preserving relative paths, leaving binary
   folders like `.state/orders/<receipt>/photo/` and `.state/batches/<id>/` in place!).
6. If any step before commit raises, the transaction rolls back cleanly and zero legacy files
   are moved. A file or folder that can't be read raises: skipping it would mark its records
   imported.
7. A file not wholly imported (a malformed record, or rows `state.db` already holds) is never
   archived. It stays in place, listed in `meta['legacy_import_kept']`, and every start logs it.
8. The files to move are committed with the rows as `meta['legacy_archive_pending']`, removed
   once all have moved, so the next start finishes an archive a crash interrupted.
9. When retention clears an order it also deletes that receipt's files from
   `.state/legacy-backup/`, which hold the buyer's words.

## Import Linter & testing invariants

- `core/workspace/sqlite.py` and `core/workspace/state_import.py` live in `core/workspace` (or
  `state_import.py` in `core/application/` if it imports `core/orders`, `core/batches`,
  `core/conversations`, `core/push`, `core/ai` — **yes!** `core/workspace` must stay below
  those packages per `docs/architecture.md` and `lint-imports`! Put `state_import.py` in
  `core/application/state_import.py` so `core/workspace` never imports domain packages!).
- Every test fixture that creates a temporary `Workspace` closes SQLite handles on teardown so
  Windows `tmp_path` cleanup never raises `PermissionError`.
- Benchmark test in Phase 1 verifies cold-start `listing_rows()` against a 50-listing fixture
  workspace skips YAML parsing on warm `cache.db` and immediately detects an external
  `listing.yaml` edit.
- Round-trip test in Phase 2 verifies a realistic legacy workspace with orders, events,
  conversations, batches, proposals, push devices and watermarks imports cleanly, archives
  originals under `.state/legacy-backup/`, backs up via `sqlite3.backup()`, restores into a
  sibling directory, and promotes `state.snapshot.db -> state.db` on open.
