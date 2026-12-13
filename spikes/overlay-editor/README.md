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

Results on 2026-12-13 (7 images, 2048²). All 7 passed: the trees matched and no solid-block pixels differed.

| Image | Edge px differing | Max channel diff | Node render |
|---|---|---|---|
| foo / hanging-on-fence-mustard (Polaroid, photo from `{listing.sample.answer.subject}`) | 0.057 % | 75 | 1.0 s |
| boho-raccoon / fence-black (round badge with font, ink and show-icon variables, name tag, arc text) | 0.291 % | 197 | 1.2 s |
| stained-glass-raccoon / fence-white (Polaroid · design, picture from `{listing.design}`) | 0.038 % | 79 | 1.0 s |
| boho-raccoon / woman-holding-a-bag-navy (Mascot caption, default `{listing.name}`) | 0.073 % | 140 | 0.9 s |
| calligraphy-capybara / umbrella-white (Mascot caption) | 0.083 % | 200 | 0.7 s |
| foo / man-sitting-lagoon-blue (the references case, below) | 0.398 % | 209 | 1.0 s |
| foo / folded-bay (a new Polaroid with nothing set: photo from the default `{listing.sample.first_image}`) | 0.035 % | 75 | 0.7 s |

The references case shows each new feature once:

- free text `{listing.field.tagline}`, a listing field that holds `Long live {listing.sample.answer.name}`, filled with `{listing.field.accent}`;
- free text `Hi {listing.sample.answer.name}!`, a sample answer inline;
- a Round badge whose `tilt` variable (a number) drives the icon's rotation, whose `font` variable drives a font family, and whose `badge_colour` is a field;
- a star whose fill is `{listing.field.accent}`, and a line. These cover the Konva `Line` class that line, triangle and star use.

Differences only appear on glyph edges. For this check to hold:

- Elements are described once and interpreted twice. `src/core/describe.js` turns them into a `{className, attrs, children}` description. `SpecNode.jsx` (React) and `build.js` (imperative, used by Node, thumbnails and export) both build Konva from that description, and both run the same `finish()` step.
- SVGs are rasterised at a fixed 1024 on both sides (`sizedSvg`), so neither side uses its own SVG renderer at display size.
- Fonts come from the same TTF file on both sides.

## References

Anything that comes from the listing is written `{path}`.

- A text holds any number of references inline: `Hi {listing.sample.answer.name}!`.
- Any other property (colour, number, image, font, show/hide, shape kind...) holds either a literal or exactly one reference.
- `{{` writes a literal brace.
- A value that is missing resolves to empty (text) or nothing (other kinds). The panel and the thumbnail show a warning, and Export is disabled. Cycles and out-of-scope references are errors.

| Reference | What it is |
|---|---|
| `listing.name`, `listing.title`, `listing.lead`, `listing.section` | the listing's name, Etsy title, description lead and shop section |
| `listing.design` | the design for this image's shirt colour, resolved like the app: colour key, then on-light / on-dark by garment tone, then the default |
| `listing.design.on-light`, `listing.design.on-dark` | a specific variant, where the listing has it |
| `listing.image.colour`, `listing.image.colour_hex` | this image's shirt colour name and swatch (the hex table is approximate) |
| `listing.sample.answer.<fills>` | the current sample's answer to a question, such as `listing.sample.answer.name` or `listing.sample.answer.subject` (a photo). Answers sit under `answer.` so a question can't collide with the built-in sample references |
| `listing.sample.label`, `listing.sample.proof` | the sample's label and proof image |
| `listing.sample.first_image` | the sample's answer to the listing's first photo question, by question order; empty (a warning) when the listing has no photo question or no sample |
| `listing.samples.<id>.answer.<fills>`, `listing.samples.<id>.label`, `.proof`, `.first_image` | the same, for a specific sample |
| `listing.field.<key>` | a listing field (below) |
| `listing.raw.<path>` | anything else in `listing.yaml`, read as text |
| `var.<name>` | inside a preset only: one of the preset's variables |

Where a reference may be used:

- Free elements on an image may use any `listing.*` reference.
- Listing fields may use any `listing.*` reference, other fields included.
- Elements inside a preset use only `{var.<name>}`.
- A variable's default may use only data that every listing has: `listing.name`, `.title`, `.lead`, `.section`, `listing.design*`, `listing.image.*`, `listing.sample.label`, `listing.sample.proof` and `listing.sample.first_image`. The Polaroid's photo defaults to `{listing.sample.first_image}`, so on a custom listing a new Polaroid shows the buyer's photo with no setup.
- An instance's value may use any `listing.*` reference.

