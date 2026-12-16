# Layer editor implementation plan

Written 2026-12-13 from the [specification](spec.md), the [interactions document](interactions.md) and
the [technical design](technical-design.md). Status: PRs 0–9 are built as a stack
and not merged. The migration of the live workspace (P8) and deleting the script follow the merge.
This plan owns the delivery order.
The spec owns what the feature does, the interactions document owns the UI, and the technical design
owns where the code goes. Cite their sections rather than restating them.

**The mockup is a working prototype**, not a marver board: branch `spike/overlay-editor`, folder
`spikes/overlay-editor/` (run instructions in interactions.md, *The prototype*). Screenshots for
comparison are in [`screens/`](screens/). The prototype never merges into `main`.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at medium effort, whatever the PR's difficulty. Fall back down the skill's table only when Claude has no headroom. At most about 6 local delegates at once. |
| P1 | Split: entry ids and per-entry scenes first (the risky change to render identity, needed by everything); then the shared core and the Node renderer (the other unknown); then storage, render and Etsy; then the UI in four slices; then phone; then the migration's last steps. Back end before UI, so every UI PR runs against a real API. |
| P2 | Never touch the live workspace (`C:\Users\Admin\naturally-inked-studio-workspace`) or the sim workspaces. Tests use `tests/fixtures/workspace/` copied to `tmp_path`. Per-user installs (Node, the renderer packages) take a `home` parameter so no test writes to the real `~/.etsy-listings`. Run Python with `env -u ETSY_LISTINGS_ROOT`. |
| P3 | Stock listings must not re-render or re-upload. Every PR that touches the render stage or Etsy media keeps a regression test proving an untouched stock listing's `input_hash`, scene keys and manifest refs are unchanged after migration. |
| P4 | The closed gallery-overlays stack has reusable work: `feat/gallery-overlays-1-entry-ids` (entry ids, the migration script for ids and lockfile refs) and `feat/gallery-overlays-2-entry-images` (per-entry scenes, sample in the scene key). PR 1 may cherry-pick from them, but the result must match this plan and the technical design; their polaroid and strip work is not reused. Their design doc is on `feat/gallery-overlays-0-docs`, `docs/features/gallery-overlays-20261211/technical-design.md`. |
| P5 | Code ported from the prototype becomes TypeScript under the app's lint, types, accessibility and behavioral primitives (interactions.md, *What to copy*). User amendment 2026-12-14: preserve the prototype editor chrome's palette, Inter typography, spacing and corner treatment. Keep the Organic shell and title/Sample bar; never port prototype shell code or persistence. This supersedes the earlier permission to restyle editor chrome to the app. |
| P6 | Tests that need Node and the renderer are marked `layers_node`. CI installs the pinned Node and the renderer packages once per run (cache them). Locally they run when installed and skip otherwise. Everything else uses a fake worker that replays recorded answers. |
| P7 | Missing values (warnings) and errors from references both block deploy (spec, *References*). |
| P8 | The seller runs the migration script on the live workspace after the stack merges, then installs the layer renderer (spec, *Guide for the seller*). No agent runs it on the live workspace. A follow-up PR deletes the script (ADR-0073). |
| P9 | The stack base is a branch from `main` holding only this feature's docs (`feat/layer-editor-0-docs`). |

## Delivery sequence

Commit the spec, interactions, technical design, screens, this plan, the `docs/README.md` row and the
two research notes (`docs/research/image-layer-libraries-20261212.md`,
`docs/research/listing-image-layer-templates-20261212.md`) as PR 0. That commit is the stack base.
Each PR is based on the preceding tip.

| PR | Title | Difficulty | Branch |
|---|---|---|---|
| 0 | Stack base: docs and screens | — | `feat/layer-editor-0-docs` |
| 1 | Entry ids and one scene per entry | hard | `feat/layer-editor-1-entry-ids` |
| 2a | Shared layer core and layers schema | hard | `feat/layer-editor-2a-core` |
| 2b | Node renderer and runtime | hard | `feat/layer-editor-2b-renderer` |
| 3 | Layer files, components, render and Etsy media | hard | `feat/layer-editor-3-storage` |
| 4 | Fonts, stickers and uploads | standard | `feat/layer-editor-4-assets` |
| 5 | The image editor | hard | `feat/layer-editor-5-image-editor` |
| 6 | References and listing fields in the editor | standard | `feat/layer-editor-6-references` |
| 7 | Graphic components page and component editor | standard | `feat/layer-editor-7-components` |
| 8 | Phone value edits | standard | `feat/layer-editor-8-phone` |
| 9 | Migration: seed components and replace hand-made images | standard | `feat/layer-editor-9-migration` |
| 10 | Less code in the layer editor's frontend | standard | `feat/layer-editor-10-less-ui-code` |
| 11 | Review: Python fixes and reductions | hard | `feat/layer-editor-11-backend-review` |
| 12 | Review: editor behaviour fixes | standard | `feat/layer-editor-12-editor-fixes` |
| 13 | Approved looks and wording | standard | `feat/layer-editor-13-editor-looks` |
| 14–20 | Architecture review: one module per rule | hard | `feat/layer-editor-14-…` to `-20-…`, listed below |

Size: aim for under about 1,500 changed lines per PR, not counting generated OpenAPI and client files,
`layers-schema.json`, lockfiles, the sticker SVGs and golden PNGs. A PR that cannot fit splits at a
seam the orchestrator agrees (PR 5 is the likeliest: canvas and tools, then panels and layers).

### PR 1 — Entry ids and one scene per entry

Spec: *Each gallery entry is its own image*, *Migration and rollout* step 1. Technical design: *Entry
ids and per-entry scenes*, *Migration script* step 1. Decisions P3, P4.

Scope:

- `TemplateMediaEntry.id`, `new_entry_id`, `with_entry_ids` in `ListingDocuments`; listing templates
  may omit ids.
- Delete `chosen_sample`; a custom listing's scene key includes the sample; stock keys unchanged.
- `manifest_ref` returns the entry id; lockfile refs follow. Delete the dead image-ref half of the
  template-rename code.
- `scene-preview` takes `entry`; the Images tab's tiles and preview pane pass it (no editor yet; the
  sample picker keeps working, writing the entry's own `sample`).
- `scripts/migrate_layer_editor.py` with step 1 only, `--dry-run`, idempotent.

