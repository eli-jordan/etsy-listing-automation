# PR 1: Scene-preview WebP fast path and template lock release

Branch: `perf/1-scene-preview-webp-fast-path` (base: `perf/0-specs`)

## Problem and baseline

On `26df2ea83`, `GET /api/listings/{name}/scene-preview` consumed 1,609.4 s of wall-clock server busy time (80.7% of total server busy time) and 17,330 s of summed request time across 8,143 requests (p50 540 ms, p95 8.8 s, max 57.3 s).

Root causes in code:

1. **WebP previews on disk are ignored once `.cache/scenes` evicts the full PNG.**
   - `SceneCache` (`src/etsy_listings/core/preparation/scene_cache.py`) caps `.cache/scenes/` at 2 GB (`SCENE_CACHE_BYTES`), holding about 332 full-size PNGs (~6 MB each).
   - `.cache/scene-previews/` holds 5,479 editor WebPs and 5,479 tile WebPs (~704 MB total). 5,152 of those 5,479 scenes (94.0%) no longer have their full PNG in `.cache/scenes/`.
   - `serve_saved_scene` (`src/etsy_listings/server/api/scene_responses.py`) calls `peek_cached_scene` (`src/etsy_listings/core/application/scene_previews.py`), whose `_peek_prepared` and `_peek_photo_warp` return `None` when `SceneCache.has(identity)` is false. Because `cached` is `None`, `serve_saved_scene` never checks `.cache/scene-previews/` for Marigold scenes and falls straight into full Marigold re-rendering (`1,662` `scene.render` calls averaging 2.27 s, up to 29.7 s).
2. **`_prepared_preview` holds `CalibrationStore.lock(name)` across full image decoding and pixel hashing.**
   - In `src/etsy_listings/core/application/scene_previews.py`, `_prepared_preview` acquires `CalibrationStore(workspace).lock(name)` and then calls `_prepared_lookup_locked` (which skips `_VERIFIED_TEMPLATES`), `PIXEL_DIGESTS.decode_photo`, `_layers` (decoding 20 to 102 MP design PNGs and SHA-256 hashing their pixels), and `_remember` (SQLite write) before releasing the lock.
   - Any concurrent request touching that template (`GET /api/templates/{name}/config`, `GET /api/templates/{name}/preparation`, `GET /api/listings/{name}/scene-preview/check`, or other previews on the same template) queues behind that decode. Under load, `GET /api/templates/{name}/config` jumped from 11.4 ms median to 387 ms median and 3.2 s max; `scene-preview/check` jumped from 15.4 ms to 775 ms median and 3.6 s max.
3. **Concurrent WebP downscales duplicate work.**
   - `_shrunk_webp` in `src/etsy_listings/server/api/scene_responses.py` has no per-identity single-flight lock, so parallel `tile` and `editor` requests for the same scene decode the full PNG and run `method=4` WebP encoding twice.
4. **Every `SceneCache.store` rescans and stats every PNG in `.cache/scenes/`.**
   - `SceneCache._evict` globs and stats all ~332 PNGs (~26 ms per store) even when the cache is well below budget or when tracking total bytes would avoid scanning on every write.

## Requirements

### 1. Serve cached WebPs independently of `.cache/scenes/` PNG presence