Inserting a reference:

- Typing `{` in a text opens an autocomplete with friendly labels ("Pet name", "Shirt colour") and the muted path, filtered as you type. Arrows or Enter pick.
- A picked reference becomes a chip. Backspace deletes a whole chip, and hovering one shows its value on this image.
- Typing a full `{listing.…}` or `{var.…}` with its closing brace also makes a chip.
- The `{}` button opens the same list. On a non-text property it swaps the literal control for a chip, and the chip's × goes back to a literal.
- The in-place canvas text editor keeps plain `{…}` text.

## Listing fields

When nothing is selected, the panel shows the image's layers and then the listing's Fields: add (choose a kind), rename, change kind, remove. This mirrors the real app, where the listing editor holds listing-level data and the images sit under it.

- Field kinds are the variable kinds: text, number, colour, image, show/hide.
- A field's value may hold references. Text fields show "Shows … on this image".
- Renaming a field rewrites its references across the listing's images and fields.
- Fields are stored per listing in `project.fields`.

## Presets and instances

- A preset's Variables list declares its variables up front: add (choose a kind), rename, change kind, reorder, remove, and set a default. Removing a variable puts its default back as a literal wherever it was used. Renaming one also renames it in linked instances.
- Every element property in a preset can use a variable through its `{}` button. This is generic: `ATTRS` in `model.js` lists every property with its kind, control, section, unit and display factor. `resolveElement` reads that schema to resolve any property, and the panel's `AttrRow` reads it to draw any property with a `{}` button. No property has binding code of its own.
- Number variables are in display units: opacity 80 means 0.8, the same as the slider.
- An instance has one value per variable. It starts from the default (with a "Default" tag) and can be a literal or an expression. "Default" resets it. Linking rules are unchanged.
- The preset editor previews with the current image's listing data.

## Shape tool (R)

- R, or the dock's Shape button, opens a flyout above the dock: rectangle (with corner radius), ellipse, line, triangle and star. The panel doesn't change. Picking one closes the flyout, and the dock button shows that shape. Escape closes the flyout.
- Clicking places the shape at a default size; dragging places it in the dragged box. The new shape is selected.
- The shape panel has kind, fill (not for lines), stroke, stroke width, corners (rectangles), and opacity, shadow and visible. Each has a `{}` button.
- It works the same in the preset editor, where `{}` offers the preset's variables.

## Groups

- Ctrl G, or Group in the panel when several things are selected, groups them. Ctrl Shift G, or Ungroup, ungroups.
- A group is a shared `groupId` on its members, which sit next to each other in the stacking order. Groups don't nest: grouping a group with something else makes one group. The renderers don't know about groups.
- A click on any member selects the whole group, and so does a marquee that touches one. A double-click selects only that member. Double-click a text member again to edit it.
- The layer list shows a Group row with its members indented under it.
- Every layer row has a show / hide eye and a menu (right-click, or the … button on hover) with Delete. A hidden layer isn't drawn on the canvas or in renders (`visible: false`; a hidden linked component is hidden as a whole). A layer whose visibility is bound to a variable shows the binding instead of the eye. The component editor has the same Layers section, under Variables, with `{var.x}` shown as the variable's label.
- Detaching a component instance leaves its parts as a group. Copy and paste gives pasted groups new ids. New component drops the group ids.

## Migration

The store is now `version: 3` (localStorage key `overlay-spike-v4`). `src/core/migrate.js` upgrades older documents on load, from localStorage (`overlay-spike-v4`, or `overlay-spike-v3`) or `cache/project.json`.

Version 2 → 3 rewrites every saved string: `{listing.sample.<fills>}` becomes `{listing.sample.answer.<fills>}` and `{listing.samples.<id>.<fills>}` becomes `{listing.samples.<id>.answer.<fills>}`. Label, proof and first_image stay as they are. A Polaroid whose photo default is still `{listing.sample.proof}` moves to `{listing.sample.first_image}`.

The older format (before references) goes straight to version 3:

- The seed presets are replaced by the new seeds (Polaroid, Polaroid · design, Round badge, Name tag, Ribbon banner, Speech bubble).
- Other presets are converted: `bind` maps and `{{var}}` become inline `{var.x}`, and literal braces are escaped. An old "from listing" source that a default may use becomes the default. Any other source becomes the instance's value.
- `{{pet name}}` typed into an instance became `{listing.sample.answer.name}`.
- Seed images and seed fields are added where they are missing.

The Polaroid, name tag, round badge, ribbon, speech bubble and Mascot caption images keep their look.

## App-frame mockup (desktop only)

`npm run dev` now opens the editor inside a mock of the real app, so we can judge how it would fit. The shell copies the look of `src/ui/src` (Organic tokens, Caprasimo and Figtree, the sidebar, page heads, line tabs, IssuesBanner, WideDialog). All of its CSS is prefixed `rs-` in `src/shell/shell.css`. The editor core and both renderers are unchanged.

In the UI, "presets" are now **Graphic components**: Add component (L), Edit component, Detach, New component. The code still says preset.

### Screens and where they would live in the real app

| Mockup screen | Route | Real-app counterpart |
| --- | --- | --- |
| Sidebar | all shell pages | `ShellSidebar` / `AppShell`, with a new "Graphic components" entry after Listing and Mockup Templates. Dashboard, Orders, Batches, both template pages and Admin open placeholders. |
| Listings list | `#/listings` | `ListingsPage` (a simplified table) |
| Listing page | `#/listings/<name>/<tab>` | `ListingEditorPage`: `PageHead` crumbs, status tags, `SaveState`, a Deploy button and line `Tabs`. Images works; Variants, Pricing and Details are stubs. |
| Listing issues | top of the listing page | `IssuesBanner`: "N to fix before deploying", a "Prevents deploying" pill and a link to the image. Deploy is disabled while any image has issues. |
| Images tab | `#/listings/<name>/images` | `ImagesTab`: a simplified `MediaLocator`, `PreviewPane` and `MediaReel`. Each thumbnail is drawn by the shared renderer with its overlays. Badges show the layer count, plus an amber one for issues. Hovering shows Edit, which replaces `SamplePicker`, and the preview pane has its own Edit image button. |
| Image editor | `#/listings/<name>/images/<entryId>`, over the listing page | `WideDialog` holding the editor. Top bar: listing and image name, Saved/Saving…, a full-screen toggle (fills the window, kept in `localStorage["overlay-shell:editor-full"]`) and a close X back to the Images tab. Switching image in the strip replaces the URL. |
| Graphic components | `#/components` | New page modelled on `ListingTemplatesPage`: a card grid with thumbnails, the number of variables, "Used on N images", a Delete (trash) button on each card and New component. Delete confirms first; copies on images are detached into grouped plain elements, so no image changes. |
| Component editor | `#/components/<id>?from=<image>`, over the Graphic components page | The same `WideDialog` as the image editor: name, Saved, "Preview on: listing · image ▾", the shared full-screen toggle and a close X (back to where it was opened from: the library or the image). |

The image editor is always a dialog (the page form was tried and dropped). Its full-screen button makes it fill the window; close returns to the Images tab.

### Editor changes inside the frame