Exit when:

- two entries on the same template and colour with different samples render, preview and upload as
  two images;
- changing an entry's sample replaces its Etsy image in place (same ref, new hash);
- the P3 regression test passes: an untouched stock listing's `input_hash`, scene keys and refs are
  unchanged after migration;
- the migration script is tested on a fixture workspace (stock, custom, duplicate template/colour,
  swatch template) and is idempotent;
- shared gates pass, including the e2e workflow (this PR touches deploy).

Delivery amendment, 2026-12-13: the seller runs one e2e workflow on the top of
the completed stack (PR 9), working down the stack only if it fails. PR 1 does
not dispatch e2e; its local gates and CI remain required.

Gallery review: [before](https://github.com/eli-jordan/etsy-listing-automation/blob/pr-screenshots/layer-editor-1-entry-ids/pr1-gallery-before.png?raw=true) and
[after](https://github.com/eli-jordan/etsy-listing-automation/blob/pr-screenshots/layer-editor-1-entry-ids/pr1-gallery-after.png?raw=true), using the same synthetic fixture workspace
at a 1440 × 900 CSS viewport. Before uses the UI bundle from `94018e62`; after
uses the PR 1 bundle. Only the gallery tiles gain the rendered artwork.

### PR 2 — Shared layer core and the Node renderer

Spec: *Rendering*. Technical design: *The shared core*, *The Node renderer*, *Fonts* (font loading in
the renderer only). Decision P6.

Delivery is split at the shared-core boundary. PR 2a ports the core, operations and six seed
components, generates and packages the schema, and tests its freshness. PR 2b adds the Node bundle,
runtime, worker, setup and CI installation, parity and goldens. Strict TypeScript types, the attribute
metadata and the port's tests put PR 2a above the original line budget; keeping one complete shared
core avoids dividing its public interfaces between reviews.

PR 2a uses the file-format names (`component`, `size`, `listing.name`) rather than the prototype's
`instance`, `width`/`height` and `shortTitle`. Photo answers are keyed by question id, so distinct photo
questions remain distinct. A context without an entry sample has no sample reference value; it does
not silently select the listing's first sample. Removing a variable substitutes its literal default
in inline text as well as bound attributes, matching the prototype README's stated behaviour.
Paste preserves reference-bound coordinates and offsets numeric coordinates. Contexts can supply
`listing.design` already selected by the Python artwork resolver; it takes priority over the
prototype's design-map fallback.

Scope:

- `src/ui/src/layers/core/` ported to TypeScript (refs, model, resolve, describe, build, ops, seeds,
  schema) with vitest; `layers-schema.json` generated by `npm run build`, shipped as package data, a
  test that fails when it's stale.
- `src/ui/renderer/` (package.json + lockfile, `main.ts`), built to `dist-renderer/render.mjs` and
  packaged by the build hook.
- `core/layers/runtime.py`: pinned Node download (`core/pinned_release.py`), `npm ci` of the renderer
  packages, `ensure()`; `etsy-listings setup` installs both.
- `core/layers/renderer.py`: the warm worker and protocol (`render`, `issues`, `version`); PNG encoded
  by Pillow from raw RGBA.
- CI installs Node and the renderer packages (cached) on ubuntu and Windows.

Exit when:

- vitest covers every pure flow listed in technical design, *Tests* → *Core*;
- a parity test proves the browser build and the Node renderer produce identical Konva trees, and
  pixels that differ only on edges, for a synthetic scene set covering every element type, a
  component, curved text and a sticker;
- goldens for those scenes pass through `assert_matches_golden` on ubuntu and Windows CI;
- `etsy-listings setup` installs Node and the renderer into a temp home in a test (download faked
  with a local file and a matching digest), and a corrupt download is refused;
- a worker that crashes or times out gives a clear error, and the worker restarts for the next job;
- shared gates pass.

PR 2b deviations, 2026-12-13 (the technical design still describes the intent):

- The protocol's `size` is `{width, height}`, like the core's scene size. Every answer carries
  `ok`; a refused request answers `{ok: false, error}` and the worker stays up. `render` takes an
  optional `tree: true` and then also answers the drawn Konva tree, which the parity test reads.
- The bundle is copied beside the installed packages as
  `layer-renderer/<lockfile hash>/render-<bundle hash>.mjs`. Node resolves bare imports from the
  file's folder, so this needs no `NODE_PATH`, and a rebuilt bundle needs no `npm ci`.
- The parity test's browser side is `src/ui/renderer/parity.ts` (built to
  `dist-renderer/parity.js`, never packaged): the same protocol and the core's imperative
  `buildStage` on Konva's browser build. The react-konva editor arrives in PR 5; if it draws through
  another path, PR 5 extends the parity test to it.
- `etsy-listings setup` reports a failed renderer install as a warning and finishes the rest of the
  workspace; a render then refuses with the same message.
- The PR 2a core is used unchanged.

### PR 3 — Layer files, components, render and Etsy media

Spec: *Graphic components* (storage and deletion), *Storage*, *Lifecycle*, *References* (problems block
deploy), *Rendering*. Technical design: *File formats*, *Layer context*, *Render stage*, *Validation*,
*API* (all but uploads, fonts, stickers). Decisions P3, P7.

Scope:

- `core/config/layers.py` models; `entry.layers`; `Listing.fields`.
- `core/layers/context.py` and its route.
- Layer file and component routes with versions and conflicts; component delete with the client's
  rewritten files; lifecycle in `ListingDocuments.write` (removing an entry deletes its file).
- `LayerWork` in the render stage; `entry_image`; Etsy media uploads the layer output;
  `swatch_refs` skips entries with layers.
- Validation: structural issues and cached reference issues as block issues naming the gallery
  position.
- OpenAPI and the typed client regenerated.

Exit when:

- an entry with a layer file plans, previews and applies an extra output, and uploads it to Etsy in
  place of the scene;
- editing the layer file, a component it uses, a font file, an asset or a referenced sample answer
  marks only that entry stale; the P3 regression test still passes;
- a listing with no layers never starts the Node worker (validation and render);
- removing an entry deletes its layer file in the same write; a PUT of an empty list deletes the file
  and the key;
- deleting a component in use rewrites every listing's files (detached copies) and only then deletes
  the component; a stale version refuses the whole delete;
- each validation case blocks deploy with the message in spec, *References*;
- shared gates pass, including the e2e workflow (this PR touches deploy).

PR 3 delivery split, 2026-12-13: **3a** "Layer files, components and context" (models, context and
its route, layer file and component routes, lifecycle, structural validation, client functions) and
**3b** (`LayerWork`, `entry_image`, Etsy media, `swatch_refs`, reference issues from the worker and
their cache, listings without layers never start Node).

PR 3a deviations and details, 2026-12-13 (the technical design still describes the intent):

- **Versions** are the file's sha256 (`core/workspace/revisions.py`'s `content_revision`), or
  `absent` while it has none. A stale save (layer file PUT, component PUT, a stale file in a
  component delete) is a `412`, the app's "changed since you read it" (`api/refusal.ts` maps it to
  `stale`, as message files, SEO and the calibrator do), not the `409` the technical design first
  said; the editor's conflict state reuses it. `409` stays for a component delete that leaves out
  an image using it, `422` for a rewritten file that still uses it.
