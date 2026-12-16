# Free libraries for more gallery layer types

Date: 2026-12-12. Question: the gallery image editor has one layer type, the Polaroid
(`core/overlays/polaroid.py`, Pillow). The seller wants many more (text, stickers and badges,
shapes, frames, adjustments, filters, masks, blend modes, shadows, collages, background removal,
maybe AI edits) without us hand-building each one. Which free libraries, tools or services could
we integrate, and which fit best?

Constraints from the app (read from `docs/features/gallery-overlays-20261211/technical-design.md`
and the `feat/gallery-overlays-5-polaroid-ui` branch):

- Overlays are a pydantic discriminated union in `core/config/overlays.py`, stored in
  `listing.yaml`. `apply_overlays` folds them over the scene in paint order with a `match`, and
  `OVERLAY_REVISION` goes into every overlay hash.
- Rendering is server-side, deterministic and hashed, and goldens are compared on Windows and
  ubuntu CI with a per-channel tolerance of 3 (`tests/core/golden/conftest.py`). Pillow is pinned
  at 10.4.0 and OpenCV at 4.10.0.84.
- Captions use `ImageFont.Layout.BASIC` because Pillow's Windows wheels lay out text without
  libraqm.
- The editor preview is the server's render, served through `scene-preview?entry=...`.
- The technical design rules out a registry framework, plugin loading and a generic form builder.

Versions and dates below come from the PyPI JSON API, the npm registry and the GitHub API, all
queried on 2026-12-12.

## Short answer

- **No free library gives us a Canva-style layer engine with a deterministic Python renderer.**
  The full editors are either paid (Polotno, tldraw in production) or browser-only.
  The ones with a JSON scene and a server renderer (Fabric.js, Konva) need Node and draw
  differently in the browser than on the server.
- **Recommended: describe layers as SVG and render them with resvg via `resvg-py`.** resvg is
  Apache-2.0 and ships Windows wheels. It promises the same pixels on every platform, and it
  already does text from bundled fonts, shapes, gradients, clip paths, masks, `mix-blend-mode`,
  `feDropShadow`, blur and colour-matrix filters. Each new layer type becomes a small function
  that turns a pydantic model into an SVG fragment. A generic "sticker" layer can show any SVG or
  PNG file, so new stickers, badges and frames are new files, not new code.
- **Keep Pillow for raster-only steps** (brightness, contrast, saturation, sharpen, crop) and add
  **rembg with a commercially usable model** (`u2net`, `isnet-general-use` or `birefnet-*`) for
  background removal, as a cached derived image. rembg's *default* model, BRIA RMBG-2.0, needs a
  paid licence for commercial use.
- **Runner-up: Fabric.js (MIT) as the editor, rendered on the server by `@fabricjs/node`
  (node-canvas/Cairo).** It gives us a real drag/rotate/text-edit editor and a JSON scene for
  free. The cost is a Node runtime beside FastAPI, a browser preview (Skia) that doesn't match the
  final render (Cairo), and font and Cairo differences between Windows and ubuntu that put
  cross-platform goldens at risk. Konva (MIT) is the same trade with a similar API.
- Image services (imgproxy OSS, Thumbor, imaginary) don't help. imgproxy keeps text watermarks
  and colour adjustments for Pro, Thumbor doesn't claim Windows support, and imaginary's last
  release was in 2020.

## Comparison

Fit is for this app: 5 means it fits the declarative, deterministic, Windows+ubuntu, Python
pipeline as it is.

