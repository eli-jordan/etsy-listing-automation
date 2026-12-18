# Performance follow-up stack, 2026-12-18

Baseline measurements come from `.cache/telemetry/telemetry.db` on version `26df2ea83` (26,066 server requests, 1,995 s wall-clock server busy time, 293 page views, measured on a 118-listing / 23-template workspace).

## Stacked PR delivery sequence

Each PR builds on the one before it so no two branches touch the same files concurrently.

| Order | Branch | Base | Specification | Primary target |
|---|---|---|---|---|
| 0 | `perf/0-specs` | `main` | This folder | Specifications and stack plan |
| 1 | `perf/1-scene-preview-webp-fast-path` | `perf/0-specs` | [01-scene-preview-webp-fast-path.md](01-scene-preview-webp-fast-path.md) | 80.7% of server busy time (`scene-preview` re-renders and template lock contention) |
| 2 | `perf/2-preparation-jobs-cache` | `perf/1-scene-preview-webp-fast-path` | [02-preparation-jobs-cache.md](02-preparation-jobs-cache.md) | 18.9 s median `GET /api/preparation/jobs` and 18.7 s `/templates` load |
| 3 | `perf/3-image-editor-canvas-perf` | `perf/2-preparation-jobs-cache` | [03-image-editor-canvas-perf.md](03-image-editor-canvas-perf.md) | 14.4 s median `/listings/:name/images/:entryId` and 215 MB `/api/layer-picture` payloads |
| 4 | `perf/4-readiness-and-facts-cache` | `perf/3-image-editor-canvas-perf` | [04-readiness-and-facts-cache.md](04-readiness-and-facts-cache.md) | 1.42 s median `ai-seo/readiness`, 349 ms `garment-profiles`, 1,523 `facts.gather` scans |
| 5 | `perf/5-cache-bypasses-and-frontend-polish` | `perf/4-readiness-and-facts-cache` | [05-cache-bypasses-and-frontend-polish.md](05-cache-bypasses-and-frontend-polish.md) | Swatch bypass, component counts scan, remote API serialization, cold-load fonts, asset caching, and editor waterfalls |

## Shared standards for every PR

- Keep all existing HTTP contracts backwards-compatible unless a spec adds an optional query parameter or optional response field. Whenever a FastAPI route signature or schema changes, regenerate `docs/openapi.json` (`uv run python scripts/export_openapi.py`) and `src/ui/src/api/schema.ts` (`npm run gen:api`).
- Follow every invariant in [docs/architecture.md](../../architecture.md): external file edits must remain visible without restarting the server, render/deploy paths must never read `RememberedDigests`, and functions requiring a lock held must be named `*_locked` (`tests/test_lock_naming.py`).
- Stay inside the complexity limits (cognitive <= 10, cyclomatic <= 8, branches <= 12, statements <= 50, returns <= 6) and the 85% branch coverage floor on both Python and frontend.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh before committing, plus `npm run test:design` in `src/ui` when frontend files change.