- **Wire shapes** follow the core's types: a component's `variables` is a list of
  `{name, label, kind, default}` over the API and the ordered mapping in the file; a copy and an
  element leave out attributes equal to their defaults both on disk and on the wire, so the client
  types layer bodies as the core's `Layer` rather than the generated schema's open `Element`.
- **Component delete** (`POST /api/graphic-components/{id}/delete`, body `{files: [{listing, entry,
  layers, version}]}`) also refuses (`409`) when an image using the component is missing from
  `files` (a copy added since the client read the usages), and (`422`) when a rewritten file still
  uses the component. The checks all run under the listings' locks before anything is written.
  The set of listings to lock is read just before locking, so a copy added in another listing in
  that instant could slip past; accepted for a local, single-seller app.
- **Layer context** answers `{context, assets}`: `context` is the core's `Context` with each picture
  an asset id (its workspace-relative path); `assets` maps ids to `/api/files` URLs (the core's
  `LayerContext.assets` maps them to paths for the renderer). `listing.design` is the Python
  resolver's pick, and on a custom listing the entry's sample's proof. `image.colourHex` is the
  template's sampled swatch when it has one.
- **Structural checks** run in `check_listing` and as a render-stage gate. Two the technical design
  doesn't list: `{var.*}` in a listing field's value, and a field name `listing.yaml` writes twice
  (YAML would keep only the last). Field and variable names are `[A-Za-z0-9_-]+` (no dots).
- Only the layer-file routes set or clear an entry's `layers:` key. A listing PATCH or media write
  whose entry omits the key keeps the stored value, matched by entry id, so a gallery the page read
  before the first layer save can't delete the file. Removing the entry deletes its file in the
  same write; an empty layer save goes through `ListingDocuments.clear_layers`, which drops the key
  and the file. Only `./layers/<id>.yaml` paths are ever deleted.

PR 3b deviations and details, 2026-12-13 (the technical design still describes the intent):

- **The worker's `issues` answer also names what the scene needs and resolves to:**
  `{ok, issues, needs: {srcs, fonts}, resolved}` (`protocol.ts`'s `inspect`). Python supplies those
  picture and font files and never evaluates a reference (technical design, *Principle*).
- **The layer hash covers the resolved nodes, not the whole context.** `LayerWork.recipe()` is
  `{layers, components, resolved, assets, fonts, renderer, revision}`, plus the scene hash. The
  context carries `listing.raw` and every sample, so hashing it would re-render on any
  `listing.yaml` edit; the resolved nodes hold only the values references read, so editing an
  answer or field the image doesn't show changes nothing (proved with the real renderer in
  `test_layer_render_node.py`).
- **The renderer version is `LayerRuntime.identity()`**, the lockfile and bundle digests read from
  the sources, so an unchanged layered listing plans and validates without starting Node. The
  inspection cache (`.cache/layers/issues/<hash>.json`) is keyed by `{layers, components, context,
  renderer identity, LAYERS_REVISION}`.
- **One shared renderer per process** (`renderer.shared_renderer()`), used by validation, the render
  stage and `scene-preview`; its worker starts at the first layered scene. Tests swap it with
  `using_renderer`; `tests/conftest.py`'s autouse `fake_layers` makes it the fake worker for every
  test, and `layers_node` tests swap in the real one.
- **Reference issues** come from `layer_issues` in `listing_reads` (validation) and from the render
  stage's own `EntryPreparer` (it blocks with the entry's problems, so plan doesn't inspect twice).
  Missing font or picture files block too, worded "Image N: The font Caveat (weight 400) isn't in
  the font cache." / "Image N: the picture common-media/x.png isn't in the workspace."
- `font_file` looks only in `.cache/fonts/<Family-Name>-<weight>.ttf`; PR 4 adds the download. A text
  without `fontFamily` uses the core's default (Montserrat), which then needs that file too.
- The render snapshot gains `layers: [{entry, scene, state, preview, layers_hash}]`; `needs_preview`
  counts them. Lockfiles gain `layers` and `layer_hashes` only for listings with layers (P3).
- `scene-preview?entry=…&layers=1` draws the layers over the **full-size** scene (layer
  coordinates are in its pixels) and shrinks that for `scale=editor`. An entry whose layers have
  problems shows its bare scene; the issues banner says why.
- `swatch_refs` keeps colours in first-seen order: a colour's first entry, replaced by its first
  entry without layers.
- Layer renders live in `.cache/layer-renders/<listing>/<entry id>.png` and their previews in
  `.cache/layer-previews/<listing>/`, outside `renders/<listing>/` and `previews/<listing>/`, whose
  folders are template names (a template named `layers` would otherwise share them). Both move
  and go with the listing (`listing_artifacts._KEYED_PATHS`).
- **Moved to PR 5:** the deploy review showing a layered image's layer render. The preview
  stream's `on_ready` event names only scenes and the comparison view picks thumbnails from the
  render snapshot's scenes; it needs the entry on the event, entry and layer facts on the media
  snapshot's rows, a layer-preview route and the view reading `RenderSnapshot.layers` (well over
  the 150 lines 3b allowed for it). The same view still parses refs as `template:colour`, which PR 1
  replaced with entry ids, so it shows no mockup thumbnails at all today; PR 5 fixes both.

### PR 4 — Fonts, stickers and uploads

Spec: *What the image editor can do* (fonts, stickers, uploads), *Storage*. Technical design: *Fonts*,
*Stickers*, `POST /api/common-media`.

