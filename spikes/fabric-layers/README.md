# SPIKE: Fabric.js layer editor, rendered in Node and in Chrome

Throwaway (branch `spike/fabric-layers`, never merge). Question: if we drop byte-identical
cross-platform renders, can Fabric.js give the gallery editor many layer types, and how do its
two server-side renderers compare?

One layer model (`layers.mjs`, what `listing.yaml` would hold: text, polaroid, sticker SVG,
vignette, each with position, angle, scale, opacity, blend) builds the picture in all three:

- `editor.html`: the Edit image dialog with a Fabric canvas (drag, rotate, resize, type on the
  image, layer list, properties, blend modes, snap-to-corner pad).
- `render-node.mjs`: `fabric/node` (node-canvas 3.2, Cairo).
- `render.html` + `render_chrome.py`: Playwright's Chromium (Skia).

Run: `npm install`, `uv run python serve.py 8137`, open http://localhost:8137/editor.html;
`node render-node.mjs 5`; `uv run python render_chrome.py 5`; `uv run python drag_fps.py`.

## Results (Windows 10, this machine, 2026-12-12; scene = 2048 mockup + 4 layers)

| | Node (Cairo) | Chrome (Skia, Playwright) |
|---|---|---|
| Start-up | 0.6-0.9 s import | 0.5 s launch + 0.75 s page |
| First render | 1.5 s | 1.6 s |
| Warm render, PNG level 6 / 3 | 2.5 s / 1.0 s | 1.0 s (build 0.12, encode 0.22, rest = base64 hand-off to Python) |
| Bundled font (Gochi Hand) | **Fails**: `registerFont` loads nothing on Windows; text falls back to Sans | Works (FontFace) |
| Group drop shadow | **Wrong**: shadows each child (grey band inside the card) | Correct |
| Matches the editor | No (different engine, 5.6 % of pixels differ by > 3) | Same engine as the seller's Chrome |

For reference, today's Pillow PNG save of a 2048 mockup takes 2.6 s at level 6, 0.6 s at level 1.

Editor drag (headless Chromium, real mouse): canvas drawn at 2048 and scaled by CSS = 18 ms
median, 95 ms p90 (janky); drawn at screen size with Fabric zoom = 17 ms median, 22 ms p90 (smooth).

node-canvas 2.11 (older fonts code) has no Node 24 prebuild and would need a GTK toolchain.
