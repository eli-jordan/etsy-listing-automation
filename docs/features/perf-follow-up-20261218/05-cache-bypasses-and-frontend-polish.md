# PR 5: Cache bypasses, remote API parallelization, and frontend load polish

Branch: `perf/5-cache-bypasses-and-frontend-polish` (base: `perf/4-readiness-and-facts-cache`)

## Problem and baseline

On `26df2ea83`, several smaller isolated bugs add up to hundreds of seconds of server time and multi-second page stalls:

1. **Layer context bypasses swatch caching.**
   - `GET /api/listings/{name}/layers/{entry}/context` (141 calls, 76.1 s busy, 341 ms median, 4.2 s max) in `src/etsy_listings/server/api/layers.py:80` passes `lambda path: PREVIEW_IMAGES.base(path).image` to `swatches()`.
   - `src/etsy_listings/core/workspace/template_swatch.py:81` only checks `_SWATCH_CACHE` and SQLite `cache.db` (`template_swatches`) when `photo is load_template_base`. Passing a lambda bypasses both caches completely on every call.
2. **`GET /api/templates/{name}/swatches` rescans the template once per colour.**
   - `src/etsy_listings/server/api/templates.py:346-368` calls `template_swatch(workspace, name, colour, photo=load_template_base)` in a loop over all colours, repeatedly re-reading `template_state(workspace, name)` and re-scanning `workspace.template_photos(name)` per colour (218 ms low-concurrency median, 480 ms high, 6.7 s cold max).
3. **`GET /api/graphic-components` scans all 118 listing folders on every call.**
   - `src/etsy_listings/core/layers/components.py:126` calls `LayerFiles(workspace).component_counts()`, walking every listing's `layers/` folder and reading `listing.yaml` + layer files (145 calls, 45.8 s busy, 72 ms low / 337 ms high). The Image Editor calls this endpoint on open and never uses `usage_count`.
4. **Uncached and serialized Etsy/Printify endpoints.**
   - `GET /api/etsy/sections` (`src/etsy_listings/server/api/listings.py:652-671`) made 56 uncached live Etsy calls at 244 ms median (12.3 s total).
   - `shop_connections` (533 ms median) and `shop_lookups` (686 ms median, 1.1 s p95) in `src/etsy_listings/core/application/shop_settings.py` run 2 and 4 remote API calls sequentially instead of concurrently.
   - `etsystate.py` (`src/etsy_listings/server/api/etsystate.py`) holds `_cache` only in RAM with a 10-minute `STALE_SECONDS` cap and refreshes one listing ID at a time when `GET /api/listings/{name}` hits a stale entry, causing 62 blocking Etsy calls on detail reads, 146 background single-ID refreshes, and 2.0 to 2.4 s stalls on `GET /api/listings`.
5. **Cold-load frontend blockers and editor waterfall.**
   - `src/ui/src/index.css:25` has a render-blocking `@import url("https://fonts.googleapis.com/...")` that stalled cold opens of `/` and `/listings/new` for 2,435 ms (pushing usable to 3.9 s and 3.4 s).
   - `src/ui/dist/assets` ships 2.07 MB of JS/CSS with no `React.lazy` route code splitting (`src/ui/src/routes.tsx`) and `StaticFiles` in `src/etsy_listings/server/api/app.py:323` serves `/assets/*` without `Cache-Control: public, max-age=31536000, immutable`.
   - `src/ui/src/pages/ListingEditorPage.tsx` blocks mounting `ListingEditorPageContent` until `GET /api/listings/{name}` finishes, creating a 3-step sequential waterfall before `garment-profiles`, `templates`, `listing-designs`, `batch`, and `scene-preview` start (~1 s delay).

## Requirements

### 1. Fix swatch cache bypass and batch `template_swatches`

- In `src/etsy_listings/server/api/layers.py:80`:
  - Pass `load_template_base` (or use `swatches(workspace)` default) so `get_layer_context` hits `_SWATCH_CACHE` and `cache.db` `template_swatches`. (Check if `PREVIEW_IMAGES.base` has any behavior difference from `load_template_base`: `PREVIEW_IMAGES.base` returns the exact RGB image, and `template_swatch` caches by resolved file version + bounding box. If `PREVIEW_IMAGES` is used on cache miss to reuse decoded pixels, pass a `use_cache=True` flag or cache key independent of callable identity — even cleaner, allow `template_swatch` to use `_SWATCH_CACHE` + `cache.db` whenever `cache_key` is enabled, default `True` for real photos and disabled only when a test injects a custom synthetic `photo` callable, or simply pass `photo=load_template_base` in `layers.py`!).