Scope: font catalogue and file routes cached in `.cache/fonts/`, `font_file()` used by the render
stage; the Fluent sticker set as package data with its licence and route; the common-media upload route
with the clash answer and `overwrite`. No UI beyond the client functions.

Exit when:

- font routes are tested with the network faked (catalogue trimmed, TTF cached, a re-download that
  differs re-renders the entry);
- `sticker:fluent/<name>` resolves in the renderer and the route serves the SVG; the README credits
  Fluent Emoji (MIT);
- an upload with a taken name returns 409 with a suggestion and the listings using it; `overwrite`
  replaces it;
- shared gates pass.

PR 4 details and deviations, 2026-12-13 (the technical design still describes the intent):

- **`font_file` downloads**, so validation and the render stage both fetch a missing font (one
  CSS request with the `Mozilla/4.0` User-Agent, then the TTF); a failed download blocks deploy
  as "Image N: The font X (weight N) isn't in the font cache: <why>." A family without a bold
  caches its regular file under `-700.ttf`, as the prototype falls back. Only 400 and 700 are
  fetched. The catalogue keeps the prototype's filter (Noto Sans and Noto Serif are the only Noto
  families) and is answered stale when Google can't be reached.
- **No network in tests:** `tests/conftest.py`'s autouse `no_font_downloads` refuses every font
  request; `tests/support/google_fonts.py` fakes Google at the HTTP layer
  (`using_font_client`).
- **Routes:** `GET /api/fonts/file` answers 404 when Google lacks the family, 502 when it can't
  be reached, 422 for a weight other than 400/700; the catalogue answers 502 with nothing cached.
  `GET /api/stickers` lists `{src, label, url}` for the editor's Stickers grid (screen 06), and
  `GET /api/stickers/{set}/{name}.svg` serves one. The editor maps a `sticker:` src to its URL
  with `stickerUrl` rather than through the layer context's assets.
- Bundled stickers are not workspace inputs of a layer action (they live outside the
  workspace); their bytes stay in the recipe's file hashes.
- **Upload clash:** `used_by` lists listing names, not the gallery-overlays design's count, so
  the editor can name what a replace changes. A listing uses a file when its `listing.yaml` or
  a `layers/*.yaml` names `common-media/<name>` (read as text). A separate `components` list
  names the graphic components whose files name it (a replace changes them and every image using
  them). The same bytes again is no clash.
  The client reads the clash as `ApiError.nameTaken` (`nameTakenOf`).

### PR 5 — The image editor

Spec: *Where it lives*, *What the image editor can do*. Interactions: *Opening the editors*, *The side
panel*, *Canvas*, *Saving*. Screens 01–06, 10. Decision P5.

Scope:

- `ImageEditorDialog` routed at `listings/:name/images/:entryId`, opened from a tile's **Edit** and the
  preview pane's **Edit image**.
- Canvas (react-konva), dock, keys, undo/redo, selection, groups; side panel per selection; layers
  list with show/hide and the Delete menu; add text, image, shape, art and component copies; the image
  flyout and font picker on the PR 4 routes.
- The top-bar Sample select replaces `SamplePicker`; delete `SamplePicker`, `chooseSample` and the
  sample signatures.
- Autosave through `useAutosave` with SaveState, conflicts included.
- References are typed as text here; the picker and labels come in PR 6.

Exit when:

- browser tests: open from a tile, add a component copy, change a value, move and resize it, hide
  and delete a layer, undo, close, and the tile's picture and the saved layer file both change;
- a conflicting save shows the conflict state and loses nothing;
- screenshots at 1440 × 900 match screens 02–06 and 10 in layout, content and prototype editor chrome: neutral canvas, white islands, Inter controls and blue active states, with the Organic shell and title/Sample bar retained;
- shared gates pass.

PR 5a details and deviations, 2026-12-13 (the dialog, canvas and saving; the side panel and layers
list come in 5b, adding and pickers in 5c):

- **Store:** `layers/editor/store.ts` keeps whole-document undo/redo stacks (P5) and saves
  through `WriteLoop`, not `useAutosave`: a 412 stops saving and shows the conflict
  (**Keep mine** re-saves over the fresh version, **Use theirs** loads it), and edits made while
  conflicted stay local. A save that creates or deletes the layer file re-reads the listing so a
  later listing PATCH carries the new `layers:` value.
- **Canvas:** react-konva 19.2.7 (19.3 needs React 19.3). `SpecNode` draws each described node
  with the core's `konvaAttrs` and `finish`, and the parity page mounts the scene through it too,
  so the parity test checks the editor builds the Node renderer's tree. Snapping and in-place
  text editing are left to 5c. Only V, undo, redo, duplicate and delete work in the dock.
- **Tiles:** a tile's version carries its entry's sample and the layer file's version in place
  of the sample signatures; a layered tile asks `scene-preview?entry=…&layers=1`. The amber badge
  marks an image named by an `Image N:` issue.
- **Deploy review:** `preview_rendered` names the entries it readies, and a layer render is its
  own event (`layers: true`); `previews_waiting` lists entry ids, `<id>+layers` for a layered
  entry. An event stored before 5a names no entries and readies every entry of its scene. The
  comparison view draws a re-rendered layered entry from
  `GET /api/listings/{name}/layer-previews/{entry}?hash=` (its `layers_hash`). No browser test:
  the fixture has no Etsy shop, so the review draws no image tiles; component tests cover it.

PR 5b / 5c split, 2026-12-13: keep the selection panel and layer list reviewable together;
adding tools and asset pickers introduce separate placement and upload flows. All PR 5
requirements above remain in scope across these slices.

| Slice | Scope and acceptance |
|---|---|
| 5b — Image editor: side panel and layers | The 352 px panel follows the selection: read-only listing fields, component Values with Default/reset and confirmed Detach, element settings from `ATTRS`, group/ungroup, centre alignment and arrangement. Sections are remembered. The top-first layers list includes indented groups, labelled references, Linked copies, visibility bindings, the locked mockup and the titled Delete menu. Browser cases edit a seeded copy's value and text settings, hide/delete/undo a layer, close and observe changed YAML and tile pictures; the 5a move/resize and conflict cases continue to run. Compare screens 02–04 and 10. |
| 5c — Image editor: adding tools and pickers | Dock libraries add text, image, sticker, shape and component copies; click defaults and dragged shape placement, in-place text editing, snapping deferred from 5a, strip layer counts, the font picker and image flyout with listing assets, common-media upload/clash handling and stickers. The browser journey that **adds** a component before editing/moving/resizing it moves here, alongside add text/set font and image pick/upload acceptance. Compare screens 05–06 and complete the relevant 02–04 states with the pickers. |

