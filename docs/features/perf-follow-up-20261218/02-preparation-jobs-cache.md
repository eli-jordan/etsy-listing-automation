# PR 2: Preparation jobs cache and `/templates` readiness batching

Branch: `perf/2-preparation-jobs-cache` (base: `perf/1-scene-preview-webp-fast-path`)

## Problem and baseline

On `26df2ea83`:
- `GET /api/preparation/jobs` took 18.9 s median, 24.1 s p95, and 25.3 s max across 65 requests (473.7 s busy time), even at low concurrency (18.3 s median).
- `GET /api/templates/{name}/preparation` took 475 ms median and 1.2 s p95 across 1,215 requests (369 s busy time).
- `GET /api/templates/{name}/coverage` took 549 ms median, 4.0 s p95, and 5.7 s max across 131 requests (148 s busy time).
- `/templates` took 18.7 s median ready, 23.8 s p95 ready, and recorded 0% usable across 46 visits.

Root causes in code:

1. **O(N²) job journal re-reads in `server/api/preparation.py`.**
   - `job_response(preparations, job)` calls `preparations.list_jobs(limit=1000)` on every call to compute `queue_position`.
   - `GET /api/preparation/jobs` calls `preparations.list_jobs()` once, then calls `job_response` in a loop for up to 100 returned jobs. With 99 job files in `.cache/preparation/jobs/`, one request calls `Store.jobs()` 100 times (9,900 JSON file reads and Pydantic validations under one `RLock`). A single `Store.jobs()` call was measured at 535 ms.
   - `GET /api/templates/{name}/preparation` calls `preparations.list_jobs()` inside `preparation_view` and then up to two more times inside `job_response(active_job)` and `job_response(latest_job)`.
   - `GET /api/templates/{name}/coverage` calls `preparations.list_jobs(template=template, limit=MAX_JOB_PAGE)` inside `position_readiness` (`core/application/position_coverage.py`).
2. **Uncached disk reads in `Store.jobs()`.**
   - `Store.jobs()` in `src/etsy_listings/core/application/preparation/store.py` reads and validates every `.json` file in `.cache/preparation/jobs/` from scratch on every call while holding `self.condition`.
3. **Frontend polling and N+1 serial waterfall on `/templates`.**
   - `usePreparationQueue` (`src/ui/src/hooks/usePreparationQueue.ts`) polls `GET /api/preparation/jobs` every 3 seconds and throws away every finished job client-side (`select: unfinished`).
   - `useTemplateReadiness` (`src/ui/src/hooks/useTemplateReadiness.ts`) awaits `GET /api/templates/{name}/preparation` serially (`for (const name of names) { await readOne(...); }`) for every Marigold template (22 sequential HTTP requests).

## Requirements

### 1. Memoise parsed preparation jobs in `Store`

- In `src/etsy_listings/core/application/preparation/store.py`:
  - Keep an instance-level cache on `Store` mapping `job_id -> (file_version, Job)`, protected by `self.condition`.
  - In `read(identity)`: stat the file via `file_version(path)`; if the cached `(stamp, job)` matches, return `job` without reading or re-parsing JSON. Otherwise read, validate, check size/id/template, and update the cache entry.
  - In `jobs()`: list `.cache/preparation/jobs/` once (`self.workspace.preparation_jobs()`), prune cache entries whose IDs are no longer on disk, load each via `read(identity)` (hitting the in-memory cache for unchanged files), and return sorted by `job.order`.
  - In `write(job, **changes)`: after `write_bytes_atomic`, immediately update the cache entry with the new `file_version(path)` and written `job`.
  - External edits or file deletions in `.cache/preparation/jobs/` remain immediately visible on the next read because `file_version` checks `(mtime_ns, size)` and `jobs()` checks directory listing.
  - Add a helper on `Preparations` (e.g. `active_jobs()` or `queued_job_ids()`) and support `active_only: bool = False` on `Preparations.list_jobs(...)`.

### 2. Eliminate O(N²) `list_jobs()` calls in `server/api/preparation.py`

