# SQLite workspace storage

Status: agreed with the seller 2026-12-17. Not yet implemented. The
[technical design](technical-design.md) owns schema, module boundaries and backup/migration
mechanics, the [plan](plan.md) owns the stacked PR delivery order, and
[ADR-0076](../../adr/0076-store-workspace-state-and-caches-in-sqlite.md) records the
architectural rationale.

**No UI changes.** Every HTTP route shape, SPA screen, CLI command and seller-visible workflow
stays the same, so there is no separate interactions document or UI mockup.

## Why

The workspace currently spreads metadata and operational state across hundreds of tiny JSON and
JSONL files under `.cache/` and `.state/`, backed by more than twenty process-local
`BoundedCache` instances. On every server restart:

- the first `GET /api/listings` re-parses and re-validates every `listing.yaml` and
  `state.lock.json` (118+ listings on the live shop);
- derived metadata caches (`design-backdrops`, `pixel-digests`, `swatches`, `fit-digests`,
  `catalog`, `market`) scatter hundreds of small files and bespoke invalidation rules across
  `.cache/`;
- operational records under `.state/` (orders, events, conversations, batches, proposals, push
  subscriptions, schedule, sync watermarks, health) each maintain their own atomic-JSON or
  JSONL reader, writer, torn-tail handling and per-file locking.

Now that workspaces live on local disk with coordinated `restic` backups (ADR-0060), SQLite is
safe to use and solves both cold-start latency and storage boilerplate.

## Storage boundary

Data stays split into four tiers. Only derived metadata caches and app-owned structured records
move into SQLite; seller-authored configuration, deploy lockfiles and binary files remain plain
files on disk.

| Tier | Where it lives | Owned by | Wipeable / backed up |
|---|---|---|---|
| Seller-edited YAML & copy | `shop.yaml`, `settings.yaml`, `exceptions.yaml`, `listings/<name>/listing.yaml`, `listings/<name>/layers/`, `mockup-templates/<name>/template.yaml`, `garment-profiles/`, `pricing-plans/`, `listing-templates/`, `common-copy/`, `graphic-components/`, `prompts/` | Seller and agents (ADR-0055 round-trip edits preserved) | Backed up; never auto-wiped |
| Deploy lockfiles | `listings/<name>/state.lock.json` | `core/engine` (summary mirrored into `.cache/cache.db`) | Backed up; stays beside `listing.yaml` |
| Binary assets & rendered media | `designs/`, `mockup-templates/*/*.png`, `common-media/`, `stickers/`, `.cache/scenes/`, `.cache/scene-previews/`, `.cache/renders/`, `.cache/previews/`, `.cache/thumbnails/`, `.cache/preparation/`, `.cache/position-fits/`, `.cache/ai-images/`, `.state/batches/<id>/` frozen assets, `.state/orders/<receipt>/{photo,versions,proofs,print,runs}/` | Filesystem (streamed by `FileResponse`, deduplicated by `restic`) | `.state/` assets backed up; `.cache/` assets disposable |
| Derived metadata & index DB | `.cache/cache.db` | App (`core/workspace/sqlite.py`) | Disposable, excluded from `restic`, rebuilt automatically if absent or corrupt |
| Operational state DB | `.state/state.db` | App (`core/workspace/sqlite.py`) | Durable, snapshotted cleanly to `.state/state.snapshot.db` before every `restic` backup |

## External edit visibility

Humans and AI agents continue to edit YAML files, designs, common copy, garment profiles,
pricing plans and mockup templates directly on disk.

- Every cached listing row and derived metadata entry records the `(path, mtime_ns, size)`
  stamps of the workspace files it depends on.
- On read, the app reconciles those stamps with a fast directory scan (`os.scandir`) and
  recomputes only the rows whose inputs changed.
- An external edit made while the server is running or stopped must be visible on the next read
  without restarting the server or clearing `.cache/`.

## Cold-start performance

- On a warm `.cache/cache.db` after a server restart, `GET /api/listings` and
  `GET /api/batches/{id}` serve unchanged rows from `listing_index` without re-parsing
  `listing.yaml`, `state.lock.json` or re-running listing validation.
- Derived metadata (`design_backdrops`, `template_swatches`, `pixel_digests`, `fit_digests`,
  `printify_catalog`, `market_search`, `market_stats`, `market_snapshots`) survives restarts
  inside `.cache/cache.db` instead of cold-rebuilding or reading hundreds of tiny JSON files.