References remain plain text in 5b; the autocomplete, picker chips and editable listing fields
remain PR 6. Component Edit links to its future route; PR 7 builds that editor. Asset and font
settings in 5b accept typed values until 5c supplies the pickers. The split does not replace the
shared gates or the final combined PR 5 acceptance journey.

PR 5c details, 2026-12-14 (P5): the dock's Text button places centred text ready to type;
the T key arms click placement and opens Text styles, as in the prototype. Shapes use their
default size on a click and the dragged box otherwise; a horizontal line keeps a 24 px height.
Single-layer drags snap within seven screen pixels to the image's edges and centres and the
other layers' centres, with visible guides. Free text and a copy's single-variable text edit
in place; grouped text is entered one member at a time.

The component library draws thumbnails through the shared description and `SpecNode`.
Copies start at 72% of each image axis and at most 32% of its shorter side, keeping the
prototype's lower-right placement on non-square mockups. Font and image pickers use the
app's modal focus and dismissal primitives. They stay fixed to the window, choose below or
above the trigger, and dismiss when the panel scrolls. Font previews load visible families
through the same shared font loader as the canvas. Its concurrent-consumer/retry fix was
delivered separately to 5a before rebasing this slice.

Uploads offer the server's suggested free name or an explicit replacement, naming the
affected listings and graphic components. A successful upload bumps a browser-only asset
revision so the canvas, picker, strip and gallery reload replaced pictures even when their
stored reference stays the same; file versions used for saves are unchanged. Existing
references remain plain text until PR 6. No HTTP shape changes were needed.

Browser acceptance uses generated photography and a small synthetic component library.
The early 5c build captures used the app's warm theme throughout the editor; that styling
deviation is superseded by the user's 2026-12-14 amendment to P5. Current acceptance preserves
the prototype's editor palette, loaded Inter face, 352 px white panel, neutral canvas, blue
active states, dock, strip, fixed flyouts and selection layout. Only the surrounding Organic
shell and title/Sample bar retain their warm styling. The custom Sample bar remains covered
by 5a's journey.
All original PR 5 requirements above remain assigned across 5a–5c; reference chips and
listing-field editing remain PR 6, and component-definition editing remains PR 7.

### PR 6 — References and listing fields in the editor

Spec: *References*, *Words* (listing field). Interactions: *References in values*, *The side panel*
(names show labels). Screen 04.

Scope: the reference picker and inline chips (`RefInput`), labels everywhere a reference shows (never
raw braces), issues shown on the field and the layer; listing fields: add, rename, re-kind, remove
(rewriting references through `ops`), saved through the listing PATCH.

Exit when:

- browser tests: bind a text to `{listing.sample.answer.name}`, see the sample's value; add a field,
  use it, rename it and see every use follow; remove a used field and see the issue and the deploy
  block;
- no raw `{…}` appears in the layers list or panel headers in any screenshot;
- shared gates pass.

PR 6 details, 2026-12-14: reference controls use the existing core catalogue, parser and evaluator,
including variable-only scope for the component editor. New chrome extends the shared editor theme
with the prototype's reference palette and Inter typography. Inputs retain strings on the wire;
chips, hover values and inline issue states are their editor presentation.

Listing fields join the open editor's undo history. Names commit on blur or Enter, so each rename
reads and rewrites the listing's layer files once, using `ops.renameField`, then saves the fields
PATCH after the version-checked layer writes. A stale refusal keeps the local edits in the existing
conflict flow; the saves are sequential as designed, not a new server transaction. Removing a used
field deliberately leaves a missing reference. Every layer save refreshes listing issues, and a
context refresh preserves the mounted editor and its history.
Rename uses freshly loaded fields, including unrelated external additions and value edits.
Partial-save recovery is covered through the store and HTTP transport: if an earlier image rewrite
succeeds and a later one refuses with 412, fields remain unpatched and the pending rename stays in
conflict. Keep mine reloads versions and completes every file and the fields; Use theirs loads the
actual partial state and its blocking issues. The notice explains that earlier file saves may
already be on disk. Use theirs reports **Loaded saved files**, not a completed rename or rollback.
Layered thumbnail URLs also carry the listing revision, so changing only a referenced field or
listing value refreshes the gallery and strip without rewriting a layer file. Bare-image URLs and
the render stage's hash rules are unchanged.

The listing header's **Deploy changes** remains a route to review. Refusal belongs to the actual
reviewed apply boundary: the removed-field browser journey names the reference issue in the review,
whose Apply action remains disabled when nothing is runnable. This preserves issue discovery without
permitting the invalid layer render. The existing reference warning/error stage gates remain unchanged.
Acceptance uses the real renderer with synthetic samples and images; no API shape changed.

### PR 7 — Graphic components page and component editor

Spec: *Graphic components*. Interactions: *Opening the editors* (component editor), the component
editor sections. Screens 07–09.

Scope: `GraphicComponentsPage` with a sidebar `NavLink` after Mockup Templates; the component editor
dialog (`graphic-components/:id`, `?from=` back to the image) with variables, layers, Preview on,
size; New component; Delete with the usage count and detach.

Exit when:

- browser tests: create a component, add a variable and bind an element to it, use it on an image,
  edit the component and see the image follow, delete it and see the copy on the image detached and
  unchanged;
- screenshots match screens 07–09;
- shared gates pass.

PR 7 details, 2026-12-15: both editors share `EditorDialog`, the conflict notice, the keyboard and
the named-value card; a listing field and a component variable are edited by the same control. The
component editor is the image editor's store, canvas and panel with a component as the document and
no photo behind it.

Renaming, re-kinding or removing a variable changes the component first, then follows it through
each image's copies one file at a time, from a fresh read, so an edit made on an image meanwhile is
kept. Like a field rename this is a run of writes, not a transaction: between the two, a copy shows
the variable's default. A failed image leaves the save unfinished and Retry completes it. A copy's
own value for a removed or re-kinded variable is dropped, and undo restores it while the editor stays
open. Use theirs on a conflict loads the component as it is on disk.

