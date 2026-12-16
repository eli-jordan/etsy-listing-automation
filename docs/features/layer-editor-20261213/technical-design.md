# Layer editor technical design

Status: agreed 2026-12-13 and built. Where a PR departed from it, [plan.md](plan.md) says so under
that PR. The [spec](spec.md) owns what the feature does and
[interactions.md](interactions.md) owns the UI. This document says how it's built and where. Paths are
relative to `src/etsy_listings/` unless they start with `src/ui/`, `scripts/`, `tests/` or `docs/`.

**Principle:** extend the seams that exist and add as little as possible. Each rule lives in one
function, and the server and the UI call it rather than copy it. One description of layers, one
resolver, one Konva builder — in TypeScript — used by the editor and by the Node renderer alike.
Python never re-implements reference evaluation or drawing.

## Shape of the solution

```
                 src/ui/src/layers/core   (TypeScript, no DOM, no React)
                 refs · model(ATTRS) · resolve · describe · build(Konva)
                    │                                   │
     browser editor (react-konva)            Node renderer (konva/napi-backend,
     src/ui/src/layers/editor/*              @napi-rs/canvas) src/ui/renderer/main.ts
                    │                                   │ JSON lines over stdin/stdout
     /api/... layer files, components,       core/layers/renderer.py  (warm worker)
     context, fonts, stickers, uploads              │
                    └──────────── Python ───────────┘
          files · validation · render stage work · Etsy media · migration
```

## The shared core (`src/ui/src/layers/core/`)

Port the prototype's `src/core/` to TypeScript, keeping behaviour and tests:

- `refs.ts` (`refs.js`): reference syntax, labels, scopes, the picker catalogue, `evaluate` with
  issues (missing, cycle, scope, unknown), `fits(refKind, slotKind)`, `coerce`.
- `model.ts` (`model.js`): element types, `ATTRS` (key, label, kind, section, default,
  factor, unit, min/max/step, options, `when`; kind, `max` and options pick the control), `KINDS`, `KIND_DEFAULTS`, `SHAPES`, `SIZE = 2048`.
- `resolve.ts` (`resolve.js`): `resolveNodes`, `resolveElement`, `detachInstance`, `issuesFor`,
  `needs` (pictures and fonts a resolved scene uses). Hidden layers (`visible: false`, including a
  hidden copy) are skipped.
- `describe.ts` and `build.ts` (`describe.js`, `build.js`): the `{className, attrs, children}`
  description and the imperative Konva builder with its `finish()` step, `sizedSvg` (SVGs rasterised
  at a fixed 1024 on both sides).
- `ops.ts`: the document operations from the prototype's `src/app/actions.js` as pure functions over a
  layer list or a component: detach, delete component (returns one image's rewritten layers),
  resize component around the centre, rename / remove / re-kind a variable or field (rewriting
  references), group / ungroup, reorder, paste with new ids.
- `seeds.ts`: the seed components, from `seeds.json`. `core/layers/seeds.py` reads the same file for `setup` and the
  migration script; the wheel carries it.
- `schema.ts` → a generated `layers-schema.json` (per element type: attribute keys, kinds and
  defaults; the kinds; the reference roots). It's the single source the Python validator reads.

The core imports nothing from the DOM, React or the app. Vitest covers it (port the prototype's
behaviour: every README flow that is pure logic becomes a test).

## File formats

All YAML, through the workspace's existing YAML source handling (ADR-0055 keeps comments and
formatting on edit). Attributes equal to their `ATTRS` default are omitted when writing.

**Graphic component**, `graphic-components/<id>.yaml`:

```yaml
name: Round badge
size: [520, 520]
variables:            # ordered
  top:       {label: Top line,  kind: text,    default: Made for}
  font:      {label: Font,      kind: font,    default: Bebas Neue}
  icon:      {label: Icon,      kind: image,   default: "sticker:fluent/paw_prints"}
  show_icon: {label: Show icon, kind: visible, default: true}
elements:             # bottom first
  - {id: disc, type: shape, shape: ellipse, x: 260, y: 260, width: 500, height: 500, fill: "{var.badge_colour}"}
  - {id: icon, type: image, src: "{var.icon}", x: 260, y: 260, width: 180, height: 180, visible: "{var.show_icon}"}
  - {id: bottom, type: text, text: "{var.bottom}", x: 260, y: 415, width: 260, arc: -110, fontFamily: "{var.font}", fontSize: 64}
```