| Name | What it does | Licence | Server-side Python? | Deterministic? | Windows? | Maintenance (latest seen) | Fit |
|---|---|---|---|---|---|---|---|
| resvg + resvg-py | SVG to PNG, with text, filters, masks and blend modes | Apache-2.0 (resvg), MIT (resvg-py) | Yes | Yes, same pixels across platforms (stated) | Wheels | resvg v0.51.0 (2026-12-07); resvg-py 0.5.0 (2026-08-24) | **5** |
| Pillow | Raster compositing, ImageChops blend modes, enhance, filters, text | MIT-CMU | Yes (in use) | Yes with pins, BASIC text layout | Wheels | 13.0.0 (2026-10-16); app pins 10.4.0 | 4 (raster steps) |
| rembg | Background removal (ONNX) | MIT; models vary | Yes | Mostly; cache the output | Pure-Python wheel + onnxruntime wheels | 2.0.92 (2026-12-11) | 4 (one layer type) |
| Fabric.js + @fabricjs/node | Canvas editor, JSON scene, filters, text | MIT | No (Node) | Per backend; browser ≠ Cairo | node-canvas prebuilds | fabric 7.4.0 (2026-05-18) | 3 |
| Konva (+ canvas / skia-canvas / @napi-rs/canvas) | Canvas scene graph, JSON, Node backends | MIT | No (Node) | Per backend | Yes | 10.14.0 (2026-12-09) | 3 |
| pyvips / libvips | Fast raster ops, 25+ PDF blend modes, `composite` | MIT (pyvips), LGPL-2.1 (libvips) | Yes | Raster yes; text goes through Pango/fontconfig | `pyvips[binary]` wheels | pyvips 3.2.0 (2026-08-29), libvips v8.19.0 (2026-11-30) | 3 |
| skia-python | Skia bindings: paths, shaders, blend modes, image filters | BSD-3-Clause | Yes | Likely on CPU raster; not verified across OSes | Wheels | 144.1 (2026-10-20) | 3 |
| Leafer UI (+ @leafer-ui/node) | Canvas editor engine with a Node renderer | MIT | No (Node) | Not verified | Not verified | 2.3.5 (2026-12-08) | 2 |
| Satori (+ resvg) | JSX/CSS subset to SVG | MPL-2.0 | No (Node) | SVG output; resvg then is | Yes | 0.64.3 (2026-12-01) | 2 |
| Typst / typst-py | Typesetting language to PNG/SVG/PDF | Apache-2.0 | Yes | Likely; not verified | Wheels | typst-py 0.15.2 (2026-11-05) | 2 |
| Wand / ImageMagick | ImageMagick bindings: composite operators, effects | MIT (Wand), ImageMagick licence | Yes | Depends on the installed IM build | Separate IM install | Wand 0.7.3 (2026-11-24) | 2 |
| OpenCV | Computer vision, warps, seamless clone | Apache-2.0 | Yes (in use) | Yes with pins | Wheels | 5.1.0.95 (2026-11-17); app pins 4.10 | 2 (helper) |
| scikit-image | Raster algorithms on NumPy | BSD-3-Clause | Yes | Yes | Wheels | 0.26.0 (2025-12-20) | 1 |
| pycairo | Cairo 2D vector drawing | LGPL-2.1 or MPL-1.1 | Yes | Cairo/font dependent | Wheels | 1.29.2 (2026-10-04) | 2 |
| CairoSVG | SVG to PNG via Cairo | LGPL-3.0+ | Yes | Cairo/font dependent | Needs native Cairo | 2.9.1 (2026-09-07) | 1 |
| psd-tools | Read/composite PSD files | MIT | Yes | Yes | Wheels | 1.28.0 (2026-12-11) | 1 |
| blend_modes | NumPy blend modes | MIT | Yes | Yes | Pure Python | 2.2.0 (2024-10-16), unmaintained | 1 |
| Playwright (Chromium screenshot) | HTML/CSS to image | Apache-2.0 | Yes | No across OS (stated) | Yes | 1.66.0 (2026-12-10) | 1 |
| imgproxy OSS | Image server: resize, blur, image watermark | Apache-2.0 (Pro is paid) | HTTP | Yes | Docker | v4.0.27 (2026-12-09) | 1 |
| Thumbor | Image server with filters, watermark, frame | MIT | Yes (server) | Yes | Not listed | 7.8.0 (2026-05-30) | 1 |
| imaginary | libvips HTTP server: watermark text/image | MIT | HTTP | Yes | Go/Docker | v1.2.4 (2020-08-12) | 0 |
| Polotno | Canva-like editor SDK, JSON, server render | Proprietary subscription | — | — | — | 4.26.0 (2026-12-07) | rejected |
| tldraw | Whiteboard SDK | tldraw licence, no production use without a key | — | — | — | 5.7.0 (2026-12-02) | rejected |

## Per-candidate notes

### SVG rendering

**resvg / resvg-py (recommended).**

