# PR 4: T3 readiness cache and `WorkspaceFacts.gather` optimization

Branch: `perf/4-readiness-and-facts-cache` (base: `perf/3-image-editor-canvas-perf`)

## Problem and baseline

On `26df2ea83`:
- `GET /api/listings/{name}/ai-seo/readiness` took 1.42 s median and 2.1 s p95 across 255 requests (292.3 s wall-clock busy time; 1.37 s on phone). `GET /api/admin/settings/t3-project` took 1.32 s median.
- `GET /api/garment-profiles` took 244 ms low-concurrency median, 461 ms high-concurrency median, and 951 ms p95 across 261 requests (97.5 s busy time).
- `work facts.gather` ran 1,523 times totaling 306.9 s (p50 122 ms, p95 596 ms, max 1,482 ms) across `garment-profiles` (261×), `ai-seo/readiness` (255×), `listings/{name}` (573×), `batches/{id}` (114×), `listings` (82×), `proposal` (9×), and `listing-templates` (12×).
- `GET /api/templates` ran 492 times totaling 141.9 s busy time (113 ms low-concurrency median, 301 ms high-concurrency median, 1.55 s max).

Root causes in code:

1. **Per-request `t3` CLI subprocess on every AI readiness check.**
   - `t3_providers` (`src/etsy_listings/core/application/ai/t3_provider.py:103-115`) creates a new `cache(lambda: project_readiness(projects, project))` on every call.
   - `GET /api/listings/{name}/ai-seo/readiness` calls `ai.blocked(name)` -> `current_providers()` -> `t3_providers()` -> `provider.readiness()`, spawning the `t3` CLI (~1,000 ms) on every single listing open.
2. **Callers that do not use templates still call `WorkspaceFacts.gather()`.**
   - `src/etsy_listings/server/api/listings.py:621` (`GET /api/garment-profiles`) calls `WorkspaceFacts.gather(workspace)` and only reads `facts.garment_profile_names` and `facts.garment_profile(name)`, throwing away `facts.templates`.
   - `src/etsy_listings/core/application/ai/readiness.py:50` (`unready_reason`) calls `WorkspaceFacts.gather(workspace).garment_profile(listing.garment_profile)`, walking all 23 template directory trees just to load one garment profile.
3. **Every `WorkspaceFacts.gather` and `calibration.list_templates` re-walks all 23 template directories on disk.**
   - `_template_info_map` (`src/etsy_listings/core/workspace/facts.py:119-146`) and `_cached_overview` (`src/etsy_listings/core/application/mockup_templates.py:99-113`) each run `tree_version(template_dir)` across all 23 templates (~966 files on NTFS, 36.5 ms idle, 120 to 1,400 ms under concurrency) on every request with no short-TTL snapshot or coalescing.

## Requirements

### 1. Stop calling `WorkspaceFacts.gather` when templates are not needed

- In `src/etsy_listings/core/application/ai/readiness.py:50`:
  - Replace `WorkspaceFacts.gather(workspace).garment_profile(listing.garment_profile)` with `WorkspaceFacts.for_files(workspace).garment_profile(listing.garment_profile)` (the exact helper already used in `core/application/listing_reads.py:244`).
- In `src/etsy_listings/server/api/listings.py:620-628` (`list_garment_profiles`):
  - Do not call `WorkspaceFacts.gather`. Read `workspace.garment_profile_names()` and load each profile via `WorkspaceFacts.for_files(workspace).garment_profile(name)` (preserving exact error-skipping semantics for unreadable profiles).
- Audit all remaining callers of `WorkspaceFacts.gather` in `src/etsy_listings/` to verify whether any other caller only uses `garment_profile`, `settings`, or `videos` without reading `facts.templates`, and switch any such caller to `WorkspaceFacts.for_files`.

### 2. Process-wide TTL cache with single-flight coalescing for T3 project readiness