Closing saves first. When that save fails or conflicts the first close is held so the reason can be
read; a second close leaves without saving. **Edit component** on an image likewise stays put while
the image has a conflict or a failed save.

**Preview on** is one button over a searched list of listings and the chosen one's mockup images. The choice is
remembered in the browser and never written to the component. The library's thumbnails use it too.

Deviations from screens 07–09: the canvas keeps the image editor's `#ebe9e4` rather than the
prototype's cooler component grey (P5); the sidebar has no "New" tag; cards take the app's current
corner radius. Delete, and everything else here, uses the PR 3a routes unchanged.

### PR 8 — Phone value edits

Spec: *Where it lives* (phone). Interactions: *Phone*.

Scope: a **Values** `PhoneSheet` per image in `ImagesTab`'s phone branch listing each component copy's
variables and the listing fields the image uses; no canvas editing; saves through the same routes.
On a custom listing the sheet also has the **Sample** select (PR 5a removed `SamplePicker`, the
phone's only way to choose an image's sample), and it shows for every image there, layers or not.

Exit when:

- browser tests at a phone viewport: open Values on an image, change a copy's caption and a field,
  and the tile picture changes;
- an image without layers shows no Values button (on a stock listing);
- on a custom listing, the sheet's Sample select changes the image's sample and its picture;
- shared gates pass.

PR 8 details, 2026-12-15: `ImageValuesSheet` is the image editor without its canvas. It opens the
same `LayerEditor` through `openImageLayers` and shows the panel's own value controls, restyled by
`phone/layers.css`. "The listing fields the image uses" includes fields reached through other
fields (`fieldsUsed`). Copies are listed top first, numbered when one component appears twice.

- Any value holding a reference, including text that mixes words with one, is read-only on the
  phone, and has no Reset: the phone can neither remake the reference nor undo. Its chips show labels
  and it says what the image shows. A `{` typed on a phone stays a literal brace.
- The sheet opens without changing the address, so Back and the tab behave as with any other phone
  sheet. An image editor link opened on a phone shows the sheet.
- It reads the layer file afresh each time it opens, since the desktop may have changed it.
- The font and picture pickers are sheets on a phone, and the on-screen keyboard's scroll and resize
  don't dismiss them.
- Closing hides the sheet and saves in the background. A failed or conflicting save brings it back
  with the reason; closing again gives the edits up.
- The shirt-position view's **Edit image** is desktop only.

Lost-edit fixes, 2026-12-15. They change code from PRs 5a and 7, and are here because both editors
and the sheet share their saves at this point in the stack:

- One rule for every way out of either editor and the sheet (`LayerEditor.leave`, applied by
  `useLeaving`): save first; a failed or conflicting save holds the first try and says so; leaving
  again discards. Close, Escape, another image in the strip, Back and links all obey it. A later
  save that works, or a further edit, makes the next failure hold again.
- Closing or reloading the browser page on unsaved edits gets the browser's own prompt.
- Keep mine or Use theirs that can't read the saved version keeps the conflict and the edits and
  adds the reason to the notice.
- The image editor reads the image's layers afresh on opening, as the sheet does.
- A failed save in the image editor now has **Retry save**, as the component editor's has.

Listing fields still save with no version check, as every listing PATCH does.

### PR 9 — Migration: seed components and replace hand-made images

PR 9 details, 2026-12-15:

- **One source for the seeds:** the data moved from `seeds.ts` to `seeds.json` beside it. `seeds.ts`
  types it and the script reads it, so there is no second copy to drift. It leaves out attributes equal
  to their defaults, as component files do; the drawing descriptions before and after are identical.
  The script parses each seed with the app's model and writes it with the app's component writer. PR
  11 has `setup` add the Polaroid to a new workspace.
- **The placement table** is `REPLACEMENTS` at the top of the script. `side` and `end` are the pixels from
  the tilted card's outermost points to the mockup's edges, on a mockup 2048 px wide. They and the
  card scale with the mockup's width, since mockups differ in size and aren't all square.
- **The copy holds no values** while the workspace's Polaroid has the seed's photo and caption
  defaults; it then shows the sample's first photo and "your photo", and follows the component. A
  Polaroid whose defaults the seller changed gets those two values on the copy.
- **Each image is all or nothing.** The script checks the gallery entry, template, colour photo, sample,
  proof, the sample's photo and the Polaroid first, writes the layer file, then the listing
  (validated), and removes the layer file if the listing can't be written. A run killed between the
  two leaves an unused layer file that the next run recognises and finishes with.
- **Tilts** are clockwise degrees, as Konva turns: +6, −5 and +5, measured off the hand-made pictures. The
  technical design first gave them counter-clockwise.
- **The guide installs the renderer with `scripts/install_layer_renderer.py`, not `setup`,** whose
  questions rewrite `shop.yaml`. Both call `LayerRuntime.install()`. Given the seller's user folder, it
  writes the `.etsy-listings` folder that `LayerRuntime()` reads through `Path.home()`, and the service
  runs as the seller (`install_server_service.ps1`). The app is built first, because the installer
  copies the built renderer and the service builds only as it starts.
- **Live check, 2026-12-15,** by the orchestrator, with the script at `303d692b` on a temp copy of the live
  listing and templates, since deleted. All three template names are right, and each image matches its
  hand-made PNG in template, colour, corner and tilt. The pet drawings differ because the proofs were
  regenerated on 2026-12-11, and the caption lettering is slightly different. A second run changed
  nothing (checked at `56ca65ed`). The copy had no lockfile, so renaming Etsy image refs wasn't exercised
  on real data; PR 1's fixture tests cover it.
- **Deviation: a fix to tests from PRs 5a, 7 and 8,** made here so their branches stay as reviewed. Their
  browser tests read layer and component files with a plain read while the app was saving them, which
  Windows sometimes refuses with a `PermissionError`; one full run failed on it. They now read through
  the existing `tests/support/workspace_files.py`, which waits the replace out. CI's browser job runs
  on ubuntu, where this doesn't happen.

Seller's decision, 2026-12-15: `etsy-listings setup` adds only the Polaroid for now (PR 11). Today's
workspaces get all six from the script.

Spec: *Migration and rollout*. Technical design: *Migration script* steps 2–3. Decision P8.