- **Reproducible across platforms.** The README says "Since `resvg` doesn't rely on any system
  libraries it allows us to have reproducible results on all supported platforms. Meaning if you
  render an SVG file on x86 Windows and then render it on ARM macOS - the produced image will be
  identical. Each pixel would have the same value." It backs this with about 1600 regression
  tests ([resvg README](https://github.com/linebender/resvg)).
- **No native text rendering.** resvg draws text itself rather than through the OS
  ([same README](https://github.com/linebender/resvg)). That removes our raqm problem: shaping
  doesn't depend on which Pillow wheel is installed.
- **SVG 2 features we'd use** are marked implemented in the
  [SVG 2 changelog](https://github.com/linebender/resvg/blob/main/docs/svg2-changelog.md):
  `mix-blend-mode` (including `plus-lighter`), `isolation`, `mask-type`, `feDropShadow`, filter
  functions, `transform-origin` and partial `paint-order`.
- **What's missing.** `inline-size` (automatic text wrapping) is not implemented, so we'd break
  lines ourselves. The SVG 1.1 gaps are font-element features, `direction`, `unicode-bidi`,
  `color-profile` and similar
  ([unsupported.md](https://github.com/linebender/resvg/blob/main/docs/unsupported.md)).
- **Licence and release.** Apache-2.0; latest release v0.51.0, 2026-12-07 (GitHub API).
- **The Python binding.** `resvg-py` is MIT and ships Windows wheels. Version 0.5.0 was released
  2026-08-24 ([PyPI](https://pypi.org/project/resvg-py/)). Its single call, `svg_to_bytes`, takes
  `svg_string` or `svg_path`, `width`/`height`/`zoom`, `resources_dir`, `font_files`,
  `font_dirs`, `font_data` and `skip_system_fonts`, and returns raw PNG bytes
  ([resvg_py.pyi](https://github.com/baseplate-admin/resvg-py/blob/master/resvg_py.pyi),
  [usage.rst](https://github.com/baseplate-admin/resvg-py/blob/master/docs/usage.rst)). With
  `skip_system_fonts=True` plus bundled `font_files`, the output can't pick up a machine's fonts.
- **Bus factor.** resvg-py is a one-maintainer project with about 30 stars, and its README calls
  it "feature complete". It wraps a small API, though, so we could vendor it or swap it for the
  resvg CLI binary if it stalls.

**CairoSVG.** LGPL-3.0-or-later, 2.9.1 (2026-09-07)
([PyPI](https://pypi.org/project/CairoSVG/), [repo](https://github.com/Kozea/CairoSVG)). PyPI has
no Windows binary, because it needs a native Cairo library, and text goes through Cairo and system
fonts. Worse than resvg on every constraint we have.

**Satori.** Converts a JSX/CSS subset to SVG, using Taffy for flexbox and grid layout. It's not a
complete CSS implementation, and it accepts only pure, stateless JSX
([README](https://github.com/vercel/satori)). MPL-2.0, Node-only, 0.64.3 (2026-12-01, npm).
Useful if we wanted HTML-style layout for badges with automatic text wrapping, but it adds Node,
and its output still needs resvg.

**Typst (`typst-py`).** Apache-2.0, with Windows wheels. It compiles a document to PNG, SVG or
PDF with `typst.compile(..., format="png", ppi=...)`
([typst-py README](https://github.com/messense/typst-py), [typst](https://github.com/typst/typst)).
It's a page-typesetting language, a poor fit for free-placed layers on a photo. I didn't verify
blend-mode or filter support.

### Python raster libraries

**Pillow.** MIT-CMU ([LICENSE](https://github.com/python-pillow/Pillow/blob/main/LICENSE)).
Latest 13.0.0 (2026-10-16, [PyPI](https://pypi.org/project/pillow/)); the app pins 10.4.0.

- **Blend modes.** `ImageChops` has `multiply`, `screen`, `overlay`, `soft_light`, `hard_light`,
  `darker`, `lighter`, `difference`, `add`, `subtract` and `blend`/`composite`
  ([ImageChops.rst](https://github.com/python-pillow/Pillow/blob/main/docs/reference/ImageChops.rst)).
  `ImageEnhance` (brightness, contrast, colour, sharpness) and `ImageFilter` cover adjustments.
- **Text.** Wheels include a modified libraqm that loads FriBiDi at runtime. On Windows that
  needs a separately compiled `fribidi.dll`, and text direction and font features need raqm
  ([building-from-source.rst](https://github.com/python-pillow/Pillow/blob/main/docs/installation/building-from-source.rst)).
  This is why the app pins `Layout.BASIC`.
- **What it doesn't give us** is a scene model. Every layer stays hand-written drawing code, as
  the Polaroid is. Use it for the steps that are a one-line call: adjustments and filters.

**pyvips / libvips.** pyvips is MIT and libvips is LGPL-2.1.

- **Install.** `pip install "pyvips[binary]"` brings a prebuilt libvips for Windows, macOS and
  Linux ([pyvips README](https://github.com/libvips/pyvips)); `pyvips-binary` is LGPL-3.0+,
  8.18.8 (2026-11-28, [PyPI](https://pypi.org/project/pyvips-binary/)).
- **Compositing.** `composite` has the full PDF blend-mode set: multiply, screen, overlay,
  darken, lighten, colour dodge and burn, hard and soft light, difference, exclusion, hue,
  saturation, colour and luminosity
  ([conversion.h](https://github.com/libvips/libvips/blob/master/libvips/include/vips/conversion.h)).
- **Text** goes through Pango/Cairo
  ([text.c](https://github.com/libvips/libvips/blob/master/libvips/create/text.c)), so output can
  vary by platform. Fast, but no scene model, so we'd still write each layer.

**Wand / ImageMagick.** Wand is MIT
([LICENSE](https://github.com/emcconville/wand/blob/master/LICENSE)), 0.7.3 (2026-11-24). It
needs a separately installed ImageMagick and `MAGICK_HOME` on Windows
([install guide](https://github.com/emcconville/wand/blob/master/docs/guide/install.rst)).
ImageMagick's own licence allows commercial use
([LICENSE](https://github.com/ImageMagick/ImageMagick/blob/main/LICENSE)). Output depends on the
installed IM build and its delegates, which breaks the pinned-wheel determinism we rely on.

**OpenCV.** Apache-2.0 (`opencv-python-headless` 5.1.0.95, 2026-11-17,
[PyPI](https://pypi.org/project/opencv-python-headless/)). Already a dependency. Good for
perspective warps (putting art into a frame), but not a layer system.

**scikit-image.** BSD-3-Clause
([LICENSE.txt](https://github.com/scikit-image/scikit-image/blob/main/LICENSE.txt)), 0.26.0
(2025-12-20). Algorithms, not compositing. Not needed.

**skia-python.** BSD-3-Clause, wheels for Windows, Linux and macOS, 144.1 (2026-10-20). On Linux
it needs libEGL, OpenGL and fontconfig installed
([README](https://github.com/skia-python/skia-python)), which is extra CI setup. It gives Skia's
blend modes, shaders and image filters, but only as an imperative API. Choosing it means writing
every layer ourselves on a lower-level API than Pillow. I didn't verify cross-OS pixel identity.

**pycairo.** LGPL-2.1 or MPL-1.1
([COPYING](https://github.com/pygobject/pycairo/blob/main/COPYING)), 1.29.2 with Windows wheels.
Imperative vector drawing, and Cairo text rendering depends on platform fonts.

**psd-tools.** MIT, 1.28.0 (2026-12-11). Composites basic pixel layers and most blend modes, but
"many layer effects" and text editing are unsupported
([README](https://github.com/psd-tools/psd-tools)). Only useful if the seller designed overlays
in Photoshop, which nothing suggests.

**blend_modes.** MIT, NumPy. The README says "This project is no longer maintained"
([README](https://github.com/flrs/blend_modes)). Pillow and resvg already cover its modes.

### HTML/CSS rendering

**Playwright / Chromium.** Apache-2.0, 1.66.0 (2026-12-10). Playwright's own docs say "Browser
rendering can vary based on the host OS, version, settings, hardware ... headless mode" and that
"Screenshots differ between browsers and platforms due to different rendering, fonts and more"
([test-snapshots-js.md](https://github.com/microsoft/playwright/blob/main/docs/src/test-snapshots-js.md)).
That rules out one golden set for Windows and ubuntu.

### Browser editors with a JSON scene

**Fabric.js (runner-up).** MIT, 7.4.0 (2026-05-18, npm).

- **Features.** Built-in shapes, controls, image filters, gradients and patterns, with JSON and
  SVG input and output.
- **Server rendering.** Node is supported through `@fabricjs/node` (`StaticCanvas`), which
  depends on node-canvas and jsdom ([README](https://github.com/fabricjs/fabric.js)). node-canvas
  is MIT and Cairo-backed, with prebuilt binaries for Windows x64/x86/arm64
  ([README](https://github.com/Automattic/node-canvas); MIT per npm, 3.2.5, 2026-12-10).
- **Fit.** The browser draws with its own canvas while the server draws with Cairo, so preview
  and final can differ, and server fonts and anti-aliasing can differ between Windows and ubuntu.
  It also adds Node to a Python app.

**Konva.** MIT ([LICENSE](https://github.com/konvajs/konva/blob/master/LICENSE)), 10.14.0
(2026-12-09).

- **Server rendering.** In Node it needs `canvas`, `skia-canvas` or `@napi-rs/canvas` as the
  backend. You "Use the same scene graph API for server-side rendering", but "canvas feature
  support depends on the selected backend" ([README](https://github.com/konvajs/konva)).
- **Fit.** The same trade as Fabric. `react-konva` would sit naturally in our React UI.
  `@napi-rs/canvas` (MIT, 1.2.1, 2026-11-25) and `skia-canvas` (MIT, 4.0.2, 2026-12-03) are
  Skia-based, which brings the server closer to Chrome's rasteriser. I didn't verify that they
  match.

**Leafer UI.** MIT, with a Node renderer package `@leafer-ui/node` (2.3.5, 2026-12-08, npm). The
GitHub description pitches it as a canvas engine for editable graphics apps
([repo](https://github.com/leaferjs/leafer-ui)). The docs are mostly in Chinese, and I didn't
check determinism or Windows support.

**Open-source "Canva-like" editors** (all browser apps built on these engines, none with a Python
renderer):

- [ikuaitu/vue-fabric-editor](https://github.com/ikuaitu/vue-fabric-editor): MIT, Vue, Fabric.
- [salgum1114/react-design-editor](https://github.com/salgum1114/react-design-editor): MIT,
  React, Fabric.
- [scaleflex/filerobot-image-editor](https://github.com/scaleflex/filerobot-image-editor): MIT,
  Konva. Still on 5.0.0-beta.159 (2026-06-02).
- [viliusle/miniPaint](https://github.com/viliusle/miniPaint): MIT, a Photoshop-like app.
- [nhn/tui.image-editor](https://github.com/nhn/tui.image-editor): MIT, archived.
- [lidojs/canva-clone](https://github.com/lidojs/canva-clone): no licence file per the GitHub
  API, so not usable.

At most they'd be a source of UI ideas or code to copy for a Fabric/Konva editor.

**Pixi.js** (MIT, 8.23.0) is a WebGL renderer for games and animation. I found no maintained
official Node renderer. **Excalidraw** (MIT) is a hand-drawn-style whiteboard, wrong aesthetic
and model.

**Full design apps.** **Graphite** (Apache-2.0, [repo](https://github.com/GraphiteEditor/Graphite))
and **Penpot** (MPL-2.0, [repo](https://github.com/penpot/penpot)) are standalone apps, not
embeddable layer renderers for our pipeline.

### Self-hosted image services

**imgproxy OSS.** Apache-2.0, v4.0.27 (2026-12-09). The OSS edition does resize, crop, blur,
sharpen, pixelate and *image* watermarks. Custom watermark URLs, **text watermarks**, watermark
size, rotate and shadow, **brightness, contrast, saturation**, monochrome, duotone, colorize and
gradient are all marked `((pro))`
([processing.mdx](https://github.com/imgproxy/imgproxy-docs/blob/master/docs/usage/processing.mdx),
[watermark.mdx](https://github.com/imgproxy/imgproxy-docs/blob/master/docs/features/watermark.mdx)).
The free tier is a subset of what Pillow already does.

**Thumbor.** MIT, 7.8.0 (2026-05-30). Filters include blur, brightness, contrast, saturation,
colorize, curve, frame, round_corner, rotate, noise, convolution and watermark
([filters/](https://github.com/thumbor/thumbor/tree/master/thumbor/filters)). It's built on
Pillow, and its classifiers list only macOS and Linux
([pyproject.toml](https://github.com/thumbor/thumbor/blob/master/pyproject.toml)). URL-based
filters, no layer model, and Pillow does the same in-process.

**imaginary.** MIT. Text and image watermarks over libvips
([README](https://github.com/h2non/imaginary)). Latest release v1.2.4 dates from 2020-08-12, last
push 2025-11-08. Unmaintained.

### Local AI edits

**rembg.** MIT, 2.0.92 (2026-12-11, [PyPI](https://pypi.org/project/rembg/)). Downloads ONNX
models to `~/.rembg/models/`. Its README warns: "Model weights carry their own licenses,
independent of rembg's MIT license" ([README, Models](https://github.com/danielgatis/rembg)).

- **Usable commercially.**
  - `u2net`, `u2netp`, `u2net_human_seg` and `silueta` come from U-2-Net, Apache-2.0
    ([repo](https://github.com/xuebinqin/U-2-Net)).
  - `isnet-general-use` comes from DIS, Apache-2.0 ([repo](https://github.com/xuebinqin/DIS)).
  - `birefnet-*` come from BiRefNet, MIT ([repo](https://github.com/ZhengPeng7/BiRefNet)).
- **Trap: the default model.** It is `bria-rmbg` (RMBG-2.0), which "is released under a BRIA
  license that requires a paid agreement for commercial use" (README). Always pass the model
  explicitly.
- **Other caveats.** `ben3` also carries Meta's DINOv3 licence. `withoutbg` and `atlascloud` are
  paid cloud backends that upload the image (README).

**@imgly/background-removal(-node).** AGPL-3.0
([repo](https://github.com/imgly/background-removal-js)). Rejected for the licence.

**Inpainting and upscaling.** IOPaint (Apache-2.0) is archived
([repo](https://github.com/Sanster/IOPaint)). Real-ESRGAN (BSD-3-Clause) was last pushed
2024-08-06 ([repo](https://github.com/xinntao/Real-ESRGAN)). Both are possible later. The
existing Kittl and Kie flows already cover generation and upscaling, outside the free
constraint.

## Integration sketch 1 (recommended): SVG layers rendered by resvg

### Model

Keep the discriminated union and add types beside `Polaroid` in `core/config/overlays.py`.
For example:

- `Text{type:"text", text, font: Literal[...bundled...], size, colour, x, y, rotate, align,
  shadow: Shadow | None, blend: Blend = "normal"}`
- `Sticker{type:"sticker", image: OverlayImage, x, y, scale, rotate, opacity, blend}`: any SVG or
  PNG from `common-media`, so badges, stamps, frames and seasonal stickers become files, not code
- `Shape{type:"shape", kind: Literal["rect","ellipse","ribbon"], fill, stroke, radius, ...}`
- `Adjust{type:"adjust", brightness, contrast, saturation}`
- later `Cutout{type:"cutout", image: OverlayImage, model: Literal["u2net","isnet-general-use","birefnet-general"]}`

Positions should be fractions of the scene width, as the Polaroid's sizes already are.

### Renderer

A new `core/overlays/svg.py`:

1. Each vector layer type has `fragment(layer, ctx) -> str`, which returns an SVG `<g>`. Examples:
   `<text>` with explicit `<tspan>` lines; `<image href=... preserveAspectRatio=...>`;
   `filter="drop-shadow(...)"` or `<feDropShadow>`; `style="mix-blend-mode:multiply"`;
   `<clipPath>` and `<mask>` for frames and shaped crops.
2. Group consecutive vector layers into one document:
   `<svg width=W height=H><image href="scene.png"/>…fragments…</svg>`.
3. Rasterise with
   `resvg_py.svg_to_bytes(svg_string=..., skip_system_fonts=True, font_files=[bundled fonts], resources_dir=...)`,
   then `Image.open(BytesIO(png))`.
4. Run raster-only layers (`Adjust`, `Cutout`) with Pillow or rembg between vector runs.
   Adjustments can also be SVG filters (`feColorMatrix`, `feComponentTransfer`), which resvg
   supports, so all of them could stay in SVG.

`apply_overlays` keeps its signature and its `match`. The Polaroid can stay on Pillow. Moving it
to SVG (rect, image, text, rotate, shadow) would change its pixels, so that's an optional later
step behind an `OVERLAY_REVISION` bump.

### Hashing and goldens

- Add the resvg-py version (`resvg_py.__resvg_version__`, exposed per the `.pyi`) and the bundled
  font hashes to the overlay hash beside `OVERLAY_REVISION`. Pin `resvg-py` exactly, as Pillow
  and OpenCV are pinned.
- resvg's stated cross-platform identity means one golden per layer type should pass on Windows
  and ubuntu at the existing tolerance of 3. Verify this with a spike before building on it: one
  `Text` + `Sticker` + blend + shadow golden, rendered on both CI platforms.
- The base scene comes in as an `<image>`, so resvg resamples it if `width`/`height` differ.
  Render at the scene's native size so the mockup pixels pass through unchanged.

### What we'd still build

- A pydantic model and an SVG fragment function per layer type. That's tens of lines each, not a
  drawing engine.
- Line-breaking for text, since resvg has no `inline-size`.
- A small curated font set. OFL fonts, bundled as Gochi Hand is.
- One properties form per type in `EditImageDialog.tsx`. The technical design rules out a generic
  form builder. With several types, generating forms from the pydantic JSON schema (already
  exported to `schema.ts`) is a decision for the seller to revisit.
- Drag-to-position, if wanted. The browser can draw the same SVG inline for instant feedback
  while dragging, with the server PNG still the truth for Save, the tile and Etsy. Browsers and
  resvg differ slightly, so the inline view is a guide only.

## Integration sketch 2 (runner-up): Fabric.js scene, Node renderer

- **Model.** Store the Fabric JSON (`canvas.toJSON()`) per entry in `listing.yaml`, or a typed
  subset of it, validated by a pydantic model that mirrors the Fabric object types we allow.
- **Editor.** Replace the properties panel with a Fabric canvas: selection handles, text editing
  and built-in filters for free.
- **Renderer.** A small Node script (`@fabricjs/node`, `StaticCanvas.loadFromJSON`, `toBuffer`)
  that the render stage runs as a subprocess with the scene PNG and the JSON. Node becomes a
  runtime dependency of the Windows service and of both CI images.
- **Goldens.** node-canvas uses Cairo and system-configured fonts. Expect per-platform
  differences above tolerance 3 in text and anti-aliasing, so either separate Windows and ubuntu
  goldens or a looser tolerance for overlay goldens. Register fonts explicitly. Konva on
  `@napi-rs/canvas` might narrow the gap to Chrome; that's unverified.
- **Cost.** A second language runtime, a preview that isn't the final render, and the Fabric JSON
  model leaking into our YAML. That's why it's second.

## Rejected because

- **Polotno**: paid. Its licence allows 30 days of evaluation, and "Production use requires a
  valid Polotno subscription", including internal tools
  ([LICENSE.md in polotno@4.26.0](https://unpkg.com/polotno@4.26.0/LICENSE.md)).
- **tldraw**: its licence forbids use "in Production Environments" without a commercial or trial
  key, and enforces a watermark and licence checks
  ([LICENSE.md](https://github.com/tldraw/tldraw/blob/main/LICENSE.md)). It's also a whiteboard.
- **@imgly/background-removal-js**: AGPL-3.0.
- **rembg's default `bria-rmbg` model**: commercial use needs a paid BRIA agreement. rembg itself
  is fine with other models.
- **imgproxy OSS**: text watermarks and colour adjustments are Pro-only.
- **imaginary**: unmaintained, last release 2020.
- **Thumbor**: no Windows support listed; a URL filter service over Pillow, which we already
  have.
- **Playwright/Chromium screenshots**: not reproducible across OSes, per Playwright's own docs.
- **CairoSVG and pycairo as the main renderer**: Cairo and system fonts make output
  platform-dependent; CairoSVG has no Windows binary.
- **blend_modes**: unmaintained, and Pillow and resvg cover it.
- **Excalidraw and Pixi.js**: wrong model (whiteboard, game renderer), no maintained server
  renderer found.
- **psd-tools, scikit-image**: solve different problems.
- **tui.image-editor**: archived. **lidojs/canva-clone**: no licence file.
- **Wand/ImageMagick**: works, but needs a system install and its output varies with the build.
  No scene model.

## Not verified

- That resvg-py output is bit-identical on our Windows and ubuntu CI. resvg states it; we should
  spike it.
- Cross-OS determinism of skia-python, Leafer and the Skia-based Node canvases.
- Typst's support for blend modes and filters.
