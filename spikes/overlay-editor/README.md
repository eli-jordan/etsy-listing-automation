# Overlay editor spike (throwaway, never merge)

This prototype tests overlay presets with variables, a react-konva editor in the style of tldraw, and whether one element-composition path renders the same in Chrome and in Node (Skia).

## Run

```sh
cd spikes/overlay-editor
npm install
env -u ETSY_LISTINGS_ROOT uv run python scripts/make_fixture.py   # reads the sim workspace, writes public/fixture/
npm run dev                                                       # http://localhost:8203
```

The project state lives in `cache/project.json`, which the dev server saves. Fonts are fetched once from Google Fonts into `cache/fonts/`, and the browser and Node load the same TTF.

## Parity check

```sh
env -u ETSY_LISTINGS_ROOT uv run --with playwright --with numpy --with pillow python parity.py
```

This needs the dev server running. The check renders every saved image twice:

- in Node, with `render-node.mjs`, which uses `konva/napi-backend` and `@napi-rs/canvas`;
- in Chromium, on `/render.html`.

It then compares the two results in two ways:

- The Konva node trees must match exactly.
- The pixels must match within a per-channel tolerance of 3. A pixel only counts as a difference if a 5×5 block of differences survives erosion, and the budget for those is 0. Anti-aliased edges are allowed to differ.

Results on 2026-12-12 (5 images, 2048²). All 5 passed: the trees matched and no solid-block pixels differed.

| Image | Edge px differing | Max channel diff | Node render |
|---|---|---|---|
| foo / hanging-on-fence-mustard (Polaroid with a sample photo) | 0.057 % | 75 | 1.2 s |
| boho-raccoon / fence-black (arc text in Bangers with synthetic bold, round badge with arc text, name tag, Polaroid) | 0.291 % | 197 | 1.2 s |
| stained-glass-raccoon / fence-white | 0.038 % | 79 | 0.9 s |
| boho-raccoon / woman-holding-a-bag-navy (linked preset with the listing name) | 0.073 % | 140 | 0.9 s |
| calligraphy-capybara / umbrella-white | 0.083 % | 200 | 0.7 s |

Differences only appear on glyph edges. For this check to hold:

- Elements are described once and interpreted twice. `src/core/describe.js` turns them into a `{className, attrs, children}` description. `SpecNode.jsx` (React) and `build.js` (imperative, used by Node, thumbnails and export) both build Konva from that description, and both run the same `finish()` step.
- SVGs are rasterised at a fixed 1024 on both sides (`sizedSvg`), so neither side uses its own SVG renderer at display size.
- Fonts come from the same TTF file on both sides.

## Code map

- `src/core/model.js` defines the elements and presets (text, image, shape, SVG art). Variable kinds: text, number, colour, show/hide, image and sample image.
- `src/core/resolve.js` turns presets plus variables into concrete elements. Each value is taken from the per-image override, then the listing data, then the preset default.
- `src/app/*` is the editor:
  - a bounded artboard: the picture is fitted between the floating panels, zoom runs from fit to 800 %, and panning stops at its edges;
  - a "Listings | Presets" switch at the top left; the Presets side lists every preset and opens the picked one in the preset editor, which shows the preset with its default values;
  - a bottom dock with single-key shortcuts (V select, H hand, T text, S shape, I image, E emoji/stickers, L presets). The dock's Text button drops a "Your text" in the middle, ready to type; the T key arms click-to-place;
  - one contextual panel at the top right;
  - undo, copy and paste, transform handles, and in-place text editing.
- `server/fonts-cache.mjs` is the Vite middleware that fetches the Google Fonts catalogue and caches the TTFs.
- `public/stickers/fluent/` holds a few Fluent Emoji (MIT).

## UI flows checked in the browser (T3 preview)

- Text tool, with real clicks at fit and zoomed in:
  - clicking creates a text and focuses an in-place editor; the dock button does the same in the middle;
  - Escape, or clicking elsewhere on the canvas, commits the text. Any UI change that ends the edit commits it first (`setEditorFlush` in `store.js`), because the textarea unmounts before its blur fires;
  - font search (Bangers) works, as do curve, colour and outline.
- Copy and paste works on the same image and across images, and undo navigates back.
- Ctrl+A, then Save as preset, opens the preset canvas. From there:
  - bind Content to a new variable, which is named Caption;
  - set its default from listing data (Listing name);
  - save. The instance stays linked.
- The presets library (L) shows thumbnails rendered with the current listing's data. Adding a preset to a second listing picks up that listing's name.
- The Presets view: switching presets, New preset, Save, and the unsaved-changes guard (a toast with Discard).
- Edit freely asks for confirmation, then unlinks, and Undo re-links.
- The image tool shows the listing design, with an Upload button.

## Not exercised

- Drag, rotate and resize handles, and marquee selection: the driver cannot do real pointer drags.
- Uploading a file.
- Exporting to PNG, which downloads a file.