The id is the file stem: a slug of the name at creation (`round-badge`, then `-2`…), never changed.
`new_component_id(existing, name)` is the only place ids are made.

**An image's layers**, `listings/<name>/layers/<entry id>.yaml`:

```yaml
layers:               # bottom first, like the prototype's `elements`
  - {id: inst_1, type: component, component: polaroid, x: 1650, y: 1560, rotation: -6, scale: 1,
     values: {caption: "Rocky's real face"}}
  - {id: el_2, type: text, text: "{listing.field.gift_line}", x: 1024, y: 180, fontFamily: Caveat, fontSize: 96,
     groupId: g_1}
```

`type: component` is the prototype's `type: "instance"`; `component:` is its `preset:`. Ids are the
prototype's `uid()` style, unique within the file. `locked: true` holds a layer in place in the editor. It
is written only while a layer is locked, and isn't in `layers-schema.json`, which lists what is
drawn: the core resolves layers without it, so locking one leaves its render current.

**The media entry** gains `layers` (`core/config/media.py`):

```yaml
media:
- id: cc1717-hanging-on-fence-mustard
  template: cc1717-hanging-on-fence
  colour: mustard
  sample: {id: s2, proof: v2}
  layers: ./layers/cc1717-hanging-on-fence-mustard.yaml
```

**Listing fields**, in `listing.yaml` (`core/config/listing.py`, the `Listing` model):

```yaml
fields:               # ordered
  tagline: {label: Tagline, kind: text, value: "Long live {listing.sample.answer.name}"}
  accent:  {label: Accent,  kind: colour, value: "#7a4fd6"}
```

**Picture values:** a workspace ref (`common-media/x.png`; uploads always go there),
`sticker:fluent/<name>`, or a reference such as
`{listing.sample.answer.subject}`. `core/layers/pictures.py`'s `picture_file` finds the file a value
names (*Layer context*); file refs go through `Workspace.resolve_ref` (ADR-0046).

