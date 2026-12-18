# PR 3: Image editor canvas speed and layer-picture resizing

Branch: `perf/3-image-editor-canvas-perf` (base: `perf/2-preparation-jobs-cache`)

## Problem and baseline

On `26df2ea83`:
- `/listings/:name/images/:entryId` was the worst user-facing page in the app: 14.4 s median usable, 28.8 s p95 usable, 30.6 s max usable, and 60.2% of visits left before becoming usable. Even in the calm single-user desktop walkthrough, it took 8.0 s and 30.6 s usable, loading 88 to 95 resources and up to 20.1 MB.
- `/graphic-components/:id` loaded 15.0 MB on average with 414 ms average long tasks, driven by 3 full-resolution PNGs from `GET /api/layer-picture` (11.0 MB). Across the session, `GET /api/layer-picture` served 64 requests totaling 214.6 MB (3.43 MB average).

Root causes in code:

1. **Filmstrip thumbnails request `scale=editor` instead of `scale=tile`.**
   - `ImageStrip` in `src/ui/src/pages/editor/ImageEditorDialog.tsx` calls `galleryPicture(detail, mockup)` without a `size` option.
   - `galleryPicture` in `src/ui/src/media.ts` defaults to `size = "editor"` (900 px, ~100 KB WebP) rather than `"tile"` (360 px, ~15 KB WebP).
2. **Background `ListingEditorPage` tabs keep firing image requests while `ImageEditorDialog` is open.**
   - Opening `/listings/:name/images/:entryId` mounts `ImageEditorDialog` over `ListingEditorPage` (`useImageEditorRoute.tsx`), which also switches the underlying page to the Images tab (`showImages()`). Both the underlying tab and the filmstrip fire dozens of `scene-preview` and `/api/files` requests at once, saturating Chrome's 6-connection HTTP/1.1 pool and queueing JSON APIs (`/api/templates`, `/api/common-media`, `/api/templates/{name}/config`, `/api/listings/{name}/scene-preview/check`) for 5.9 s to 12.8 s.
3. **Canvas background fetches a 6.5 MB lossless full PNG just to draw on screen and read pixel dimensions.**
   - `LoadedEditor` in `src/ui/src/pages/editor/ImageEditorDialog.tsx` requests `galleryPicture(detail, entry, { size: "full", layers: false })`, waits for it to download and decode, reads `scene.drawable.width` and `height` as the canvas coordinate space (`size`), and gates `usePageUsable(Boolean(scene))` on it.
   - In `26df2ea83`, `>1 MB` full PNG `scene-preview` responses averaged 6.55 MB (1.58 GB across 241 requests).
4. **Layer canvas draws full print-size PNGs from `GET /api/layer-picture`.**
   - `src/ui/src/layers/editor/assets.ts` calls `layerPictureUrl(src, listing, version)` with no resize flag, so Konva decodes multi-megabyte print PNGs (designs, proofs, stickers, common media) on the main thread, causing 414 ms long tasks on `/graphic-components/:id`.

## Requirements

### 1. Filmstrip uses `size: "tile"` and lazy loading

- In `src/ui/src/pages/editor/ImageEditorDialog.tsx` (`ImageStrip`):
  - Pass `{ size: "tile" }` to `galleryPicture(detail, mockup, { size: "tile" })`.
  - Pass `loading="lazy"` (and `decoding="async"`) to `LayeredImage` for filmstrip items (except optionally the active `here` item or all of them, since the main canvas already shows the active image). Verify `LayeredImage` accepts and forwards `loading` / `decoding` attributes cleanly.

### 2. Avoid firing background tab media fetches while the image editor dialog is open

- In `src/ui/src/pages/ListingEditorPage.tsx` and `src/ui/src/pages/editor/useImageEditorRoute.tsx`:
  - When the desktop `ImageEditorDialog` is open (`imageEditor.open` or `entryId !== undefined && !isPhone`), do not mount/render the heavy background tab body (`VariantsTab` / `ImagesTab` / etc.) underneath the full-screen modal dialog, OR pass an `active` / `suspended` flag so background gallery thumbnails and scene previews do not compete with the editor's own canvas and JSON requests on initial direct load of `/listings/:name/images/:entryId`.
  - Preserve UX when closing the dialog: closing navigates back to `/listings/:name` with `tab === "images"` already selected (keep the `showImages()` effect), and focus returns cleanly to `editButtonId(closed)`. Double-check all existing tests (`ListingEditorPage.test.tsx`, `ImagesTab.test.tsx`, `ImageEditorDialog` tests, and browser tests) so closing and gallery conflict banners still work identically.

### 3. Paint the image editor canvas using `size: "editor"` WebP while preserving exact full-size coordinates

- Backend:
  - In `src/etsy_listings/core/layers/context.py` (`_image`), include the scene's true full-resolution pixel dimensions (`width` and `height` in pixels, from `image_size(workspace.scene_photo(entry.template, entry.colour).path)` — fast header-only read, already cached by `file_version` in `core/workspace/file_version.py`). Omit `width`/`height` gracefully if the template/photo cannot be resolved (do not raise).
  - Verify `src/ui/src/layers/core/types.ts` (if `Context["image"]` is typed) includes optional `width?: number; height?: number;`.