- In `src/etsy_listings/core/workspace/template_swatch.py` and `src/etsy_listings/server/api/templates.py`:
  - Add a batch helper `template_swatches(workspace, name, colours=None, *, photo=load_template_base) -> dict[str, str]` that loads `template_state(workspace, name)` once, builds a `colour -> Path` map from `workspace.template_photos(name)` once, reads all matching rows from `cache.db` in one SQL query (when not in `_SWATCH_CACHE`), and only samples missing colours. Use it in `GET /api/templates/{name}/swatches`.

### 2. Memoise or avoid unnecessary `component_counts` scans on `GET /api/graphic-components`

- In `src/etsy_listings/core/layers/files.py` / `components.py`:
  - Cache each listing's component usage counts keyed by `(listing, listing_yaml_version, tuple_of_layer_file_versions)` in a `BoundedCache` (fast `os.scandir` check per listing; only re-reads `listing.yaml` and layer files when a listing's `layers/` directory actually exists and changed!).
  - Notice most of the 118 listings have **no `layers/` directory at all** — checking `layers_dir` via a single `os.scandir` or avoiding `Path` overhead plus memoising per-listing counts drops `component_counts()` dramatically while keeping external-edit visibility 100% immediate.
  - Also add optional `include_usage: bool = True` query param on `GET /api/graphic-components` (defaults `True` for backwards compatibility, returning `usage_count=0` when `False`) and pass `include_usage=false` from Image Editor (`src/ui/src/pages/editor/imageLayers.ts` or wherever the editor fetches components for canvas rendering).

### 3. Parallelize Admin Shop lookups/connections, cache `/api/etsy/sections`, and improve `etsystate`

