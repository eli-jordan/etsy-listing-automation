# SPIKE: react-konva layer editor, rendered in Node and in Chrome

Throwaway (branch `spike/fabric-layers`, never merge). It is the same scene, editor and measurements
as `../fabric-layers`, built with Konva 10.14 and react-konva 19.3 so that the two can be compared.

- `src/scene.js`: the layer model (same as Fabric's) plus the shared card and vignette geometry.
- `src/describe.js`: **the only place a layer's picture is described.** Each layer type is a pure
  function from the model to a tree of plain data (`{className, attrs, children}`). `finish()`
  holds the steps that need a live node (image crop, centring measured text, filters), and both
  interpreters call it.
- `src/SpecNode.jsx` (browser, 46 lines) and `src/build-node.js` (Node, 11 lines): the two
  interpreters. Neither knows any layer type.
- `src/Layers.jsx`: `<SceneStage>`, adding only the editor's handles and handlers.
- `src/Editor.jsx`: the Edit image dialog. The layer model is React state, and the canvas, list,
  properties and JSON are all views of it.
- `render.html` + `src/render-main.jsx` + `render_chrome.py`: Playwright's Chromium mounts the
  same `<SceneStage>` at 2048 and exports a PNG.
- `render-node.mjs`: `konva/napi-backend` (`@napi-rs/canvas`, Skia), through `build-node.js`.
- `parity.py` + `src/fixtures.js`: the drift test (below).
- `compare.py`: pixel diffs against the Fabric renders, plus side-by-side crops in `out/`.

Run: `npm install && npm run build`, `uv run python serve.py 8202`, open
http://localhost:8202/; `node render-node.mjs 5`; `uv run python render_chrome.py 5`;
`uv run python drag_fps.py`; `uv run python shots.py`; `uv run python compare.py`.

## Results (Windows 10, 2026-12-12, scene = 2048 mockup + 4 layers)

| | Fabric · Node (Cairo) | Fabric · Chrome | Konva · Node (Skia) | Konva · Chrome |
|---|---|---|---|---|
| Start-up | 0.6-0.9 s import | 0.5 s launch + 0.75 s page | **0.15 s import** | 1.5 s launch + 1.1 s page |
| Warm render | 2.5 s (level 6) / 1.0 s (level 3) | 1.0 s | 1.45 s (build 0.09, PNG encode 1.36) | 1.0 s (build 0.07, encode 0.28) |
| Bundled font | **Fails** (falls back to Sans) | Works | **Works** (`GlobalFonts.registerFromPath`) | Works |
| Drop shadow | **Wrong** (grey band in the card) | Right | Right | Right |
| SVG sticker text | n/a (font fails) | Right (SVG parsed to vectors) | Right (font embedded in the SVG) | Right (font embedded in the SVG) |
| Pixels off the Chrome render by > 3 | 5.6 % | — | **0.16 %** (glyph edges only) | — |

- Konva Chrome vs Fabric Chrome: 2.1 % of pixels differ. The sticker is drawn at a slightly
  different size, and there are small text-metric and saturation-filter differences.
- Editor drag (headless Chromium, real mouse, drawn at screen size): Fabric 17 ms median and
  18 ms p90; Konva 16.9 ms median and 17.9 ms p90. Both run at 60 fps.
- Node PNG encode (1.36 s) is most of Konva's Node time. `@napi-rs/canvas` has no compression
  level setting. Encoding the raw pixels with a faster encoder would bring it near the Chrome
  path's time.

## How they compare to build with

| | Fabric | Konva |
|---|---|---|
| Editor code | 261 lines of imperative DOM in `editor.html`: rebuild or patch objects, then repaint the panes by hand | 253 lines of React. Each layer is a component and the panes are views of state, just like the app's own UI |
| Shared render code | One `buildLayer` for editor, Node and Chrome (181 lines) | One description (`describe.js`, 160 lines) plus two small interpreters (57 lines), checked by `parity.py` |
| Typing on the image | Built in (`Textbox`) | Hand-written textarea overlay (~40 lines, the pattern from Konva's docs) |
| SVG | Parsed into vector objects (editable) | Drawn as an image. Its fonts must be embedded, because an SVG drawn as an `<img>` can't see page fonts |
| Fits the app | Separate object model to sync with React | react-konva matches the app's React + TS stack |

## Drift test (`uv run python parity.py`)

It renders every fixture in `src/fixtures.js` in Node and in Chromium (through the editor's own
components). The fixtures are worst cases: every blend mode, rotated and filtered Polaroids, text
close to its wrap width, hidden layers and opacity. Each fixture gets two checks:

1. **Trees.** Both interpreters must build the same Konva tree, attribute by attribute (editor-only
   event wiring left out). This catches interpreter drift of any size and names the attribute.
2. **Pixels.** No solid 5×5 block may differ by more than 3 per channel. This catches the two
   Skias drawing the same tree differently, e.g. font metrics changing a wrap. Anti-aliasing at
   glyph edges differs by up to 0.57 % of pixels in text-heavy scenes, but only along 1-2 px
   edges, so a %-of-pixels budget would punish scenes with lots of text.

All five fixtures pass. Faults injected one at a time, then reverted:

| Fault | Caught by |
|---|---|
| Node draws text 1 % larger (font-metric drift) | Pixels: 2,670-17,773 solid px. Trees too: `fontSize 119.18 vs 118` |
| Node forgets the saturation filter | Pixels: 409,745 solid px. Trees too: `filters: node has 0, chrome 1` |
| Editor alone rounds card corners by 6 px | **Pixels miss it** (thinner than 5 px). Trees: `cornerRadius: node None vs chrome 6` |