- In `src/etsy_listings/core/application/scene_previews.py`, expose a lightweight metadata lookup (for example `peek_scene_identity(workspace, name, layers, *, remembered=True) -> SceneIdentity | None` or allow `CachedScene` / a companion dataclass to carry `render_identity`, `generation_id`, `config_revision`, `remembered`, and whether the full PNG exists in `SceneCache`).
- Keep `peek_cached_scene` backwards-compatible for callers that require the full PNG in `SceneCache` (such as `layered_scene` when composing layers over the base PNG, `hosting.py`'s `warm_cached_webp`, or `remembered_scene_was_wrong`). Check every caller of `peek_cached_scene` in the codebase:
  - `remembered_scene_was_wrong` must still return `True` if a WebP was served from a remembered digest whose file pixels changed! Make sure `remembered_scene_was_wrong` checks `peek_scene_identity(..., remembered=True)` (not only `SceneCache.has`), because a scene served from `.cache/scene-previews/` via a remembered digest must still be verifiable by `/scene-preview/check`.
- In `src/etsy_listings/server/api/scene_responses.py`:
  - In `serve_saved_scene`, when `scale != "full"`, resolve the saved scene's identity first (via `peek_scene_identity`). If an identity is known, check `cached_webp_response` (including ETag `304` and `tile` fallback from `editor`, preserving `X-Map-Generation` and `X-Calibration-Revision` headers from the identity metadata!) BEFORE requiring `SceneCache.has(identity)`.
  - Only fall through to `cached_scene_response` (which reads the PNG from `.cache/scenes` to encode WebPs) or `compose()` when the requested WebP is absent from both `_WEBP_CACHE` and `.cache/scene-previews/`.
  - For `scale == "full"`, keep existing behavior: check `SceneCache` PNG (with `304` on matching ETag before reading PNG bytes), then compose if missing.
  - Also check `layered_response` / `scene_preview` in `src/etsy_listings/server/api/listings.py`: when `query.layers` is true and `query.scale != "full"`, `layered.identity` is already computed before drawing (`layered_scene` already supports `cached_base`). Ensure `layered_response` checks `_WEBP_CACHE` / `.cache/scene-previews/` for `layered.identity` without needing the base full PNG in `.cache/scenes/` when the layered WebP is already cached! (Only require `cached_base` / `saved_scene` when actually drawing the layered PNG.)

### 2. Release `CalibrationStore.lock(name)` before image decoding in `_prepared_preview`

- In `src/etsy_listings/core/application/scene_previews.py`:
  - Have `_prepared_preview` use `_verified_saved_template(workspace, name)` when `config is None` (saved template preview) instead of unconditionally acquiring `CalibrationStore.lock(name)` and running `_verify_prepared_locked` from scratch.
  - When `config is not None` (unsaved draft full preview from calibrator), acquire `CalibrationStore.lock(name)` only long enough to read `saved` and verify inputs/manifest, then release the lock.
  - Perform `cache.read(found.identity)`, `PIXEL_DIGESTS.decode_photo(found.path)`, `_layers(found.sources)`, and `_remember(...)` **outside** `CalibrationStore.lock(name)`.
  - This is safe because `lease_scene` immediately re-acquires a short `CalibrationStore.lock(name)` and verifies `inputs.identity() == expected.identity()` (raising `StalePreparationError` if calibration changed during decode).
  - Verify `tests/test_lock_naming.py` continues to pass (`*_locked` naming discipline).

### 3. Single-flight deduplication in `_shrunk_webp`

- In `src/etsy_listings/server/api/scene_responses.py`, guard the encode miss path in `_shrunk_webp` (and `_tile_from_editor`) with `keyed_lock(f"scene-webp|{scope}|{identity}")` using a double-checked cache read (`_read_cached_webp` before and inside the lock), matching the pattern already used in `server/api/files.py`'s `_thumbnail_bytes`.

### 4. Bound `.cache/scene-previews/` and avoid redundant `SceneCache._evict()` scans

- Check whether `.cache/scene-previews/` needs a sensible size cap or can stay unbounded for now: 5,479 scenes × 2 files = 704 MB (~128 KB per scene), so even 10,000 scenes is ~1.3 GB. Do not evict `.cache/scene-previews/` aggressively or you will re-introduce the thrashing we are fixing.
- In `SceneCache._evict` (`src/etsy_listings/core/preparation/scene_cache.py`), use `os.scandir(self._root)` (reusing `entry.stat()` without extra `Path.glob` + `stat` overhead) and only run eviction when a write actually added a new file and accumulated bytes since the last eviction check (or track an approximate in-process byte watermark per root, resetting on eviction). Keep external-deletion safety: if `os.scandir` is still run once total tracked writes exceed a small threshold (e.g. 32 MB) or budget, eviction stays accurate without scanning 332 files on every single store.

## Invariants to preserve

- Render stage and deploy (`core/engine/`) never read `RememberedDigests` and always use `plan_scene` / `lease_scene` / `SceneCache` full PNGs. Do not touch deploy/render hashing or `RememberedDigests` boundaries.
- ETag, `X-Render-Identity`, `X-Map-Generation`, `X-Calibration-Revision`, and `Cache-Control` headers on `GET /api/listings/{name}/scene-preview` and `GET /api/templates/{name}/design-preview` remain identical.
- If a template photo, calibration, mask, position, or design changes on disk, the computed `render_identity` changes, so stale `.cache/scene-previews/` files are never served for modified inputs.
- `GET /api/listings/{name}/scene-preview/check` still detects and corrects stale `RememberedDigests` even when the preview was served from `.cache/scene-previews/` without a `.cache/scenes/` PNG.

## Tests

- Unit/behaviour test in `tests/server/behaviour/test_marigold_scene_preview_api.py` (or a dedicated test):
  1. Render a Marigold scene at `scale=editor` (populates `.cache/scenes/` and `.cache/scene-previews/`).
  2. Delete the `.cache/scenes/<hash>.png` file (simulating LRU eviction), leaving `.cache/scene-previews/<hash>.webp` and `.tile.webp`.
  3. Request `scale=editor` and `scale=tile` again: assert HTTP 200 (and 304 with matching `If-None-Match`), correct headers (`ETag`, `X-Render-Identity`, `X-Map-Generation`, `X-Calibration-Revision`), and **zero** calls to `render_marigold_scene` / `lease_scene`.
  4. Request `scale=full`: assert it still re-renders and repopulates `.cache/scenes/`.
  5. Modify the design file while keeping its mtime/size spoofed or test `remembered_scene_was_wrong` when `.cache/scenes/` PNG is absent and `.cache/scene-previews/` WebP exists: assert `remembered_scene_was_wrong` still detects the mismatch.
- Unit test verifying `_prepared_preview` does not hold `CalibrationStore.lock(name)` while `PIXEL_DIGESTS.decode_photo` / `decode_design` runs (a concurrent `CalibrationStore.lock(name)` acquisition succeeds during decode).
- Unit test verifying `_shrunk_webp` encodes only once when two threads concurrently request `editor` and `tile` for the same uncached identity.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh.