- **Parallel `shop_connections` and `shop_lookups`** (`src/etsy_listings/core/application/shop_settings.py`):
  - Run `_etsy_row` and `_printify_row` concurrently using a `ThreadPoolExecutor(max_workers=2)` (copying `contextvars.copy_context().run` so telemetry `work` spans stay attached to the request's `trace_id`, per `docs/guides/performance-timings.md`!).
  - In `shop_lookups`, run `production_partners`, `shipping_profiles`, `return_policies`, and `_printify_lookups` concurrently with `ThreadPoolExecutor` + `copy_context().run` (still fresh on every call, preserving ADR-0033!).
- **Short TTL cache for `GET /api/etsy/sections`** (`src/etsy_listings/server/api/listings.py`):
  - Memoise `shop_sections(shop_id)` per `(workspace_root, shop_id)` with a short TTL (e.g., 120 s) in `server/api/etsystate.py` or a small helper, and invalidate immediately inside `create_etsy_section` (`POST /api/etsy/sections`) and `etsystate.forget()`.
  - Make sure injected test clients / `workspace.root` isolation works cleanly (never leak across workspaces/tests; clear cache in `forget()` and/or scope by `(workspace.root, id(client_factory))` or `app_state.services`).
- **Persist and batch `etsystate.py` refreshes**:
  - Persist fetched `(listing_id, state, fetched_at)` into `cache.db` (or a small `etsy_states` table / `kv` in `cache.db` via a clean schema migration in `core/workspace/sqlite.py`, following ADR-0078!). On cold start or when `_cache` misses for a `stale_ok=True` caller, serve the persisted state immediately and trigger a background refresh instead of blocking `GET /api/listings` for 2.4 s or `GET /api/listings/{name}` for 250–550 ms!
  - Note: Keep `stale_ok=False` callers (like `delete_listing`) always checking fresh TTL (`TTL_SECONDS = 30.0`) and blocking on Etsy if expired.
  - When a `stale_ok=True` refresh triggers for a single stale ID, include any other cached IDs that are already past `TTL_SECONDS` (up to Etsy's 100-ID batch limit) so clicking through 18 listings triggers **1** batched background Etsy call instead of 18 single-ID calls!

### 4. Frontend cold-load & waterfall polish

- **Eliminate render-blocking Google Fonts `@import` (`src/ui/src/index.css:25`)**:
  - Install `@fontsource/caprasimo`, `@fontsource/figtree`, and `@fontsource/inter` in `src/ui/package.json` (or bundle the exact weights used: Caprasimo 400, Figtree 400/600/700, Inter 400/500/600) and import them in `src/ui/src/main.tsx` (removing the remote `@import url("https://fonts.googleapis.com/...")` from `index.css`). This eliminates the 2.4 s external stall AND makes the fonts genuinely work offline as `index.css` already intended!
  - Verify `npm run build`, `npm run test`, and `npm run test:design` pass cleanly.
- **Immutable caching on Vite hashed `/assets/*`** (`src/etsy_listings/server/api/app.py:323`):
  - Subclass `StaticFiles` (or wrap the `/assets` mount) to attach `Cache-Control: public, max-age=31536000, immutable` on responses served from `/assets` (every file in Vite's `dist/assets/` is content-hashed).
- **Route-level code splitting (`React.lazy` + `<Suspense>`)** (`src/ui/src/routes.tsx`):
  - Lazy-load the heaviest secondary pages that are not needed on the initial Dashboard / Listings / Orders views: `CalibratorPage` (`/templates`), `AdminPage` (`/admin`), `GraphicComponentsPage` (`/graphic-components`), and `BatchDeployPage` (`/listings/deploy/:runId`), plus lazy-load `ImageEditorDialog` (which pulls in `konva` / `react-konva`!) inside `useImageEditorRoute.tsx` so the main bundle does not parse Konva on every page!
  - Wrap lazy routes in `<Suspense fallback={<LoadingLine />}>` and verify all Vitest and Playwright tests still pass cleanly without unexpected loading flashes.
- **Break the `/listings/:name` waterfall** (`src/ui/src/pages/ListingEditorPage.tsx`):
  - Call `useData(templatesQuery)`, `useData(garmentProfilesQuery)`, and `useData(listingDesignsQuery)` (or `queryClient.prefetchQuery(...)` in a `useEffect` / top of `ListingEditorPage`) alongside `getListing(routeName)` BEFORE the `if (initial === null) return <LoadingLine />;` early return, so all four requests fly in parallel instead of waiting for `GET /api/listings/{name}` to complete first!

## Invariants to preserve

- `copy_context().run` wraps every worker submitted to `ThreadPoolExecutor` in `shop_settings.py` so telemetry spans remain linked to their request `trace_id`.
- `shop_lookups` stays fresh on every call (no disk cache for Etsy shipping profiles / return policies / production partners, per ADR-0033).
- `etsystate` `stale_ok=False` callers never receive stale persisted state; `delete_listing` and deploy/status decisions remain accurate.
- `cache.db` schema migration follows `core/workspace/sqlite.py` conventions cleanly, and deleting `.cache/cache.db` rebuilds safely.
- Regenerate `docs/openapi.json` and `src/ui/src/api/schema.ts` if any query parameter (`include_usage`) is added.

## Tests

- Backend tests:
  - `GET /api/listings/{name}/layers/{entry}/context` hits the swatch cache on repeat calls (does not re-decode the template photo).
  - `GET /api/templates/{name}/swatches` reads `template_state` and scans template photos once, not once per colour.
  - `GET /api/graphic-components` caches unchanged listing layer counts and supports `include_usage=false`.
  - `shop_connections` and `shop_lookups` execute their remote lookups concurrently and preserve telemetry context.
  - `GET /api/etsy/sections` caches within TTL and invalidates on `POST /api/etsy/sections`.
  - `etsystate` persists/reloads states from `cache.db` for `stale_ok=True`, batches stale refreshes, and keeps `stale_ok=False` strict.
  - `/assets/*` responses include `Cache-Control: public, max-age=31536000, immutable`.
- Frontend tests:
  - `ListingEditorPage` initiates shared queries (`templates`, `garment-profiles`, `listing-designs`) in parallel with `getListing`.
  - Lazy routes and lazy `ImageEditorDialog` render cleanly in Vitest; `npm run build` produces separate chunks (e.g., Konva / Calibrator split out of `main-*.js`).
  - No `fonts.googleapis.com` network reference remains in `index.css`.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh and `npm run test:design` in `src/ui`.