- Removed: the listing selector, the Listings | Presets switch, Reset demo and Export PNG.
- The layer list ends with a locked **Mockup** row. Mockup settings sit in the dialog's top bar: a shirt-colour dot, and on custom listings a Sample select (sample and proof); template and colour name are in the title. With nothing selected, the panel shows Listing fields, then Layers. Every panel section with a plain title opens and closes from its heading, and closed sections are remembered (localStorage). Image values (and the image control) are one row (thumbnail and name) that opens a flyout listing This listing, Common media and Stickers; the flyout is fixed to the window and opens above the row when there's no room below. Variables and fields have a **Font** kind (project format v4): its value is the font picker, a font slot also takes a text reference (a field or an answer naming a font), and v3 projects turn a text variable used only as a `fontFamily` into a Font variable (Round badge's `var.font`). The sample choice changes `{listing.sample.*}` at once. It is stored on the image entry (`image.sample`), so parity sees the same pick.
- Saving is automatic. The top bar shows Saving… during the 400 ms debounce and Saved after the POST to `/api/project`. Component edits copy into the library 500 ms after the last change, outside undo history.
- **Edit component** on an instance, or its pencil in the Add component library, opens `#/components/<id>?from=<image>`. Preview on defaults to that image, otherwise to the last one used. Back returns to the image with the instance still selected.

### Faked or decided here

- The Image panel lists This listing (sample photos, proofs, the design), then Common media. Common media shows the sim workspace's two `common-media/` pictures (1024px copies in `public/mock/common-media/`) plus uploads. The real app would list `common-media/` through `GET /api/common-media`, and an upload here would save into it.
- Changing a mockup's sample does not re-render the mockup photo, so the shirt keeps its old proof. The real implementation must re-render the mockup with the chosen sample's proof.
- `foo` gets a second sample, "Tabby", made up in `src/main.jsx`. Its photo (`public/mock/s2-photo.jpg`) is a kitten from a simulator order. Its proof (`public/mock/s2-v1.png`) is a 1024px copy of the Pug proof. Picking Tabby changes the Polaroid photo and the name text, but not the shirt. Mockup photos are static JPEGs, and the real app would re-render the mockup.
- The Draft and Custom tags, the Deploy button and the locator are visual only. Adding or removing media, reordering, and deploying do nothing.
- Placement of the sidebar entry, the full-screen routes, the dialog size and the "Preview on" default order are my calls, open for review.
- Delete lives on the library cards, not in the component editor. New component starts as an empty 800×600 "New component"; its size is the Size W × H setting in the component editor panel (50 to 2048 px), which resizes around the centre so parts and copies on images stay put.

### Flows checked (T3 preview, 1440×900, 2026-12-13)

1. Listings → foo → Images. Hover a tile → Edit opens the editor dialog; the full-screen button fills the window and back; close returns to Images.
2. In the editor, picking image 2 in the strip updates the URL and the top bar.
3. Top bar → Sample "Tabby · proof 1": the Polaroid shows the kitten, `{listing.sample.answer.name}` reads "Mochi", and Saving… then Saved appear.
4. Typing into the Gift line field updates "Shows A gift for Long live Mochi! Woof".
5. A Polaroid added on capybara image 2 shows the amber "First photo has no value on this listing" warning. After closing, the listing issues banner, the disabled Deploy, the Images tab badge and the tile warning badge all show it.
6. Graphic components lists the library. Opening Round badge, Preview on → foo · Mustard updates the panel. A rename saves to `cache/project.json`. New component opens `#/components/<new id>`; setting Size to 1500 × 300 turns the canvas 5:1. Delete on an unused card removes it; Delete on Name tag (used on 1 image) leaves its parts as a group on that image.
7. On foo image 3, selecting the Round badge instance → Edit component opens it previewing that image. Back returns to the image. L opens the Add component library.

## Node backend comparison (2026-12-13)

`backends.py` renders the 8 saved images and 4 stress scenes (`node scripts/stress-project.mjs`: curved,
wrapped, aligned, outlined and spaced text in 8 fonts; every shape with strokes and shadows; 8 emoji
stickers and cropped, rounded, contained pictures; every component) with each of Konva's Node backends
(`BACKEND=napi|skia|canvas node render-node.mjs`) and compares each against Chrome with `parity.py`'s rule
(tolerance 3, no solid 5x5 blocks). Windows 10, Node 24, Konva 10.14, 2048 px.

| Backend | Konva import | Konva trees | Images with solid differences | Median render, warm | Install |
|---|---|---|---|---|---|
| @napi-rs/canvas 1.2 (Skia) | `konva/napi-backend` | all same | **0 / 12** | 830 ms saved, 980 ms stress | 27 MB prebuilt binary |
| skia-canvas 4.0 (Skia) | `konva/skia-backend` | all same | 3 / 12 (stress only: 3-61 px) | **360 ms saved, 330 ms stress** | 23 MB prebuilt binary |
| node-canvas 3.2 (Cairo) | `konva/canvas-backend` | 1 differs | 12 / 12 (up to 16 % of the image) | 1170 ms saved, 1290 ms stress | 35 MB prebuilt binary |

- **node-canvas is out.** On this machine `registerFont` never takes effect, even in a three-line script
  that registers before any canvas exists, so every custom font falls back to Sans.
- **skia-canvas's differences** are 1 px glyph offsets in right-aligned serif text and slightly different
  resampling of scaled-down pictures. Not visible at normal size, but it doesn't pass the 0-block rule.
- **napi-rs's extra time is PNG encoding, not drawing.** A 2048 px canvas: raw RGBA 11 ms, JPEG 92 76 ms,
  PNG 870 ms (7.5 MB; skia-canvas's PNG takes 430 ms but is 10.9 MB). Handing raw pixels or a JPEG to the
  caller would make napi-rs the fastest too.
- Startup is ~110-150 ms and memory ~220-270 MB RSS for all three.

## Code map

- `src/core/refs.js` handles the reference syntax, labels, scopes, the catalogue that pickers list, and evaluation with issues (missing, cycle, scope, unknown).
- `src/core/model.js` defines the element kinds, the `ATTRS` schema, the variable kinds and the shapes.
- `src/core/resolve.js` resolves presets, variables and references into concrete elements, before `describe`. Both renderers share it.
- `src/core/migrate.js` upgrades v3 documents to v2.
- `src/shell/*` is the app-frame mockup: `Root.jsx` (routes, sidebar), `router.js` (hash routes), `ListingPage.jsx`, `EditorScreen.jsx`, `ComponentsPage.jsx`, `data.js` and `shell.css`.
- `src/app/RefInput.jsx` holds the chip input, the `{}` picker, chips and hover tips.
- `src/app/*` is the rest of the editor:
  - a bounded artboard: the picture is fitted between the floating panels, zoom runs from fit to 800 %, and panning stops at its edges;
  - a bottom dock with single-key shortcuts: V select, T text, I image, S sticker, R shape, L Add component. Space-drag pans. There is no Hand or Polaroid tool: the Polaroid is an ordinary component in Add component, and the Sticker panel shows only emoji, because stickers with text are components;
  - one contextual panel at the top right;
  - undo, copy and paste, transform handles, and in-place text editing.
- `server/fonts-cache.mjs` is the Vite middleware that fetches the Google Fonts catalogue and caches the TTFs.
- `public/stickers/fluent/` holds a few Fluent Emoji (MIT).

## UI flows checked in the browser (T3 preview)

Checked on 2026-12-13 with real clicks and typing:

1. Add a field: Fields → Add → Text, renamed to "Gift line". Typing `{pet` shows "Pet name · listing.sample.answer.name · Chance". Enter makes a chip, and Backspace deletes it whole.
2. Insert a reference: in a text's Content, `{pet n` → Pet name and `{shirt col` → Shirt colour. The canvas shows "Hello Chance in Mustard". The Colour `{}` offers only colour references ("Shirt colour swatch", "Accent").
3. Bind a non-text attribute in the preset editor: Polaroid → Variables → Add → Number, named "Tilt" with default 6. Selecting the caption, Layout → Rotation `{}` → Tilt rotates the caption by 6°.
4. Instance value as an expression: Polaroid on the mustard image. Card colour `{}` → Accent turns the card purple. The caption becomes `{Pet name}'s real face`, which the panel previews as "Chance's real face".
5. Missing value: on a stock listing (Capybara), a text `Hi {listing.sample.answer.name}!` shows an amber chip, the "1 thing needs a value · Name has no value on this listing" box, a warning badge on the thumbnail, and a disabled Export. The canvas draws "Hi !".
6. Cycle: Tagline = `… {listing.field.gift_line}` while Gift line = `A gift for {listing.field.tagline}!` shows errors on both cards, a red chip, and a red badge on the thumbnail.
7. Shape tool: R → Star, then a click places and selects a star. The panel shows Kind, Fill, Stroke, Stroke width and Effects; switching to Rectangle adds Corners. In the preset editor (Speech bubble), an ellipse is placed and its `{}` offers the preset's variables (here an empty state with "Open Variables").
8. First photo: on `foo` (image 1, bay), P → Polaroid places a card that already shows the pet photo; its Photo value is the default "First photo" chip. On Capybara, the same steps show an empty photo, the amber "First photo has no value on this listing" warning, and a warning badge on the thumbnail.

Earlier checks still apply: the Text tool, copy and paste, Save as preset, the Presets view, Edit freely, and the image tool.

## Not exercised

- Drag, rotate and resize handles, marquee selection, and drag-to-size shapes: the driver cannot do real pointer drags.
- Uploading a file.
- Exporting to PNG: the button is gone from the framed mockup (`exportPng` remains in the code).