- In `src/etsy_listings/core/application/ai/t3_provider.py` (or a small helper shared with `workspace_settings.py` / `GET /api/admin/settings/t3-project`):
  - Cache `project_readiness(projects, project)` results per `(host_identity, project)` with a short TTL (e.g., 30 seconds for `ready=True`, 5 seconds for `ready=False` so starting T3 Code recovers quickly) and stale-while-revalidate when within a stale window (e.g., 120 s for `ready=True`) OR clean single-flight coalescing via `keyed_lock` so concurrent readiness checks never spawn parallel `t3` processes.
  - **Test isolation requirement:** Only apply the process-wide TTL cache when `host is LOCAL_CLI_HOST` (or key by `id(host)` / provide a `clear_readiness_cache()` helper and make sure injected fake `CliHost` test doubles are never polluted by previous tests!). Verify every test in `tests/` that tests T3 readiness changes mid-session (e.g. "T3 Code stopped mid-session"):
    - Notice `core/application/ai/readiness.py:19-23` says readiness can change between calls; check existing tests for `t3_provider`, `ai_seo`, `readiness`, and `workspace_settings` first!
    - When `POST /api/ai/runs` (`AiCoordinator.start_run`) runs, optionally pass `fresh=True` (or bypass cache on actual run start while `GET /api/listings/{name}/ai-seo/readiness` uses the cached check) AND invalidate the cache when workspace settings (`settings.yaml` / `t3_project`) are saved! That way button-enable checks are <1 ms while actually starting a run or changing T3 settings always sees live state.
  - Also check `GET /api/admin/settings/t3-project` (in `src/etsy_listings/server/api/workspace_settings.py` / `core/application/workspace_settings.py`): if it invokes `T3Projects(host).lookup(...)`, share the same invalidatable cache or bypass only on explicit refresh if the UI has one.

### 3. Short-TTL snapshot + single-flight coalescing for template tree scans

- Look closely at external-edit visibility in `docs/features/sqlite-storage-20261217/spec.md` and `tests/core/unit/test_listing_reads_cache.py`!
  - Tests may edit a `template.yaml` or add/remove a template photo on disk and immediately call `GET /api/listings` or `GET /api/templates` expecting to see the edit right away!
  - **CRITICAL:** Do NOT introduce a blind multi-second TTL that breaks external-edit tests in `test_listing_reads_cache.py` or `test_calibrator_api.py`!
  - Instead, see WHY `tree_version` takes 36.5 ms across 23 templates:
    1. Check `src/etsy_listings/core/workspace/file_version.py` (`tree_version`). Measure why 23 templates × 42 entries = 966 entries takes 36.5 ms (is it calling `Path.stat()` / `is_dir()` / `os.scandir` recursively into `_renderer/current/` or sorting or `Path` object creation?).
    2. First optimize `tree_version` itself (avoid redundant `stat` syscalls on Windows where `os.DirEntry.stat()` reuses `FindNextFile` metadata without a second syscall! Check if `file_version.py` uses `entry.stat(follow_symlinks=False)` vs `Path(entry.path).stat()`).
    3. Second, check what `WorkspaceFacts.gather` actually reads from each template directory: `template.yaml`, colour photos at top level, and `_renderer/current` (only 1 pointer file + manifest). Does `tree_version` currently walk subdirectories inside `_renderer/` (like backup/history/masks/predictions)? Check what those 42 entries per template are! Skipping unneeded subdirs or using lightweight top-level `os.scandir` + `template_map_current` pointer stamp can cut `tree_version` by 5× to 10× with **zero** staleness and **100% instant external-edit visibility**!
    4. Third, add in-flight coalescing (single-flight) for concurrent `WorkspaceFacts.gather(workspace)` and `calibration.list_templates(workspace)` calls arriving at the exact same instant for the same workspace root, so 15 concurrent requests do 1 scan instead of 15 overlapping scans — still 100% fresh for every sequential external edit!

## Invariants to preserve

- Every external-edit test in `tests/core/unit/test_listing_reads_cache.py`, `tests/core/unit/test_catalog.py`, and `tests/server/behaviour/` passes with zero flakiness and zero stale reads after a disk write.
- `POST /api/ai/runs` still refuses accurately if T3 Code stopped before starting a run.
- Changing `design_runs.t3_project` in Admin Settings immediately invalidates any cached T3 readiness result.
- `WorkspaceFacts.gather` keeps its `@timed("facts.gather")` telemetry span.

## Tests

- Unit tests verifying:
  - `GET /api/garment-profiles` does not scan mockup templates or call `WorkspaceFacts.gather`.
  - `unready_reason` does not call `WorkspaceFacts.gather`.
  - T3 project readiness cache hits on repeated `GET /api/listings/{name}/ai-seo/readiness` calls (mock `CliHost` called once, not N times), expires after TTL, invalidates on settings save, and does not leak between distinct `CliHost` test instances.
  - `tree_version` / template scan still detects external edits to `template.yaml`, template photos, and `_renderer/current` immediately.
  - Concurrent `WorkspaceFacts.gather` calls coalesce cleanly.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh.