**Python models** (`core/config/layers.py`): `GraphicComponent`, `LayerFile`, `Layer`
(discriminated on `type`: `text | image | art | shape | component`), `ListingField`. Element attribute
keys and kinds come from `layers-schema.json` (shipped as package data, regenerated by `npm run build`
and checked by a test that fails when it's stale). Values are a literal of the attribute's kind or a
string containing a reference; Python checks shape, kind and that references parse, and leaves
evaluation to the core.

## Layer files

`core/layers/files.py`'s `LayerFiles(workspace)` is the only reader and writer of
`listings/<name>/layers/*.yaml`. `read(image)` answers an image's layers with their version.
`save([...])` writes one file or several: it checks every entry and version under the listings' locks
before it writes anything, so a refusal leaves every file as it was. It also sets or clears the entry's
`layers:`, so the file and the key change together. If the disk fails part way, each image has its old
layers or its new ones, whole. Deleting a component saves the files first and the component goes last,
so the copies that are left still have it.

Which files count when the question spans listings:

| Question | Files that count | One that can't be read |
|---|---|---|
| Which images use a component: the library's counts, its usages, deleting it | those a gallery entry names | is in no count or list, but refuses the delete (422) when its text names the component |
| Who uses a picture, when an upload's name is taken | those a gallery entry names | uses the picture when its text names it, as do a damaged `listing.yaml` and component |
| Has a listing changed since its deploy | every file in the folder | uses a component when its text names it |

A file no entry names is an orphan: nothing draws it, so it never blocks the seller. While
`listing.yaml` itself can't be read, no file can be told from an orphan, so all of its files may be
named. A file named by the wrong entry is treated as unreadable, unless its own entry names it too. The
deploy question includes orphans because leaving them out means parsing `listing.yaml`, which is too
slow for a check run on every listing at once. At worst an orphan shows a change that isn't there.

## Entry ids and per-entry scenes

Carried over from the closed gallery-overlays design (branch `feat/gallery-overlays-0-docs`,
`docs/features/gallery-overlays-20261211/technical-design.md`, *Media entries* and *Render* →
*Scene identity includes the sample*). In short:

- `TemplateMediaEntry.id: str`, slug pattern `^[a-z0-9][a-z0-9-]*$`, required once migrated.
  `new_entry_id(media, template, colour)` makes ids; `ListingDocuments` assigns missing ids on every
  write (`with_entry_ids`), so every writer gets them. Listing templates may omit them.
- `chosen_sample` is deleted; every caller has the entry. A custom listing's scene is
  `(template, colour, sample)`; its key becomes `template/colour/<sample id>-<proof>`. Stock scene keys
  don't change, so stock listings don't re-render.
- `manifest_ref(entry)` returns `entry.id` for mockup entries, the path for a bare string. Changing an
  entry's sample or layers changes its file's hash under the same ref, which replaces the Etsy image
  in place (ADR-0031).
- `swatch_refs` picks, per colour, the first entry on the swatch template **without layers**, falling
  back to the first.
- Template rename: refs no longer hold template names, so the image-ref half of
  `renamed_media_refs` / `follow_template_rename_locked` becomes dead and is deleted (check video refs
  first).

## Layer context

`core/layers/context.py` → `layer_context(workspace, listing, entry)`, the one builder
of the data references read. It holds: the listing's name, title, lead, section and raw document; the
designs (default, on-light, on-dark, by colour) for the entry's colour; the image's colour name and
hex; the entry's sample (label, proof, answers with photo answers as files, first photo) and every
sample by id, with the proof the listing uses for it (spec, *References*), which only this builder
chooses; the listing fields. Its pictures are picture values: workspace-relative paths, as a
layer stores them.

**From a value to its file.** `core/layers/pictures.py`'s `picture_file(workspace, src, listing)` is
the only lookup: a bundled sticker, else a picture file inside the workspace. `LayeredImages` gives
Node its path, and `GET /api/layer-picture?src=&listing=` serves the same file to the editor, which
makes the address from the value and the listing's name alone (`layerPictureUrl`). So a layer may keep
a picture the context doesn't name, such as a design the listing has stopped printing, or one picked
after the context was read. Which image of the listing it is on makes no difference to the file. A
component shown without a listing leaves `listing` out: `./` files and proofs need one.

`picture_file` refuses a value that leaves the workspace (an absolute path, a drive, `..`, a link
leading out), one in a hidden file or folder (`.env`, `.state/`) and a file that isn't a picture. The
route answers those 404 and a deploy blocks on them, with one message. The route's answers are revalidated by
ETag, and the editor adds the browser's asset version to each address, so a replaced file shows its
new picture and an unchanged one isn't sent again. The editor sizes an SVG by the answer's content
type.

The panel's pickers and previews ask for `&thumbnail=true`: a PNG at most 160 px long that keeps its
transparency, made per request like the app's other thumbnails, with an ETag of its own that follows
the file. A sticker is sent whole. The canvas and the renderer always use the full file.

A sample's proof is saved upscaled and cut out to the garment's print area (ADR-0068), so a layer
draws the same file the mockups and the print use.

- `GET /api/listings/{name}/layers/{entry}/context` returns the context; the editor feeds it to the
  core exactly where the prototype's `ctxFor` was.
- The render stage passes the same context to the Node renderer, with each picture's path in `assets`.

## The Node renderer

**Runtime.** `core/layers/runtime.py` follows the restic / realesrgan pattern (`core/pinned_release.py`):

- `NODE_VERSION` pinned with per-OS sha256; installed to `~/.etsy-listings/node/<version>/`
  (`core/user_directory.py`).
- The renderer package: `src/ui/renderer/package.json` + lockfile pinning `konva` and
  `@napi-rs/canvas`, installed with that Node's `npm ci --omit=dev` into
  `~/.etsy-listings/layer-renderer/<lockfile hash>/`, plus the built bundle.
- `etsy-listings setup` installs both; `ensure()` installs lazily if missing; a failed install is a
  clear error naming `etsy-listings setup`.

**Bundle.** `src/ui/renderer/main.ts` imports the shared core and `konva/napi-backend`. Vite builds it
(library mode, Node target) to `src/ui/dist-renderer/render.mjs` during `npm run build`; the build
hook copies it into the package beside the UI's `dist/` (see `pyproject.toml`'s hook and
`server/api/app.py`'s packaged-or-checkout lookup).

**Protocol.** A warm worker like Marigold's (`core/preparation/worker_client.py`): one long-lived
`node render.mjs` per render run, JSON lines on stdin/stdout.

| Request | Answer |
|---|---|
| `{op: "render", size, base, layers, components, context, assets, fonts, out}` | `{ok, out}`; writes raw RGBA (`size.w × size.h × 4`) to `out` |
| `{op: "issues", layers, components, context}` | `{ok, issues, names, needs, resolved}` (no drawing): each layer's issues, the layers' names, the pictures and fonts needed, and the resolved nodes |

`base` is the rendered mockup path, drawn as the bottom layer. Python encodes the PNG with Pillow
(PNG encoding in napi-rs costs ~870 ms of a ~900 ms render; raw pixels cost 11 ms). Fonts are
registered from the given files by family name before drawing; pictures load from `assets`.

## Fonts

- `GET /api/fonts/catalogue` → the Google Fonts catalogue trimmed to `[{f, c, p, w}]`
  (family, category, popularity, weights), fetched from `https://fonts.google.com/metadata/fonts` and
  cached in `.cache/fonts/catalogue.json` (refresh after a week). Families without a regular 400
  weight are left out, since layers draw only 400 and 700.
- `GET /api/fonts/file?family&weight` → the TTF, fetched once from the Google Fonts CSS API with an
  old User-Agent (which yields TTF URLs) into `.cache/fonts/<Family-Name>-<weight>.ttf`. Weights are
  400 and 700 (the core's `fontWeightOf`).
- `core/layers/fonts.py` `font_file(workspace, family, weight) -> Path` is the only resolver; the
  render stage calls it and hashes the bytes into the recipe, so a re-downloaded file that differs
  re-renders. No network in tests: tests use a font fixture.
- The prototype's `server/fonts-cache.mjs` shows both requests.

## Stickers

`core/layers/stickers/fluent/*.svg` + `LICENSE.txt` (Fluent Emoji, MIT, the prototype's
`public/stickers/fluent/` set), package data. `sticker:fluent/<name>` resolves there, through
`picture_file` like any picture value; the README's third-party section credits them.

The seller's own are PNG files in the workspace's `stickers/`, and their values are ordinary workspace
paths (`stickers/arrow.png`). They stay out of `common-media/`, whose files every gallery offers to send
to Etsy. `GET /api/stickers` lists both kinds, the seller's own first and marked `uploaded`.

**An uploaded SVG is saved as a PNG.** The browser draws it, 2048 px on its longest side, before
sending it (`layers/editor/svgPng.ts`). The Node renderer can't be trusted with SVGs the app didn't
choose: it ignores a `stroke-width` set in a stylesheet, as Illustrator exports one, and blend modes, so
an arrow drawn well in the editor would reach Etsy as a hairline. A PNG is the same pixels in both. The
cost is that the SVG itself isn't kept.

## Render stage

`core/engine/stages/render.py` runs one set of loops over `ImageWork`, which is `SceneWork` or
`LayerWork`. Both answer the same questions (their hash, preview path, output, the scene they wait
for and how to draw themselves), so state, rewrites, promotion, previews and pruning are each written
once:

- `LayerWork{key, entry_id, scene, layers, drawn, output}` for each mockup entry with layers, where
  `layers` is the entry's `DrawableLayers` (`core/layers/images.py`) and `drawn` what it draws. Key `layers/<entry id>`; output
  `Workspace.layer_render_file(listing, entry_id)` → `.cache/layer-renders/<listing>/<entry id>.png`
  (outside `renders/<listing>/`, whose folders are template names), previews in
  `.cache/layer-previews/<listing>/<entry id>-<hash>.png`; both move and go with the listing.
- Its hash is `canonical_hash({scene_hash, the core's resolved nodes, asset file hashes, font file
  hashes, renderer version, LAYERS_REVISION})`. The resolved nodes are all that is drawn: components
  and references filled in, hidden layers left out. Anything shown changes → stale; nothing else.
- Preview draws the layers over the scene's preview, or its render when that is current; apply promotes
  the preview or draws over the written render (ADR-0040). `RenderDesired.works` keeps scenes and
  `layers` holds these, because the lockfile, the hash payload and the snapshot list them apart.
  Layers are not a kind of scene: gallery images share a scene, and layers belong to one image.
- `preview` draws a layered image as soon as its own scene's picture is ready. Scenes render
  `PREVIEW_WORKERS` at a time and layers one at a time beside them, as the Node renderer does, so a slow
  drawing holds back no scene. Layers that fail to draw still let every scene's preview finish before
  the stage blocks.
- `entry_image(desired, entry) -> Path`: the layer output when the entry has layers, else the scene
  render. `etsy_media._manifest_entry` uploads `entry_image(...)`.
- A listing whose layers have a problem, a worker failure included, never reaches the stage
  (*Validation*). One that appears between that check and the stage blocks with "its layers just
  changed. Plan again."

- **Status:** a deployed listing counts as changed when `listing.yaml`, one of its layer files or a
  component one of them uses was written after its lockfile (`engine/status.py`). It compares file
  times, and reads layer files only while some component is newer (*Layer files*).

## Validation

`LayeredImages(workspace, listing, config).problems()` lists a listing's layer problems, image by
image in gallery order, then the fields'. `core/config/listing_validation.py` makes each a block
issue. An image's structural problems are reported before its references are looked at:

- Structural (Python): layer file exists and parses; components exist; `layers:` path is
  `./layers/<entry id>.yaml`; no two entries share a file; field names unique.
- Reference issues (core): `core/layers/images.py`'s `LayeredImages` asks the worker
  (`op: issues`) per entry with layers and caches the answer in `.cache/layers/issues/<hash>.json`,
  keyed by the same inputs as the render hash minus pixels. Each becomes a **block** issue on the
  `images` tab naming the gallery position and the layer as the layers list names it, e.g. "Image 5:
  Pet name has no value on this listing (layer “Hi Pet name”)." A problem several layers share is one
  issue naming them all. A reference used where it can't be, such as `{var.*}` outside a component, is
  the core's to find. Hidden layers aren't drawn, so they raise nothing.
  Listings with no layers never start Node.
- **Deploy:** `engine/lifecycle.py` asks the same question before any stage runs, and any problem
  blocks every stage of that listing with the messages above, in the app and the CLI. Other listings
  in the batch still deploy. Deleting a listing doesn't look at its layers. Retiring one with a broken
  image leaves out the render and media stages, so it leaves sale with the gallery Etsy already has.

## API

| Route | Does |
|---|---|
| `GET /api/listings/{name}/layers/{entry}` | the layer file (empty list if none), with a version |
| `PUT /api/listings/{name}/layers/{entry}` | writes it; creates the file and sets the entry's `layers:` on first write; an empty list deletes the file and the key; stale version → 412, the app's `stale` refusal (the editor shows SaveState `conflict`) |
| `GET /api/listings/{name}/layers/{entry}/context` | the layer context |
| `GET /api/layer-picture?src=&listing=` | the picture file a value names, as the renderer draws it; `thumbnail=true` answers a small copy |
| `GET/POST /api/graphic-components`, `GET/PUT /api/graphic-components/{id}` | list (with variable count and usage count), create (`New component N`, 800 × 600), read, write (stale version → 412) |
| `POST /api/graphic-components/{id}/delete` | body: the rewritten layer files the client computed with `ops.deleteComponent`; the server checks each matches what's on disk by version (stale → 412; an image using it left out → 409; a file still using it, or an unreadable one that may → 422), writes them all under the listings' locks, then deletes the component |
| `GET /api/graphic-components/{id}/usages` | `[{listing, entry}]` |
| `POST /api/common-media` | upload; `overwrite` flag; a taken name → 409 `{name, suggestion, used_by}` (gallery-overlays design, *Uploads to common-media*) |
| `GET /api/fonts/catalogue`, `GET /api/fonts/file`, `GET /api/stickers` | above |
| `POST /api/stickers` | upload a PNG to the seller's own stickers; a taken name as for `common-media` |
| `GET /api/listings/{name}/scene-preview` | gains optional `entry` (the entry id): previews that entry's scene with its sample, and with layers composited when `layers=1`; layers that can't be drawn (any problem of that image's under *Validation*, or a renderer failure) → 422 with no ETag, never the bare scene. Either size of a layered picture has an ETag, known without drawing it, and the drawn picture is kept in the scene cache |
| `GET /api/listings/{name}` | answers `picture_versions`: per gallery mockup, a token for its bare scene and one for its layered picture, for the picture's address |
| `PATCH /api/listings/{name}?media_version=` | a `media` change made against an older gallery → 412, nothing written; `GET` answers the gallery's `media_version` |
| `GET /api/listing-templates/draft` | counts, for a template made from a listing, the listing's `layered_images`, which it leaves out |

Listing fields travel in the existing `PATCH /api/listings/{name}` (`fields:`), through
`ListingDocuments`. Renaming a field rewrites references in the listing's layer files: the client
computes the new files with `ops` and saves them, then the fields patch.

**Lifecycle in `ListingDocuments.write`:** when a mockup entry with `layers:` disappears from `media`,
its layer file is deleted in the same write. Only the layer-file routes set or clear `layers:`: a
write whose entry omits the key keeps the stored value, matched by entry id. After every HTTP change, export OpenAPI and regenerate
`src/ui/src/api/schema.ts`.

## Editor UI

`src/ui/src/layers/editor/`: the prototype's `src/app/` ported to TypeScript and the app's primitives
(interactions.md, *What to copy*): `Canvas` (react-konva), `Panel` and its parts, `RefInput`,
`FontPicker`, `ImageSelect`, `LayersSection`, the dock. State is a small store per open editor
(`LayerEditor`: undo/redo, selection, when to save), autosaved through `WriteLoop`.

What it edits sits behind one seam, `SavedDocument`, with an adapter each for an image and a graphic
component. The editor asks for four things: save this document, accept what changed on disk
(`rebase`, for Keep mine), answer what is on disk (`reload`, for Use theirs), and read the listing
for a field rename. Versions, write order and finishing a half-done save stay in the adapter, because
they differ between the two and a step missed by the editor would lose edits silently. An adapter only
replaces what it has read: saving again without `rebase` is refused again.

Keep mine on a component another window renamed a variable of carries the images' values back to the
seller's name, but only when exactly one variable is gone, exactly one is new and both have the same
type. Otherwise the images' values stay exactly as they are, because moving or dropping one would be a
guess.

- **Gestures:** `gestures.ts` holds the canvas's rules as plain values in, plain values out, without
  Konva or React: the handles a selection gets, what a finished move, resize, turn or alignment
  changes, that none of them overwrites a reference, and where and how big a new layer lands.
  `Canvas`, `Arrange` and `Library` ask it; `Canvas` itself keeps only the Konva wiring.
- **Image editor:** `pages/editor/ImageEditorDialog.tsx` on `WideDialog`, routed as
  `listings/:name/images/:entryId` under the listing page (`routes.tsx`). The tile's **Edit**
  (`MediaReel.tsx`) and the preview pane's **Edit image** open it. The base picture is
  `scene-preview?entry=…` (no layers); layers draw on top client-side.
- **Picture addresses:** `galleryPicture` (`media.ts`) makes every gallery picture's address from the
  saved listing and the entry. Listing cards' slideshows and batch covers show layers too
  (`components/LayeredImage.tsx`), and the plain mockup when they can't be drawn.
- **Delete from the Images tab:** `SamplePicker.tsx`, `chooseSample`, `sampleSignatures`, `sceneKey`
  sample bookkeeping (`gallerySamples.ts`, `media.ts`) are replaced by the editor's top-bar Sample
  select writing the entry's `sample`. Tiles use `scene-preview?entry=…&layers=1`, and
  `hooks/useLayersShown.ts` falls back to the same address without `layers=1` when that is refused.
- **Graphic components:** `pages/GraphicComponentsPage.tsx` (pattern: `ListingTemplatesPage.tsx`),
  a sidebar `NavLink` in `shell/AppShell.tsx` after Mockup Templates, routes `graphic-components` and
  `graphic-components/:id` (the component editor dialog, `?from=<listing>/<entry>`).
- **Issues:** the new issues arrive through the existing issues list; `IssuesBanner` needs no change.
- **Phone:** `ImagesTab`'s phone branch gets a **Values** `PhoneSheet` per image (interactions.md,
  *Phone*) built from the same value controls; no canvas.

## Migration script

`scripts/migrate_layer_editor.py <workspace> [--dry-run]`, idempotent, deleted after use (ADR-0073):

1. Entry ids and lockfile refs, exactly as the gallery-overlays design's `migrate_media_ids.py`
   (for each listing `ListingDocuments.edit` assigns ids; rename `template:colour` refs in
   `AppliedEtsyMedia.manifest`, `variation_images` and the lock's image-id map to the first matching
   entry's id).
2. Seed `graphic-components/` with the seed components that aren't there.
3. `custom-metal-guitar-pet` only: replace each hand-made entry with a mockup entry and a layer file
   holding one Polaroid copy, placed to match the hand-made image (card bottom-right or top-right, about
   70 px from the edges at 2048 px, turned as in the table, caption "your photo"). Degrees are Konva's, so positive is clockwise:

   | Replaces | Template | Colour | Sample | Corner | Tilt |
   |---|---|---|---|---|---|
   | `./gallery/tank-mustard-with-photo.png` | `cc1717-woman-with-oversize-fit` | mustard | s2, v2 | bottom-right | +6° |
   | `./gallery/taco-ivory-with-photo.png` | `cc1717-man-with-tattoos-standing` | ivory | s5, v2 | top-right | −5° |
   | `./gallery/salem-butter-with-photo.png` | `cc1717-hanging-on-fence` | butter | s4, v2 | bottom-right | +5° |

   Confirmed on 2026-12-15 by migrating a copy of the real listing, rendering each new entry and
   comparing it with the hand-made file: the templates, colours, corners, sizes, margins and photos
   match. The artwork differs, because the samples' v2 proofs were made again after the hand-made
   pictures; the new images show the current proofs. The script's `REPLACEMENTS` table holds these values and each
   card's margins, tilt and scale. The new entries keep the old ones' gallery positions; the old files
   stay in `./gallery/`, unreferenced. Their Etsy images are replaced on the next deploy.

Tested against a fixture workspace (stock listing, custom listing, two entries on one template and
colour, a swatch template, a listing shaped like `custom-metal-guitar-pet`).

## Tests

- **Core (vitest):** references (parse, labels, scopes, fits, evaluate, cycles), resolve (variables,
  defaults, copies, hidden layers), ops (detach, delete component, resize, rename/remove variable and
  field, group), describe (trees for each element type).
- **Parity (pytest, browser marker):** the prototype's `parity.py` rule — the Konva trees from the
  browser build and the Node renderer are identical, and pixels differ only on edges (tolerance 3, no
  solid 5×5 blocks) — on a synthetic scene set covering every element type, a component, curved text
  and a sticker.
- **Renderer (pytest):** protocol round trip; goldens for a few synthetic layer renders through
  `assert_matches_golden` (tolerance 3 per channel) on Windows and ubuntu.
- **Render stage:** an entry with layers plans and applies an extra output; editing the layer file,
  a component it uses, a font file or a referenced answer marks only it stale; an untouched stock
  listing keeps its `input_hash` and scene keys (no re-render, no re-upload).
- **Files and API:** parse/serialise round trips (defaults omitted); layer file lifecycle (create on
  first PUT, delete with the entry, empty list deletes); component create/delete with usages; upload
  clash; version conflicts.
- **Validation:** each structural issue; reference issues map to block issues with the gallery
  position; listings without layers never start the worker.
- **UI (vitest + browser):** the flows in interactions.md: open from a tile, add a component, bind a
  reference, hide and delete a layer, edit a component and see the image follow, delete a component in
  use, phone values sheet.
- **Migration:** the fixture cases above, idempotence, `--dry-run`.