Scope: steps 2 and 3 of `scripts/migrate_layer_editor.py`; a short guide section for the seller in the
spec's *Migration and rollout* (commands, in order: stop the app, back up, run with `--dry-run`, run,
installing the layer renderer, start, review the three images, deploy).

Exit when:

- the script is tested on a fixture shaped like `custom-metal-guitar-pet` (three `./gallery/*.png`
  entries, found by file name, at positions 1, 5 and 6): it writes three mockup entries with Polaroid layer files in the
  same positions and leaves the PNGs on disk; a second run changes nothing;
- the seeds are written only where missing;
- the orchestrator (not a delegate) checks the three template names: copy the live workspace's
  `custom-metal-guitar-pet` folder and `graphic-components/` into a temp workspace (read only on the
  live side), run the script there, render, and compare each with its hand-made PNG at normal size;
  fix the table in the technical design if one is wrong;
- shared gates pass, including the e2e workflow on this top branch.

### PR 10 — Less code in the frontend

PR 10 details, 2026-12-15. A review after PR 9 looked for code the editor could do without. This PR takes
out what it found and changes no behaviour:

- **One workspace for both dialogs.** `EditorWorkspace` draws the canvas, its keyboard and the panel.
  `Canvas` reads the editor itself, and `useImageEditor`, `useMockup`, `usePictureLoader` and `useLoaded`
  replace the set-up that the image dialog, the component dialog and the phone sheet repeated.
- **The attribute table names no control.** A setting's kind, `max` and options pick it.
- **Shared parts:** `IconButton`, `stored.ts` for what the browser remembers, `KindSection` for "+ Add",
  `plural.ts`, and one query for the component list.
- **Styles without effect are gone.** The editor leans on the app's base styles for them, so a change to
  a base style now reaches the editor.
- **Deviation: some tests went too.** Unit tests of the thin API wrappers, a browser run through steps that
  other tests each cover, and screenshots nothing asserted on.

### PR 11 — Review: Python fixes and reductions

The stack's review found these; the seller approved them on 2026-12-15. Each is its own commit.

Fixes:

- **An image with a layer problem blocks its listing's whole deploy,** not only the render. Other listings
  in the batch deploy, and delete and retire still work. Retiring a listing with a broken image leaves
  out the render and Etsy image stages, so its images on Etsy stay as they were.
- **Editing layers, or a component an image uses, marks a deployed listing as changed.** Only files newer
  than the lockfile are read further. Measured on 200 deployed listings, 50 of them with five layer files,
  and 12 components: 86 ms before, 140 ms with nothing edited, 513 ms when an unused component is newer
  than every lockfile.
- **Layers draw a custom listing's designs and proofs without a background,** as the mockup
  prints them, in the editor, plan, preview and deploy alike.
- **Reordering a component's variables is saved.** Comments inside the `variables:` block are lost then;
  the rest of the file keeps its own.
- **A listing with layers can be saved as a template,** without its layers.
- **Only the layer routes set or clear `layers:`.** Any other save keeps what the file has.
- **The migration reports a listing it can't read and carries on.**
- **"Who uses this file" compares whole names, ignoring case,** so it finds long, folded and differently
  cased ones.
- **A hidden layer's edit draws nothing again.** The hash covers what the core resolved, not the files.
- **Fonts without a regular weight are left out of the catalogue,** also from one already cached.
- **Each problem is said once, as "Image 2: …", with the layer's name from the layers list.** The core words
  it; Python adds only the checks that need the disk. Hidden layers raise no problem.
