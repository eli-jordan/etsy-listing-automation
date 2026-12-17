# SQLite workspace storage implementation plan

Written 2026-12-17 from the [specification](spec.md), the
[technical design](technical-design.md) and
[ADR-0076](../../adr/0076-store-workspace-state-and-caches-in-sqlite.md). Status: ready for
`/implement-stack` on stack base `feat/sqlite-storage-0-docs`. This plan owns the delivery
order:

- **spec.md** owns requirements, boundaries and invariants;
- **technical-design.md** owns the SQLite helper, schemas, module mappings, backup/restore
  and importer mechanics;
- **ADR-0076** records the architectural rationale and amends ADRs 0063, 0069, 0070 and 0071.

Cite their sections rather than restating them. There are no UI changes, so there is no
interactions document or UI mockup.

## Decisions

| Id | Decision |
|---|---|
| P0 | Use the implement-stack skill's difficulty table and headroom check (`provider-limits.mjs`) to choose each PR's delegate model. At most 6 local delegates at once. |
| P1 | Strict two-phase split: Phase 1 (PRs 1–3) lands `.cache/cache.db` first for the cold-start performance win with zero durable-state risk; Phase 2 (PRs 4–8) lands `.state/state.db`, `sqlite3.backup()` snapshots, `backup_rewrites` removal, store migrations and the automatic startup importer. Every PR is mergeable on its own. |
| P2 | Never touch the live workspace (`C:\Users\Admin\naturally-inked-studio-workspace`) or the sim workspace. Tests run on `tests/fixtures/workspace/` copied to `tmp_path` with `env -u ETSY_LISTINGS_ROOT`. |
| P3 | Every test fixture that opens a SQLite DB closes workspace handles (`close_workspace_dbs`) during teardown so Windows `tmp_path` cleanup and `remove_tree` never hit open-file `PermissionError`. |
| P4 | Zero render or deploy drift: stock and custom render `input_hash`, scene identities, golden PNGs, `state.lock.json` semantics, and comment-preserving YAML writes (ADR-0055) must remain unchanged across every PR. |
| P5 | Keep existing domain store public interfaces (`OrderStore`, `OrderLog`, `ConversationStore`, `BatchStore`, `ProposalStore`, `DeviceStore`, `RememberedDigests`, `PositionFits`, `listing_rows`) intact so routes, engine stages and UI stay untouched. |
| P6 | `core/workspace/sqlite.py` uses Python stdlib `sqlite3` only (zero new runtime dependencies) and stays below domain packages so all Import Linter contracts remain kept. `state_import.py` lives in `core/application/state_import.py`. |
| P7 | The stack base is PR 0 (`feat/sqlite-storage-0-docs`), branched from `perf/speed-up-slow-pages` (`5c045a509`, PR #524) once PR #524 merges or stacked directly on it, since PR 3 builds on PR #524's `_ROW_CACHE`, `lead_picture`, `design_version`, and `PositionFits.ensure_digest`. |
| P8 | The GitHub e2e workflow (G4) runs once on the top of Phase 1 (PR 3) and once on the top of Phase 2 (PR 8), serialised per the skill's e2e rule. If e2e fails, bisect down the stack. |

## Delivery sequence

Commit `spec.md`, `technical-design.md`, this plan, `ADR-0076`, the amendments on ADRs 0063,
0069, 0070 and 0071, `docs/adr/README.md`, and the `docs/README.md` row as PR 0. That commit is
the stack base. Each PR branches from the preceding tip.

| PR | Title | Difficulty | Branch |
|---|---|---|---|
| 0 | Stack base: SQLite spec, technical design, plan and ADR-0076 | — | `feat/sqlite-storage-0-docs` |
| 1 | Shared SQLite layer and `.cache/cache.db` metadata caches | hard | `feat/sqlite-storage-1-cache-core` |
| 2 | Printify catalog and market research caches in `cache.db` | standard | `feat/sqlite-storage-2-catalog-market` |
| 3 | Persistent `listing_index` in `cache.db` with stat-stamped revalidation | hard | `feat/sqlite-storage-3-listing-index` |
| 4 | `.state/state.db` foundation, backup snapshots, restore promotion and removing `backup_rewrites` | hard | `feat/sqlite-storage-4-state-backup` |
| 5 | Watermarks, health, schedule and push records in `state.db` | standard | `feat/sqlite-storage-5-watermarks-push` |
| 6 | Batches and AI proposals in `state.db` plus simulator table copy | standard | `feat/sqlite-storage-6-batches-proposals` |
| 7 | Orders, order events and buyer conversations in `state.db` | hard | `feat/sqlite-storage-7-orders-conversations` |
| 8 | Automatic idempotent startup importer and docs sync | hard | `feat/sqlite-storage-8-importer-docs` |

Size: aim for under about 1,500 changed lines per PR. A PR that cannot fit splits at a clean
module seam agreed with the orchestrator.

### PR 0 — Stack base: SQLite spec, technical design, plan and ADR-0076

Not implemented by a delegate; committed on `feat/sqlite-storage-0-docs` and opened as the
stack's base PR.

Scope:

- `docs/features/sqlite-storage-20261217/{spec.md,technical-design.md,plan.md}`.
- `docs/adr/0076-store-workspace-state-and-caches-in-sqlite.md`, row in `docs/adr/README.md`,
  and amendment notes in ADRs 0063, 0069, 0070 and 0071.
- *SQLite workspace storage* row in `docs/README.md`.

Exit when: the PR is open and G1 and G3 pass on it.

### PR 1 — Shared SQLite layer and `.cache/cache.db` metadata caches

Spec: *Storage boundary*, *Cold-start performance*. Technical design: *Shared SQLite layer*,
*Workspace layout*, *Phase 1: `.cache/cache.db`* (`design_backdrops`, `template_swatches`,
`pixel_digests`, `fit_digests`), *`backup_run.EXCLUDES` additions*. Decisions P1, P3, P4, P6.

Scope:

- `core/workspace/sqlite.py`: `WorkspaceDb`, `cache_db(workspace)`, `backup_sqlite`,
  `close_workspace_dbs`, `close_all_dbs`, WAL + `busy_timeout = 5000` + `synchronous = OFF` +
  `BEGIN IMMEDIATE` + `PRAGMA user_version` migrations, corrupt-cache auto-recreate.
- `core/workspace/layout.py` and `workspace.py`: add `CACHE_DB_FILE`, remove unused `RUNS_DB`,
  add `Workspace.cache_db_file()`; wire `close_all_dbs()` into `server/api/app.py` lifespan
  shutdown and `tests/conftest.py` fixture teardown (P3).
- Move `core/application/design_backdrops.py`, `core/workspace/template_swatch.py`,
  `core/preparation/scene_cache.py` (`RememberedDigests`), and
  `core/preparation/position_fits.py` (`fit_digests`) onto `cache.db` while keeping their
  in-process fast paths and public APIs unchanged.
- Add `.cache/cache.db`, `.cache/cache.db-wal`, `.cache/cache.db-shm` to
  `core/application/backup_run.py:EXCLUDES` and update `tests/core/behaviour/test_backup_excludes.py`.
- Snapshot `.cache/cache.db` cleanly via `backup_sqlite` in
  `core/application/simulator/workspace_copy.py` (ignoring live `.cache/cache.db*` during
  `shutil.copytree`).

Exit when:

- unit tests cover `WorkspaceDb`: WAL pragmas, `PRAGMA user_version` migrations, `BEGIN
  IMMEDIATE` rollback on exception, concurrent multi-thread reads/writes, corrupt `cache.db`
  auto-recovery, and Windows `remove_tree` succeeding after `close_workspace_dbs`;
- `design_backdrops`, `template_swatch`, `RememberedDigests` and `PositionFits.ensure_digest`
  persist across clearing in-process caches (simulating a restart), invalidate when a file's
  `file_version` changes, and write zero files into `.cache/{design-backdrops,swatches,pixel-digests}/`;
- `workspace_copy.prepare` produces a valid `.cache/cache.db` with no `-wal`/`-shm` artifacts;
- G1 and G3 pass.

### PR 2 — Printify catalog and market research caches in `cache.db`

Spec: *Cold-start performance*. Technical design: *Phase 1: `.cache/cache.db`*
(`printify_catalog`, `market_search`, `market_stats`, `market_snapshots`). Decisions P4, P5.

Scope:

- Migrate `core/clients/printify/catalog.py` disk cache from `.cache/catalog/*.json` to
  `cache.db`'s `printify_catalog` table, keeping TTL and offline fallback semantics identical.
- Migrate `core/market/cache.py` and `core/market/snapshot.py` from
  `.cache/market/{search,stats,snapshots}/*.json` to `market_search`, `market_stats`, and
  `market_snapshots` in `cache.db`.
- Update `core/listing_artifacts.py` so listing rename, wipe and pending delete move or delete
  the listing's `market_snapshots` row in `cache.db`.

Exit when:

- existing Printify catalog cache, market cache, market snapshot, and listing artifact tests
  pass without writing JSON files under `.cache/catalog/` or `.cache/market/`;
- listing rename moves the `market_snapshots` row to the new name and listing delete removes
  it;
- wiping `.cache/cache.db` cleanly falls back to cache misses with no errors;
- G1 and G3 pass.

### PR 3 — Persistent `listing_index` in `cache.db` with stat-stamped revalidation

Spec: *External edit visibility*, *Cold-start performance*. Technical design: *Phase 1:
`.cache/cache.db`* (`listing_index`, `listing_index_deps`, *`listing_index` serialization note*).
Decisions P4, P5, P8.

Scope:

- Add `listing_index` and `listing_index_deps` persistence behind
  `core/application/listing_reads.py` (`listing_rows`, `listing_row`, `listing_lead_picture`):
  bulk-load persisted rows and dependency stamps in two queries on cold start, validate against
  current `facts_key`, `etsy_state`, and `(path, mtime_ns, size)` stamps from `os.scandir`, and
  recompute only stale or missing listings.
- Persist `lead_picture_json` beside each indexed row so `GET /api/batches/{id}` serves
  `lead_picture` on cold start without parsing `listing.yaml`.
- Clean up deleted/renamed listings from `listing_index` in `core/listing_artifacts.py` (and
  prune orphaned rows during `listing_rows`).

Exit when:

- a cold-start test (clearing `_ROW_CACHE` and `_LOCK_IDS`, reading from warm `cache.db`)
  proves `listing_rows()` and `listing_lead_picture()` return identical results with zero
  `workspace.load_listing` / YAML parse calls for unchanged listings;
- modifying `listing.yaml`, `state.lock.json`, a referenced `common-copy` file, `design`,
  `shop.yaml`, or `template.yaml` externally on disk immediately invalidates and recomputes
  only the affected rows on the very next read;
- deleting `.cache/cache.db` transparently rebuilds the index;
- G1, G2, G3 and G4 (Phase 1 top-of-stack e2e) pass.

### PR 4 — `.state/state.db` foundation, backup snapshots, restore promotion and removing `backup_rewrites`

Spec: *Backup, restore and 90-day retention*. Technical design: *Shared SQLite layer*, *Phase 2:
`.state/state.db`* (base `meta` table + `state_db(workspace)`), *Backup, restore and retention
mechanics*. Decisions P1, P3, P6.

Scope:

- Extend `core/workspace/sqlite.py` with `state_db(workspace)` (`synchronous = FULL`, WAL,
  `busy_timeout = 5000`, `PRAGMA user_version` migrations, automatic `.state/state.snapshot.db`
  -> `.state/state.db` promotion on open, explicit error pointing to `backup restore` on
  corruption).
- `core/workspace/layout.py` and `workspace.py`: add `STATE_DB_FILE`, `STATE_SNAPSHOT_FILE`,
  `LEGACY_BACKUP_DIR`; remove `BACKUP_REWRITES_FILE` and `Workspace.backup_rewrites_file()`.
- `core/application/backup_run.py`: add `.state/state.db`, `.state/state.db-wal`,
  `.state/state.db-shm` to `EXCLUDES`; run `backup_sqlite(state_db_file, state_snapshot_file)`
  during the backup pause immediately before `repository.backup(...)`; remove rewrite execution
  hooks.
- `core/application/backup_restore.py`: promote `state.snapshot.db` -> `state.db` after
  `repository.restore(...)` completes.
- Delete `core/application/backup_rewrites.py` and remove backup-rewrite calls from
  `core/application/orders/retention.py`, `backup_overview.py`, and unused `restic` rewrite
  helpers (keeping live 90-day buyer-file deletion and conversation redaction intact).

Exit when:

- tests verify `BackupRunner` produces `.state/state.snapshot.db` via `sqlite3.backup()` even
  while another connection holds a read transaction open on `state.db`, and `EXCLUDES` omits
  live `state.db*`;
- tests verify both `PreparedRestore.run()` and opening `state_db()` on a manually restored
  directory promote `state.snapshot.db` -> `state.db` cleanly;
- tests verify 90-day retention still deletes buyer photos/versions/proofs/run files and
  redacts custom conversations while no longer creating `.state/backup-rewrites.json` or
  calling `restic rewrite`;
- G1 and G3 pass.

### PR 5 — Watermarks, health, schedule and push records in `state.db`

Spec: *Operational state guarantees*. Technical design: *Phase 2: `.state/state.db`*
(`kv_state`, `push_keys`, `push_devices`, `push_notified`). Decision P5.

Scope:

- Add `kv_state`, `push_keys`, `push_devices`, and `push_notified` tables to `state.db`
  migrations.
- Move `.state/schedule.json` (`core/application/scheduler.py`),
  `.state/receipts-sync.json` & `.state/intake-health.json`
  (`core/application/orders/intake.py`), `.state/follow-ups-sync.json`,
  `.state/extension-health.json` (`core/application/browser_extension.py`), and
  `.state/send-watch.json` (`core/application/receipts/send_watch.py`) onto `kv_state`.
- Move `core/push/keys.py`, `core/push/devices.py`, and `core/push/notifier.py` onto
  `push_keys`, `push_devices`, and `push_notified`, preserving endpoint uniqueness and
  redacted logging.

Exit when:

- every existing scheduler, intake, follow-up sync, extension health, send-watch and push test
  passes using `state.db` with zero JSON writes to those legacy `.state/` paths;
- concurrent writes to `kv_state` and `push_devices` commit cleanly under `BEGIN IMMEDIATE`;
- G1 and G3 pass.

### PR 6 — Batches and AI proposals in `state.db` plus simulator table copy

Spec: *Operational state guarantees*, *Simulator workspace copy*. Technical design: *Phase 2:
`.state/state.db`* (`batches`, `batch_rows`, `proposals`), *Simulator workspace copy*.
Decision P5.

Scope:

- Add `batches`, `batch_rows` (with `idx_batch_rows_listing`), and `proposals` tables to
  `state.db`.
- Migrate `core/batches/records.py` (`BatchStore`) to `batches` + `batch_rows` while keeping
  `.state/batches/<id>/` directories for frozen listing-template files and failed uploads.
  Listing rename updates matching `batch_rows` atomically.
- Migrate `core/ai/proposals.py` (`ProposalStore`) to `proposals`; update
  `core/listing_artifacts.py` rename/delete/pending-delete to move/remove proposal rows in
  `state.db`.
- Update `core/application/simulator/workspace_copy.py` so `_copy_kept_records` copies
  `.state/batches/<id>/` asset folders and exports only `batches`, `batch_rows`, and
  `proposals` rows into the simulator's fresh `.state/state.db` (marking `meta['legacy_imported']`).

Exit when:

- all batch staging, confirm, review, retry, rename, delete, and AI proposal tests pass using
  `state.db`;
- `workspace_copy.prepare` copies batches and proposals into the simulator's `state.db` while
  proving zero `orders`, `conversations`, `push_*`, or `kv_state` rows leak into the copy;
- G1 and G3 pass.

### PR 7 — Orders, order events and buyer conversations in `state.db`

Spec: *Operational state guarantees*, *Backup, restore and 90-day retention*. Technical design:
*Phase 2: `.state/state.db`* (`orders`, `order_events`, `conversations`). Decision P5.

Scope:

- Add `orders` (with `idx_orders_custom`), `order_events`, and `conversations` (with
  `idx_conversations_msg`) tables to `state.db`.
- Migrate `core/orders/store.py` (`OrderStore`) and `core/orders/log.py` (`OrderLog`) to
  `orders` and `order_events`, keeping binary attachment folders under
  `.state/orders/<receipt>/{photo,versions,proofs,print,runs}/` on disk. Assign 1-based `seq`
  atomically inside `BEGIN IMMEDIATE` and serve `OrderEventLog` SSE replay via
  `WHERE receipt = ? AND seq > ? ORDER BY seq`.
- Migrate `core/conversations/store.py` (`ConversationStore`) to `conversations`, preserving
  deduplication by Etsy `message_id`, hand-sent linking, and 90-day `redact()` updating
  message payloads in place inside `state.db`.

Exit when:

- every order, custom-order, follow-up, conversation, timeline, SSE stream, and retention test
  passes using `state.db`, with zero `order.json`, `events.jsonl` or `conversations/*.jsonl`
  writes;
- `OrderStore.all_custom()` queries `WHERE has_custom = 1` without scanning regular orders;
- `ConversationStore.redact()` clears buyer message text in `state.db` while keeping sender,
  timestamp and reading entries intact;
- G1 and G3 pass.

### PR 8 — Automatic idempotent startup importer and docs sync

Spec: *Upgrade and rollback*. Technical design: *Automatic idempotent startup importer*.
Decisions P2, P3, P6, P8.

Scope:

- `core/application/state_import.py`: implement `ensure_state_imported(workspace)` performing
  the one-time transactional import of all legacy `.state/` JSON/JSONL records (`orders`,
  `order_events`, `conversations`, `batches`, `batch_rows`, `proposals`, `push_*`, `kv_state`)
  into `.state/state.db`, then archiving imported legacy files into
  `.state/legacy-backup/<UTC-timestamp>/` only after commit.
- Wire `ensure_state_imported` into `server/api/app.py` lifespan startup and CLI commands that
  read `.state/` records before touching `state.db`.
- Update `docs/architecture.md` and `AGENTS.md` to document `core/workspace/sqlite.py`,
  `.cache/cache.db`, `.state/state.db`, `.state/state.snapshot.db`, and
  `core/application/state_import.py`.

Exit when:

- a comprehensive integration test builds a populated pre-SQLite workspace fixture (containing
  custom and regular orders with `events.jsonl`, conversations with dedupe/readings, batches
  with frozen assets, proposals, push keys/devices/notified, and all 6 watermark/health JSON
  files), runs `ensure_state_imported`, and proves:
  1. every record reads back identically through the domain stores;
  2. binary folders (`.state/orders/<r>/photo/`, `.state/batches/<id>/`) remain in place;
  3. legacy JSON/JSONL files are archived intact under `.state/legacy-backup/<timestamp>/`;
  4. re-running `ensure_state_imported` is a fast no-op;
  5. simulating a mid-transaction crash rolls back `state.db` and leaves all legacy files in
     place for a clean retry;
- full backup -> restore -> `state_db` promotion round-trip passes on the imported workspace;
- G1, G2, G3 and G4 (Phase 2 top-of-stack e2e) pass.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes (with `PYTEST_XDIST_AUTO_NUM_WORKERS=4` and `env -u ETSY_LISTINGS_ROOT`). |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui`. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Run on PR 3 and PR 8 (P8). |

## Follow-ups

- Once the live workspace has run cleanly on `.state/state.db` through one backup cycle, the
  seller can delete `.state/legacy-backup/` and any leftover legacy `.cache/` metadata folders
  (`.cache/{design-backdrops,swatches,pixel-digests,catalog,market}/`).
- If `receipts.listed()` (the one-minute push notifier sweep) grows slow as historical orders
  accumulate, add a persisted `needs_you` index column on `orders` updated inside
  `OrderStore.save`.