- Deleting `.cache/` (or deleting `.cache/cache.db` alone) remains safe: the app recreates the
  database cleanly and repopulates entries on demand.

## Operational state guarantees

In Phase 2, structured app records move into `.state/state.db`:

- **Orders and events:** `OrderStore` and `OrderLog` store order snapshots and append-only
  events in `.state/state.db` while leaving buyer photos, versions, proofs, print files and
  design run files on disk under `.state/orders/<receipt>/`.
- **Buyer conversations:** `ConversationStore` stores messages, recorded sends and reply
  readings in `.state/state.db`, preserving deduplication by Etsy message id and hand-sent
  linking (ADR-0069).
- **Batches and proposals:** `BatchStore` and `ProposalStore` store confirmed batches, row
  states and latest AI proposals in `.state/state.db`, keeping frozen listing-template files
  and failed-row uploads under `.state/batches/<id>/`. Renaming or deleting a listing updates
  or removes its proposal and market snapshot atomically.
- **Push and watermarks:** VAPID keys, subscribed devices, notification state and the six tiny
  state files (`schedule.json`, `receipts-sync.json`, `intake-health.json`,
  `follow-ups-sync.json`, `extension-health.json`, `send-watch.json`) live in `.state/state.db`.
- **Concurrency:** Concurrent server requests, background jobs and CLI runs (`etsy-listings
  plan`, `apply`, `design`, `backup`) share both databases safely via WAL mode,
  `busy_timeout`, and `BEGIN IMMEDIATE` write transactions without `database is locked` errors.

## Backup, restore and 90-day retention

- **Consistent backup snapshots:** `.cache/cache.db*` and live `.state/state.db*` (`state.db`,
  `state.db-wal`, `state.db-shm`) are excluded from `restic`. Immediately before `restic
  backup`, the backup runner creates a consistent single-file snapshot at
  `.state/state.snapshot.db` via `sqlite3.backup()`.
- **Seamless restore:** Both `etsy-listings backup restore` (in-app and CLI) and manual
  `restic restore` restore `.state/state.snapshot.db` with no `.state/state.db`. Opening
  `state.db` on a restored workspace automatically promotes `.state/state.snapshot.db` to
  `.state/state.db`.
- **90-day retention without history rewrites:** 90 days after a custom order is delivered or
  cancelled, `retention.py` still deletes the buyer's photos, versions, proofs and design-run
  files from the live workspace and redacts conversation message text inside `.state/state.db`.
  The `restic rewrite --exclude` history-rewriting mechanism (`backup_rewrites.py` and
  `.state/backup-rewrites.json`) is removed; older backup snapshots age out on the normal
  `restic` retention policy (ADR-0060).

## Simulator workspace copy

- `etsy-listings simulator` copies `.cache/cache.db` cleanly via `sqlite3.backup()` (never
  copying live `-wal`/`-shm` files) so the simulator starts warm.
- From `.state/state.db`, the simulator copies only `batches`, `batch_rows`, and `proposals`
  (alongside `.state/batches/<id>/` asset folders), leaving out real orders, conversations,
  push keys/devices, and sync watermarks so the simulator holds no buyer data and generates its
  own VAPID key.

## Upgrade and rollback

- **Phase 1 (`.cache/cache.db`):** No migration step. Existing workspaces create
  `.cache/cache.db` on first use; old `.cache/` JSON metadata folders (`design-backdrops`,
  `swatches`, `pixel-digests`, `catalog`, `market`) are no longer written and can be removed
  safely.
- **Phase 2 (`.state/state.db`):** On first startup against a workspace that still has legacy
  `.state/` JSON/JSONL records, the app runs an automatic, idempotent, transactional import into
  `.state/state.db`. Only after the SQLite transaction commits are the imported legacy files
  moved into `.state/legacy-backup/<UTC-timestamp>/` as an untouched rollback copy. If startup
  is interrupted mid-import, the rolled-back transaction leaves the legacy files intact and the
  next startup retries cleanly.

## Invariants and non-goals

- Stock and custom render hashes, scene identities, `input_hash`, golden PNGs and Etsy upload
  manifests must not change.
- `listing.yaml`, `template.yaml` and `shop.yaml` formatting and comments remain byte-preserved
  through `ruamel.yaml` (ADR-0055).
- No HTTP API response schema or frontend component changes are introduced by this feature.
- Large binary files and `.npy` maps are never stored as SQLite BLOBs.
