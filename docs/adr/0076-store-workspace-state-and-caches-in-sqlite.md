# ADR-0076: Store workspace state and metadata caches in SQLite

Status: accepted. First recorded 2026-12-17. Amends [ADR-0063](0063-keep-custom-orders-as-workspace-records.md),
[ADR-0069](0069-keep-the-buyer-conversation-in-one-record-per-receipt.md),
[ADR-0070](0070-keep-one-order-record-per-receipt.md) and
[ADR-0071](0071-keep-app-records-in-state-derived-data-in-cache.md).

The workspace has outgrown one-file-per-record JSON/JSONL persistence and process-local
caches. A workspace with ~120 listings holds hundreds of tiny metadata cache files across
`.cache/` (`pixel-digests`, `design-backdrops`, `swatches`, `catalog`, `market`), more than
twenty separate in-process `BoundedCache` instances that cold-start on every restart, and a
dozen custom JSON/JSONL stores with per-file locks under `.state/`. Every restart re-parses
and re-validates every `listing.yaml` and `state.lock.json` on the first request.

ADR-0063 and ADR-0070 rejected SQLite while workspaces still lived in cloud-synced folders
where WAL files risk corruption, and while the app had only a handful of files. ADR-0060
moved workspaces onto local disk with coordinated `restic` backups, removing the cloud-sync
constraint.

The app now uses **two SQLite databases** through Python's standard-library `sqlite3` module,
sharing one thin workspace helper (`core/workspace/sqlite.py`):

| Store | Path | Durability & backup | Holds |
|---|---|---|---|
| Derived cache & index DB | `.cache/cache.db` | Disposable (`synchronous = OFF`), excluded from `restic` | Persistent `listing_index` (cached `ListingRow`, issues, `lead_picture`, lock summary + file-stat deps), `design_backdrops`, `template_swatches`, `pixel_digests`, `fit_digests`, `printify_catalog`, `market_search`, `market_stats`, `market_snapshots` |
| Operational state DB | `.state/state.db` | Crash-safe (`synchronous = FULL`), snapshotted via `sqlite3.backup()` to `.state/state.snapshot.db` before `restic` runs | `orders`, `order_events`, `conversations`, `batches`, `batch_rows`, `proposals`, `push_keys`, `push_devices`, `push_notified`, and `kv_state` (schedule, sync watermarks, health, send watch) |

**What stays on the filesystem.** Seller-edited YAML (`shop.yaml`, `settings.yaml`,
`listing.yaml`, `template.yaml`, `garment-profiles/`, `pricing-plans/`, `listing-templates/`,
`common-copy/`, `graphic-components/`, `listings/<name>/layers/`), deploy lockfiles
(`listings/<name>/state.lock.json`), and all binary assets (designs, mockup photos, renders,
previews, `.cache/scenes/`, `.cache/scene-previews/`, `.cache/thumbnails/`, `.npy` maps,
videos, batch frozen-template assets, and order `photo/`/`versions/`/`proofs/`/`print/`/`runs/`
files) remain plain files. Keeping YAML on disk preserves ADR-0055's comment-preserving edits,
git diffs, and direct human/agent inspection. Keeping `state.lock.json` beside `listing.yaml`
preserves `core/engine`'s self-contained crash recovery while `cache.db` indexes its summary
fields. Keeping binaries on disk preserves `FileResponse` range streaming for video, `restic`
content deduplication, and 90-day live file cleanup.

**Two databases rather than one.** Read speed is identical, and both files share one helper.
Splitting `.cache/cache.db` from `.state/state.db` preserves three invariants without special
cases: wiping `.cache/` stays safe (ADR-0071), cache writes (`synchronous = OFF`) never contend
with durable state commits (`synchronous = FULL`) on SQLite's single-writer lock, and `restic`
excludes `.cache/cache.db*` so cache churn never dirties backups.

**External YAML edit detection.** Because humans and AI agents edit YAML and design files
directly on disk, `listing_index` stores `(path, mtime_ns, size)` dependency stamps and
reconciles them with a fast `os.scandir` check on read. A background filesystem watcher
(`watchdog`) was rejected: it adds a dependency, has Windows rename-storm edge cases, and
still requires a startup scan for edits made while the server was stopped.

**Backup consistency and retention.** Both databases use WAL mode with `busy_timeout = 5000`
and `BEGIN IMMEDIATE` write transactions so concurrent CLI runs (`etsy-listings plan`/`apply`)
and the server coexist safely. `JobGate` pauses background jobs during backup, not interactive
HTTP requests or CLI processes, so an in-place `PRAGMA wal_checkpoint(TRUNCATE)` can leave
frames in `-wal` if a reader overlaps. Instead, `BackupRunner` runs `sqlite3.backup()` from
`.state/state.db` to `.state/state.snapshot.db` before `restic backup`, while excluding live
`.state/state.db*` and `.cache/cache.db*`. On restore and on DB open at startup, a restored
workspace with `.state/state.snapshot.db` and no `.state/state.db` promotes the snapshot
automatically.

Because `restic rewrite --exclude` operates at file granularity and cannot scrub individual
rows from historical snapshots of a SQLite file, this decision removes `restic` history
rewriting (`core/application/backup_rewrites.py`). Live 90-day buyer-data cleanup stays in
place: `retention.py` continues deleting buyer photos, versions, proofs, and run files on disk
and redacting custom-order conversation text inside `.state/state.db`, while older backup
snapshots age out on the normal `restic` retention schedule.

**Why stdlib `sqlite3` over SQLAlchemy or SQLModel.** The schema has roughly a dozen local
tables with straightforward key and index lookups mapped to existing `pydantic` v2 models and
frozen dataclasses. Standard-library `sqlite3` adds zero runtime dependencies, keeps strict
`mypy` clean, and exposes WAL, `busy_timeout`, `BEGIN IMMEDIATE`, `PRAGMA user_version`, and
`sqlite3.backup()` directly.

**Considered options.**

- *One database (`.state/app.db`) for both cache and state.* Rejected: breaks safe `.cache/`
  wipes (ADR-0071), forces backups to snapshot cache churn, and shares one write lock between
  disposable caches and durable transactions.
- *Derived `.cache/cache.db` only, leaving `.state/` as JSON/JSONL forever.* Rejected as the
  final state: delivers the cold-start gain, but leaves the bespoke JSON/JSONL stores,
  per-file locking, and multi-file consistency burden intact. Instead, the rollout is phased so
  `.cache/cache.db` lands first for immediate cold-start performance with low risk, followed by
  `.state/state.db`.
- *Moving seller YAML into SQLite too.* Rejected: breaks ADR-0055, hand-editing, git diffs,
  and agent skills that read and write `listing.yaml`.
- *Explicit CLI migration command for `.state/state.db`.* Rejected in favour of an automatic,
  idempotent, transactional startup import that archives legacy `.state/` JSON/JSONL files under
  `.state/legacy-backup/<timestamp>/`, avoiding a manual stop-and-migrate step while keeping an
  untouched rollback copy.

**Consequences.** Every store owner opens databases through `core/workspace/sqlite.py` and
explicitly closes handles in teardown paths on Windows before `remove_tree`. The simulator's
workspace copy (`core/application/simulator/workspace_copy.py`) copies `batches`, `batch_rows`,
and `proposals` rows from live `.state/state.db` into the simulator's `.state/state.db` (plus
batch directories) while leaving out real orders, conversations, push keys/devices, and sync
watermarks, and snapshots `.cache/cache.db` cleanly via `sqlite3.backup()`. The feature
documents live under `docs/features/sqlite-storage-20261217/`.