- In `src/etsy_listings/server/api/preparation.py`:
  - Change `job_response(preparations, job, *, queued_ids: Sequence[str] | None = None)` so callers that already have the queued list pass it in. Compute `queued_ids` **once** per request in:
    - `GET /api/preparation/jobs` (before the list comprehension).
    - `GET /api/templates/{name}/preparation` (once for both `active_job` and `latest_job`, or skip computing `queued_ids` entirely when `job.phase != "queued"` — in fact, `queue_position` is ONLY non-`None` when `job.phase == "queued"`, so `job_response` should NOT scan queued jobs at all when `job.phase != "queued"`!).
    - `POST /api/preparation/coverage` (once before the list comprehension).
  - Add an optional `active_only: bool = False` query parameter to `GET /api/preparation/jobs`. When `active_only=True`, return only jobs whose `phase not in TERMINAL`.
  - Also pass `active_only=True` in `position_readiness` (`src/etsy_listings/core/application/position_coverage.py`) because it only checks `any(job.phase not in TERMINAL for job in jobs)`.

### 3. Batch template map readiness and use `active_only=true` on `/templates`

- Backend:
  - Add a bulk readiness endpoint or enrich `GET /api/templates`? Check the comment in `src/etsy_listings/server/api/templates.py:107` (`# Metadata only: the per-template status endpoint validates the maps`).
  - Keep `GET /api/templates` fast for callers that do not need Marigold map readiness (like `ListingEditorPage` and `NewBatchPage`), OR add an optional query param `include_maps: bool = False` on `GET /api/templates` (or `GET /api/preparation/readiness` returning `dict[str, MapReadinessResponse]`).
  - Preferred clean design: add `GET /api/preparation/readiness` (returning `dict[str, MapReadinessResponse]` for all Marigold templates, using `saved_preparation_facts` / `WorkspaceFacts` cache, running in parallel if needed, no `Store.jobs()` calls at all). Keep `GET /api/templates/{name}/preparation` intact for the selected template's full `PreparationResponse` (placements, masks, active/latest job, renderer settings).
- Frontend:
  - Update `usePreparationQueue` (`src/ui/src/hooks/usePreparationQueue.ts`) to pass `query: { active_only: true }` to `GET /api/preparation/jobs`.
  - Also avoid polling every 3 s forever when there are zero active jobs? Keep polling behavior safe for jobs queued from other tabs/CLI, OR keep the 3 s poll on `active_only=true` (which is now <1 ms and returns `[]`!). Keeping the 3 s poll with `active_only=true` preserves live cross-tab discovery with negligible cost (<1 ms, 2 bytes).
  - Update `useTemplateReadiness` (`src/ui/src/hooks/useTemplateReadiness.ts`) to fetch `GET /api/preparation/readiness` in **one** request instead of 22 sequential `GET /api/templates/{name}/preparation` requests!
- Regenerate OpenAPI and frontend API types:
  - `uv run python scripts/export_openapi.py`
  - `npm run gen:api` in `src/ui`

## Invariants to preserve

- `GET /api/preparation/jobs` without `active_only` returns the exact same payload and pagination as before.
- `queue_position` (1-based index among queued jobs ordered by `job.order`) matches the existing contract exactly.
- `GET /api/templates/{name}/preparation` returns identical fields, `Cache-Control: no-store`, and 404 behavior.
- External deletion or modification of `.cache/preparation/jobs/<id>.json` is immediately reflected on the next read.
- `CalibratorPage` (`/templates`) still updates rail badges when a job transitions phase or a template is saved/prepared.

## Tests

- Unit tests for `Store` cache:
  - Repeated `Store.jobs()` calls do not re-read unchanged files (verify read count or monkeypatch `model_validate_json`).
  - `Store.write()` updates the cache immediately; external file overwrite (different mtime/size) or deletion invalidates the entry on next read.
- Behaviour tests in `tests/server/behaviour/`:
  - `GET /api/preparation/jobs` with multiple queued and terminal jobs returns correct `queue_position` while calling `Store.jobs()` at most once (not N+1 times).
  - `GET /api/preparation/jobs?active_only=true` returns only non-terminal jobs.
  - `GET /api/preparation/readiness` returns map readiness for all Marigold templates in one request.
- Frontend tests for `usePreparationQueue` and `useTemplateReadiness` verifying `active_only=true` and single-request bulk readiness fetch.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh and `npm run test:design` in `src/ui`.