- **`setup` adds the Polaroid,** and only it (seller's decision), to a workspace with no
  `graphic-components/` folder. The wheel carries the editor's `seeds.json`.

Reductions: the renderer's own version, render issues and injected renderer are gone, with one cache of its
raw answer; one garment-colour sampler; one load per layered preview; one check of an upload's name and
picture; and one map in `RenderLive`.

Deviation: `RenderLive` is keyed by output file instead of by work key. Work keys would have needed the
template name `layers` reserved, since an image's layers have the key `layers/<entry id>`.

Not here: gallery saves still carry no version check (PR 12).

### PR 12 — Review: editor behaviour fixes

Bugs the stack's review found in the editor, approved by the seller on 2026-12-15. Each has a test that
fails without it.

- **A gallery changed elsewhere is never overwritten.** Saves carry the gallery's version. On a
  conflict the page and the editor say "This listing’s images changed somewhere else, so your change to
  them wasn’t saved. Load the saved images, then make it again. Everything else you type is still
  saved.", with **Load saved images**. Only the change to the gallery has to be made again.
- **Layers that can't be drawn show the plain mockup and say so** on the tile and the large preview, on
  the phone too (seller's decision). The preview route refuses instead of answering the bare scene.
- **The mockup photo:** the old one stays up until the new one has loaded; a failed one says so and
  offers **Try again**.
- **Undo:** each image keeps its history, and copied layers survive, when switching image; changes join
  only within a second; looking at a component's text saves nothing.
- **Typing in a field's value survives renaming the field.**
- **Saving a listing as a template says how many images' layers are left out,** before it is saved.
- **Canvas:** a curved text keeps its width when moved or turned; values that are references have no
  handles; library layers land in the middle of what is on screen; a selection box ends wherever the
  pointer is let go; one blank line in a text box is saved as one.
- **Keyboard and focus:** Escape in the reference list closes only the list; Space presses a focused
  control; shortcuts work after a slider; closing the editor returns to the image's Edit button.

Decisions: a referenced position or size hides the resize handles, as the rotation does its own,
because resizing showed a change that was never saved. The editor dialogs open with the focus on
the dialog, not on Close, which Space would press.

Deviation: the deploy review's comparison shows no picture, only its name, for layers that can't be
drawn, since a plain mockup there could be taken for what deploys. The template notice is on the
unsaved template's page, where the seller names it, not in the listing's menu.

### PR 13 — Approved looks and wording

The seller approved these on 2026-12-15, after comparing the editor with the prototype. Each is its own
commit.

- **+ Add opens the prototype's floating menu,** "New field" or "New variable", through the `Picker` the
  fonts and images already use, so it is a sheet on a phone.
- **A value shows its kind and a linked colour its real colour.** `KindIcon` is the one icon per kind:
  plain grey in the menu, as in the prototype, and coloured on cards, on component copies and in the
  phone's Values sheet. `refLook` picks a chip's icon or colour for both the React chips and the plain
  nodes inside a text box.
- **A component copy has the reset arrow beside "Default"** and the hint about sharing a value through a
  listing field.
- **A new Ribbon banner says "Made for you".** Workspaces that already have the component keep theirs.
- **The picture picker shows whole pictures.**
- **Reference chips line up with their text,** and the box keeps its height.
- **The reference list shortens long values** instead of drawing them over the label.
- **A rectangle is called "Rectangle" in the layers list.**
- **A failed save keeps the title bar one line high** at 1440 and 1024 px. The image's name gives
  way first, then the listing's title; the error doesn't.

After a pick the new field's or variable's name is selected, as in the prototype. Not on a phone, like the
app's other boxes there: its keyboard would cover the editor.

### PR 14 to 20 — Architecture review

An architecture review of the finished stack found rules kept in several places, and three bugs that
came from it. The seller approved all seven changes on 2026-12-15. They sit on top of PR 13, so the
reviewed branches stay as they were. Hashes, the lockfile and what layers draw don't change.

| PR | Branch `feat/layer-editor-…` | One place for | Bug it fixes |
|---|---|---|---|
| 14 | `14-layered-image` | whether an image's layers can be drawn, and drawing them (`LayeredImages`) | The preview showed the bare mockup for layers it couldn't read |
| 15 | `15-saved-document` | saving what the editor edits (`SavedDocument`) | **Keep mine** lost copies' values after a rename in another window |
| 16 | `16-canvas-gestures` | what handles, drags and placing a layer do (`gestures.ts`) | Resizing several layers together didn't stick, and three smaller ones |
| 17 | `17-render-loops` | the render stage's loops, over scenes and layers alike | — |
| 18 | `18-layer-file-store` | reading, saving and searching layer files (`LayerFiles`) | Deleting a component ignored images whose layers couldn't be read |
| 19 | `19-picture-lookup` | which file a picture value means (`picture_file`) | The editor lost a picture that Etsy still got |
| 20 | `20-gallery-picture` | a gallery picture's address (`galleryPicture`) | Batch covers and a card's slideshow left the layers out |

Decisions:

- **Keep mine after a change elsewhere (PR 15).** A variable's identity doesn't survive a reload, so
  one variable gone and one new of the same type counts as a rename, and the images' values follow.
  Anything less clear leaves the images' values alone. A real delete plus an unrelated add of the same
  type is therefore taken for a rename.
- **Scenes and layers stay two kinds (PR 17).** Gallery images share scenes, and layers belong to one
  image, so only the loops are shared. A layered image's preview waits for its own scene and no other.
- **An unreadable file that may use a component refuses its deletion (PR 18).** A file no image names
  never does.
- **The browser asks for a picture by its value (PR 19),** so no address list has to keep up with the
  listing. Layers draw only png, jpg, webp, gif, avif, bmp and svg files outside hidden folders.
- **Batch covers and a card's slideshow show layers (PR 20),** as buyers see them, and fall back to the
  plain mockup. The card's face stays the design, and order pictures stay bare. An unchanged layered
  picture is drawn once and kept in the scene cache.

### PR 21 — Fixes from use

Eight problems found by using the editor on real listings, on top of the stack.

| Problem | Now |
|---|---|
| A component copy could only be placed by dragging | Position, size and rotation boxes, arrow keys, and Ctrl (Cmd) to drag or turn without snapping |
| `{listing.samples.<id>.proof}` took the sample's first proof | The proof the listing shows for that sample (spec, *Which proof*) |
| Layers couldn't be locked | A lock on each layer, kept in its file, that never changes the picture |
| Upload offered SVG files, then refused them | It offers PNG and JPEG, and a refusal names the types that are taken |
| Pasting on another image landed 48 px off | The first paste on another image is exact; later ones step by 48 px |
| The image strip scrolled sideways over its badges | The scrollbar stands beside the pictures |
| Pickers loaded full-size pictures | Small copies; the canvas and the render keep the full files |
| A component previewed on the first listing by name, in a list with no search | It previews on the last image used, and the listings can be searched |

Decisions:

- **Ctrl, not Alt, switches snapping off:** Konva resizes from the middle while Alt is held.
- **A lock guards against slips, not against the panel.** A locked layer picked in the list can still be
  edited there (interactions.md, *Canvas*).
- **The renderer's bundle changed,** so every image with layers renders once more after this merges.

### PR 23 — The seller's own stickers

The Sticker tool and every picture picker list the seller's own stickers, with an upload that takes SVG
or PNG (technical design, *Stickers*). A new sticker takes its picture's shape, not a square.

Decision: **the browser turns an SVG into a PNG** instead of the server refusing the SVGs the two
engines draw differently. A list of refusals would only cover the differences found so far.

## Shared gates

| Gate | Exit condition |
|---|---|
| G1 | Test-first for production behaviour (`tdd` skill). Fakes for the Node worker except in `layers_node` tests (P6). No new real-shop e2e cases. |
| G2 | `uv run poe check` from the repository root, with `PYTEST_XDIST_AUTO_NUM_WORKERS=4`, after checking no other `poe check` or pytest is running. Python and frontend keep their branch-coverage floors. Don't lower gates or exclude new code. |
| G3 | UI PRs run `npm run build` first (`poe check` doesn't build `src/ui/dist`), then the relevant `pytest -m browser` cases. |
| G4 | After API shape changes, regenerate `docs/openapi.json` and the typed client in the same commit. Core stays free of server and CLI imports; Import Linter passes. |
| G5 | UI PRs compare against the screens and interactions.md: keyboard, focus, saving and conflict states. The editor chrome matches the prototype's palette and loaded Inter typography; the Organic shell and title/Sample bar remain unchanged. |
| G6 | No local e2e. After green CI, run `gh workflow run e2e --ref <branch>` for PRs that say so, one run at a time, and record the URL. Never use the live or sim workspaces (P2). |
| G7 | Least code: extend existing seams (technical design, *Principle*); delete what the feature replaces in the same PR. Update affected docs (spec, architecture, `CONTEXT.md`, README) in the PR that owns the change, and record deviations here under the PR. |
| G8 | Python writes CRLF on this machine: write files with `write_bytes` or LF-preserving tools and grep staged files for `\r` before committing. Commit with Git for Windows. |