- Frontend:
  - Check `describeScene` in `src/ui/src/layers/core/describe.ts` and `SpecNode.tsx`: verify how the background `Spec` is sized! Ensure the background image `Spec` explicitly sets `width: size.width` and `height: size.height` (the true full-resolution canvas coordinate space) so a downscaled 900 px WebP stretches cleanly to fill the exact `size.width x size.height` frame without changing any layer coordinates, snapping, hit-testing, or saved YAML numbers!
  - In `src/ui/src/pages/editor/ImageEditorDialog.tsx` (`LoadedEditor`):
    - When `context.context.image?.width` and `height` are present, request `galleryPicture(detail, entry, { size: "editor", layers: false })` (~90 KB WebP instead of ~6.5 MB PNG!) and pass `size={{ width: imageWidth, height: imageHeight }}` to `EditorWorkspace`.
    - Fall back to `size: "full"` (and `scene.drawable.width/height`) only if `context.context.image?.width` or `height` is absent.
    - Keep `usePageUsable(Boolean(scene))` — now it triggers as soon as the ~90 KB WebP loads instead of waiting on a 6.5 MB PNG.
  - Note: the Node server-side renderer (`core/layers/renderer.py`) still renders on the full-resolution scene PNG and full-resolution layer pictures; this change affects only the interactive browser editor preview.

### 4. Add cached `editor=true` WebP preview mode to `GET /api/layer-picture`

- Backend (`src/etsy_listings/server/api/layer_assets.py`):
  - Add an optional query parameter `editor: bool = False` to `GET /api/layer-picture`.
  - When `editor=True` (and `thumbnail=False`):
    - For SVG files (`image/svg+xml`, such as stickers), serve the original SVG unchanged (SVGs are already tiny vector files and the frontend needs the SVG text for `sizedSvg`).
    - For raster images Pillow can read, serve via `editor_file_response` from `src/etsy_listings/server/api/files.py` (900 px max edge WebP, alpha preserved, disk-cached in `.cache/thumbnails/`, ETag + `304`, and `immutable` when `?v=` is present — verify `v` param handling or ETag with `-editor` suffix).
    - Fall back to the original `FileResponse` on `(OSError, ValueError)` just like `_small` does for `thumbnail=True`.
- Frontend (`src/ui/src/api/layerAssets.ts` and `src/ui/src/layers/editor/assets.ts`):
  - Extend `layerPictureUrl` to accept `{ thumbnail?: boolean; editor?: boolean }`.
  - In `pictureLoader` (`src/ui/src/layers/editor/assets.ts`), pass `{ editor: true }` when building `layerPictureUrl(...)` for canvas layer images!
  - **Crucial coordinate check:** Verify `src/ui/src/layers/core/describe.ts` and `SpecNode.tsx` for how layer picture nodes (`type: "picture"`) compute their rendered width/height/aspect ratio. If a layer stores explicit `width`/`height` or aspect-fit box, a 900 px WebP with identical aspect ratio draws identically. If any code uses `drawable.naturalWidth` / `drawable.naturalHeight` to set a newly inserted picture layer's initial pixel size (e.g. `create.picture` or default size when width/height is omitted), verify and handle that carefully so inserting or editing a picture layer does not shrink its saved dimensions!
- Regenerate OpenAPI and frontend schema:
  - `uv run python scripts/export_openapi.py`
  - `npm run gen:api` in `src/ui`

## Invariants to preserve

- Layer coordinates saved to `listings/<name>/layers/<entry>.yaml` and `graphic-components/<id>.yaml` remain in the full-resolution scene's pixel coordinate space, identical to `core/layers/renderer.py`.
- SVG stickers continue to return `image/svg+xml` so `sizedSvg` in `assets.ts` still works.
- Transparent PNG layer pictures (designs, proofs, stickers) preserve alpha transparency in WebP output (`_render_editor_webp` already preserves alpha via `has_alpha`).
- `GET /api/layer-picture` without `editor` or `thumbnail` still returns the untouched original file (for any consumer needing full bytes).

## Tests

- Backend tests:
  - `GET /api/listings/{name}/layers/{entry}/context` includes `context.image.width` and `context.image.height` matching the template photo's dimensions.
  - `GET /api/layer-picture?src=...&editor=true` returns `image/webp` resized to <= `EDITOR_MAX_EDGE` with alpha preserved and `304` on matching `If-None-Match`; returns `image/svg+xml` untouched for SVG stickers.
- Frontend tests:
  - `ImageEditorDialog` / `ImageStrip` requests `scale=tile` for filmstrip entries and `scale=editor` for the canvas background when context provides `width`/`height`, passing the full-resolution `size` to `EditorWorkspace`.
  - Background editor tab does not mount while the desktop `ImageEditorDialog` is open, and restores cleanly when closed.
  - `pictureLoader` requests `editor=true` for layer pictures and does not corrupt newly placed or existing picture layer dimensions.
- Run `env -u ETSY_LISTINGS_ROOT uv run poe check` in cygwin zsh and `npm run test:design` in `src/ui`.
