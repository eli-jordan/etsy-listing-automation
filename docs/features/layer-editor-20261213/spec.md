# Layer editor spec

Status: agreed with the seller on 2026-12-13, after a working prototype, several rounds of UI review in
it, a storage grilling and a renderer spike. Built as a stack of PRs (plan.md); the live workspace is
not migrated yet (*Migration and rollout*). This document owns **what** the feature does. Related
documents:

- [interactions.md](interactions.md) owns UI behaviour and says which prototype code to copy;
- [technical-design.md](technical-design.md) owns how it is built;
- [plan.md](plan.md) owns the delivery sequence.

The clickable source is the prototype on branch `spike/overlay-editor`, folder
`spikes/overlay-editor/` (how to run it: interactions.md, *The prototype*). Where this spec and the
prototype disagree, this spec wins.

## Why

Listing gallery images are mockup photos of the design on a shirt. The seller wants to put things on
top of them: a Polaroid of the buyer's pet photo on a custom listing, a "Made for dog people" badge,
a name tag, a caption. Today that means making the image by hand in another tool
(`custom-metal-guitar-pet` has three such files in `./gallery/`), and the copies go stale whenever a
sample's proof or photo changes.

The app should let the seller **compose layers on any mockup image in the gallery**, keep them linked
to the listing's data (pet name, sample photo, shirt colour, design), reuse designed pieces across
listings as **graphic components**, and render the result itself, like every other mockup.

This replaces the earlier *gallery overlays* design (PRs #480–#489, closed unmerged on 2026-12-13).
Two parts of it carry over: stable ids on gallery entries and drawing each entry from its own sample.

## Words

| Word | Meaning |
|---|---|
| **Layer** | One thing drawn over a mockup image: a text, a picture, a sticker, a shape, or a copy of a graphic component. Layers are listed top first. |
| **Element** | A layer that isn't a component copy: text, image, sticker (emoji art) or shape. |
| **Graphic component** | A reusable, named design made of elements, with its own canvas size and **variables**. Shop-wide. The code may call it a preset internally; the UI always says graphic component. |
| **Copy** (instance) | A component placed on an image. It stays linked: editing the component changes every copy. A copy holds only the variable values that differ from the defaults. |
| **Variable** | A typed input of a component (a caption, a photo, a colour…). It has a label, a kind and a default. |
| **Listing field** | A typed value defined once per listing and usable by every image of it, e.g. a tagline. |
| **Reference** | `{path}` in any value: it reads listing data, a field, a sample answer or a variable. |
| **Kind** | The type of a variable, field or reference: Text, Number, Colour, Image, Font, Show / hide. |
| **Group** | Several layers that select and move together. |

## Where it lives

| Decision | Choice |
|---|---|
| Editing images | From the listing editor's **Images** tab: each gallery mockup tile has **Edit**, which opens the **image editor** in a wide dialog over the listing page, with a full-screen toggle. Close returns to the Images tab. |
| Editing components | A new **Graphic components** page in the sidebar, after Listing Templates and Mockup Templates: a card grid with New component, Edit and Delete. Edit opens the **component editor** in the same dialog style. A copy on an image also offers **Edit component**, which opens the component editor previewing that image; closing returns to the image. |
| Not in the editor | No listing selector, no Listings/Presets switch, no reset, no export button. The editor is always about one image of one listing (or one component). |
| Which images | Mockup entries of a listing's gallery, on stock and custom listings. Not plain file entries (they're finished pictures), not listing templates, not order proof mockups. |
| Desktop vs phone | Composing layers is desktop only. The phone UI shows the rendered images and can edit **values**: a component copy's variable values and the listing's fields. No canvas editing on the phone. |

## What the image editor can do

Everything below is in the prototype and is in scope for v1.

- **Canvas:** the mockup photo, fitted between the floating panels; zoom from fit to 800 %; space-drag
  pans; panning stops at the picture's edges.
- **Tools** (bottom dock, single keys): V select, T text, I image, S sticker, R shape, L add component.
- **Elements:**
  - *Text:* content with inline references, Google font, weight, size, colour, alignment, curve
    (arc), letter spacing, line height, outline and outline colour, wrap width.
  - *Image:* a picture with Fill or Whole fit, focus point and corner radius.
  - *Sticker:* the seller's own, uploaded as SVG or PNG, or emoji art from a bundled set (Fluent
    Emoji, MIT).
  - *Shape:* rectangle (corner radius), ellipse, line, triangle, star; fill, stroke, stroke width.
  - Every element: position, rotation, scale, opacity, shadow, visible.
- **Component copies:** add from the library (L), edit each variable's value (a literal, or a
  reference), reset a value to its default, **Edit component**, **Detach** (turn the copy into a group
  of plain elements that look the same). Its position, size and rotation can be typed as well as dragged.
- **Selection and arrangement:** click, marquee, transform handles, in-place text editing, copy and
  paste, duplicate, delete, nudge with the arrow keys, bring forward / send back, group (Ctrl G) and
  ungroup (Ctrl Shift G), undo and redo.
- **Layers list:** top first; a group shows once with its members indented; the mockup photo is the
  locked bottom row. Each row has a show / hide button, a lock button and a menu (right-click or …)
  with Lock / Unlock and Delete. A
  layer whose visibility is bound to a variable shows the binding instead of the button.
- **Locked layers** are held in place on the canvas: clicks, drags and marquees go through to what is
  under them, and nothing typed, dragged or deleted by mistake moves or removes them. They are
  selected and unlocked in the layers list. A lock is saved with the layer and never changes the
  picture.
- **Listing fields** in the side panel when nothing is selected, above the layers: add (choose a
  kind), rename, change kind, remove, set the value. Renaming a field rewrites its references across
  the listing.
- **Mockup settings** in the dialog's top bar: the shirt colour, and on a custom listing which
  **sample and proof** the mockup prints. Changing the sample re-renders the mockup with that proof
  and changes every `{listing.sample.*}` reference on the image.
- **Save** is automatic, with Saving… / Saved in the top bar, like the rest of the listing editor.

## Graphic components

- A component has a **name**, a **size** (W × H, 50–2048 px; changing it resizes around the centre so
  parts and copies on images stay put), **variables** and **elements**.
- **Variables:** add (choose a kind), rename, change kind, reorder, remove, set a default. Any element
  setting can be bound to a variable through its `{}` button. Removing a variable puts its default
  back as a literal wherever it was used. Renaming one renames it in every copy.
- A default may use only data every listing has (see *References*), so a component works anywhere.
- The component editor has the same canvas, tools (no Add component inside a component), layers list
  with show / hide, lock and Delete, and a **Preview on** picker: which listing image to preview with.
  It defaults to the image it was opened from, else the last one used: the last image opened in the
  image editor or picked here. Its listings can be searched.
- **New component** creates an empty 800 × 600 "New component N" and opens it.
- **Delete** (on the library card) asks first. Copies on images are detached into grouped plain
  elements, so no image changes.
- `etsy-listings setup` gives a workspace with no `graphic-components/` folder the Polaroid, so one the
  seller deleted doesn't come back. The migration script gives today's workspaces all six seed
  components, which match the prototype's `src/core/seeds.js`:
  Polaroid (photo, caption "your photo", card colour; photo defaults to the sample's first photo),
  Polaroid · design (the listing's design on a card), Round badge (top and bottom text, colours,
  font, icon, icon tilt, show icon), Name tag, Ribbon banner, Speech bubble.

## References

Anything that comes from the listing is written `{path}`. The syntax and paths are exactly the
prototype's (README, *References*):

| Reference | What it reads |
|---|---|
| `listing.name`, `.title`, `.lead`, `.section` | the listing's name, Etsy title, description lead and shop section |
| `listing.design`, `listing.design.on-light`, `.on-dark` | the design for this image's shirt colour (or a variant) |
| `listing.image.colour`, `listing.image.colour_hex` | this image's shirt colour name and swatch |
| `listing.sample.answer.<question>` | the image's sample's answer, e.g. `listing.sample.answer.name`, `…subject` (a photo) |
| `listing.sample.label`, `.proof`, `.first_image` | the sample's label, its proof, its answer to the first photo question |
| `listing.samples.<id>.…` | the same for a named sample |
| `listing.field.<name>` | a listing field |
| `listing.raw.<path>` | anything else in `listing.yaml`, as text |
| `var.<name>` | inside a component only: one of its variables |

- **Which proof:** a sample's `.proof` is the one the listing uses for it: the proof this image prints
  if it prints that sample, else the proof of the first gallery image that prints it, else its newest
  proof. So a card naming a sample shows the drawing that is on the sample's shirt, and follows it when
  that gallery image is given another proof.
- A text holds any number of references inline (`Hi {listing.sample.answer.name}!`); every other
  setting holds a literal or exactly one reference of a fitting kind. `{{` writes a literal brace.
- Font settings take a Font or a Text reference.
- Typing `{` opens an autocomplete with friendly labels; a picked reference becomes a chip that shows
  its value on hover.
- **Scope:** free elements, fields and copy values may use any `listing.*` reference. Component
  elements use only `{var.*}`. Defaults use only data every listing has.
- **Problems:** a missing value (e.g. no sample on a stock listing) is a **warning**; a cycle, an
  out-of-scope or unknown reference is an **error**. Both show on the panel, the layer, the gallery
  tile and the listing's issues banner, and **both block deploying** that listing until fixed.
  The banner names the image and the layer, once per problem.

## Storage

The workspace keeps everything as YAML next to what it belongs to. Examples are in
technical-design.md, *File formats*.

| What | Where |
|---|---|
| Graphic components | Shop-wide, one file each: `graphic-components/<id>.yaml`. The id is a slug made from the name when created and never changes. |
| An image's layers | Their own file in the listing folder, `listings/<name>/layers/<entry id>.yaml`, named after the gallery entry's id and referenced from the entry by `layers: ./layers/<entry id>.yaml`. One file per image; two entries may not share a file (v1). |
| Listing fields | In `listing.yaml`, under `fields:`. |
| Uploaded pictures | The shop-wide `common-media/`, like every other upload in the app. A taken name asks before overwriting. |
| Stickers | The seller's own are PNGs in the shop-wide `stickers/`, referenced as `stickers/<name>.png`; a taken name asks before overwriting. The bundled set ships with the app, referenced as `sticker:fluent/<name>`. |
| Fonts | Downloaded from Google Fonts on first use into the app's font cache, and re-downloaded when missing. A font file whose bytes change re-renders the images that use it. |
| UI state | Open/closed panel sections, the last preview image and the full-screen toggle stay in the browser. |

**Lifecycle:** removing an image from the gallery deletes its layer file in the same save; deleting a
component rewrites the layer files that use it (copies become grouped elements).

## Each gallery entry is its own image

Carried over from the gallery overlays design.

| Decision | Choice |
|---|---|
| Stable name | Every mockup entry has an `id`, a readable slug of template and colour made when the entry is created (`cc1717-folded-with-hat-and-leaf-mustard`, then `-2`, `-3`…). The Etsy image id is stored under it. The app never changes an id and the editor never shows it. |
| Image content | Each entry is drawn from its own template, colour, sample and layers. Two entries on the same template and colour no longer share a sample. |
| Editing | Changing an entry's sample or layers replaces its Etsy image in the same gallery slot. |
| File entries | A bare string still works and uses its path as its name. |
| Colour photos | Etsy's per-colour image is the first entry for that colour with no layers; if every entry for the colour has layers, the first one. |

## Canvas images

Added 2026-12-18. A gallery image that is not a mockup: a blank white 2048×2048 square that only
its layers draw on, such as a card showing several buyers' pets with their proofs.

| Decision | Choice |
|---|---|
| Entry | `{id: canvas, canvas: square, layers: ./layers/canvas.yaml}`. Ids are `canvas`, `canvas-2`…; `square` is the only shape. No template, colour or sample. |
| Adding | **Add canvas image** in the Images tab's Add media panel puts a blank canvas at the end of the gallery; **Edit image** opens it in the image editor like a mockup. |
| Background | Opaque white. The seller covers it with a shape layer for another colour. |
| Colours | A canvas belongs to no colour: unticking a colour never removes it, and it is never a colour's Etsy photo. |
| Unticking a colour | Still removes that colour's mockups with their layer files, but the Variants tab first asks to confirm, naming each image with layers it would delete. |
| Samples | It prints no sample of its own. On a custom listing its layers show proofs through `listing.samples.*` references or picture layers. Its layer context has no `image.colour`. |
| Blocking | A canvas with no layers blocks deploying: "Image N is a blank canvas. Open it in the image editor and add layers, or remove it." |
| Rendering | Its layers are drawn over the blank canvas (`CanvasBase` in the render stage, cached as `.cache/canvases/square.png`). `GET /api/listings/{name}/canvas-preview?entry=…` serves it; `layers=0` is the blank canvas the image editor draws over. |
| Listing templates | Not offered: a listing made from a template starts without canvases. |

## Rendering

- The editor draws layers live in the browser with Konva. Deploy-time renders draw the **same
  description** of the layers in Node with Konva and `@napi-rs/canvas` (Skia), which matched Chrome on
  every scene in the spike (README of the prototype, *Node backend comparison*).
- `etsy-listings setup` downloads a **pinned Node** for the renderer; the renderer's own packages are
  installed with it. Renders refuse with a clear message if the renderer isn't installed.
- A layered image re-renders when anything it shows changes: the base mockup, the layer file, a
  component it uses, a picture, a font file, a field or reference value.
- Untouched listings must not re-render or re-upload because of this feature.

## Out of scope for v1

- Layers on plain file entries, on listing templates and on order proof mockups. (Canvas images,
  *above*, are the one gallery image besides mockups that takes layers.)
- Sharing one layer file between images.
- Canvas editing on the phone.
- Listing-only (non-shared) components.
- Export to PNG from the editor.

## Migration and rollout

ADR-0073 retired one-off migration commands, so the migration is a script in `scripts/`, deleted once
the workspaces are migrated.

1. **The stack merges.**
2. **Deploy**, with the seller's OK: stop the service, back up, run the script and
   `scripts/cut_out_proofs.py` on the live and sim workspaces, install the layer renderer, restart (*Guide for the seller*,
   below). The script:
   1. gives every mockup entry an id, and renames each lockfile's Etsy image refs from
      `template:colour` to that id, so nothing is re-uploaded;
   2. seeds `graphic-components/` with the seed components it lacks;
   3. in `custom-metal-guitar-pet`, replaces the three hand-made entries with mockup entries carrying
      a Polaroid copy (technical-design.md, *Migration script*), and leaves the old files in
      `./gallery/` unreferenced.
3. **A follow-up PR deletes the script.**

### Guide for the seller

Run everything in one Windows PowerShell window, in the main checkout, after the stack has merged and
before the script is deleted. Stop at any step whose output isn't what this guide says: until step 9
nothing on Etsy has changed.

1. **Note the version you are on, and stop the app.**

   ```powershell
   $workspace = "C:\Users\Admin\naturally-inked-studio-workspace"
   cd C:\cygwin64\home\Admin\code\etsy-listing-automation
   $before = git rev-parse HEAD; $before
   sc.exe stop etsy-listings-server
   (Get-Service etsy-listings-server).WaitForStatus('Stopped', '00:01:00')
   ```

   You see the version, then `STOP_PENDING`. The last line returns with no message once the app has
   stopped. *Undo:* `sc.exe start etsy-listings-server`.

2. **Back up.**

   ```powershell
   uv run etsy-listings backup run --root $workspace
   ```

   It ends with `Backed up … as snapshot <id>.` Write the id down; the undo below needs it. Don't go on
   without that line.

3. **Get the new version.**

   ```powershell
   git pull --ff-only
   uv run --no-project python scripts\setup_worktree.py
   uv run --no-project python scripts\frontend_gate.py build
   ```

   The second command installs the new packages, the third builds the app and the layer renderer. Both
   end without an error. *Undo:* see *Going back* below.

4. **See what the migration would do.**

   ```powershell
   uv run python scripts\migrate_layer_editor.py $workspace --dry-run
   ```

   Every line starts with `[dry run]` and nothing is written. Each listing with mockups says
   `adding gallery ids`, graphic components says `adding name-tag, polaroid, …`. The last three
   lines are the hand-made pictures of `custom-metal-guitar-pet`, each with the image number it has in
   the gallery today and the mockup it becomes:

   - the mustard shirt, `tank-mustard-with-photo.png`;
   - the ivory shirt, `taco-ivory-with-photo.png`;
   - the butter shirt, `salem-butter-with-photo.png`.

   Note the three image numbers for steps 8 and 9. A line saying `left alone` gives the reason, and that
   image will stay as it is.

5. **Run the migration.**

   ```powershell
   uv run python scripts\migrate_layer_editor.py $workspace
   ```

   You see the same lines without `[dry run]`. Running it again is safe: every line then says the work
   is already done.

6. **Cut out the saved proofs.**

   ```powershell
   uv run python scripts\cut_out_proofs.py $workspace
   ```

   Each proof now has one picture, upscaled and without its magenta background, and this gives the
   proofs you already have the same. It takes about half a minute each, around 15 minutes in all,
   and needs the graphics card. Every line ends with `cut out`. If one says `left alone`, it gives
   the reason; run the command again, and it skips the ones already done.

7. **Install the layer renderer.**

   ```powershell
   uv run python scripts\install_layer_renderer.py $env:USERPROFILE
   ```

   It downloads for a minute or so, asks nothing, and ends by printing your user folder,
   `C:\Users\Admin`. The renderer is then in `.etsy-listings\` there, where the app looks for it. If it
   ends with `Could not install the layer renderer: …` instead, run it again; images with layers can't
   be deployed without it. *Undo:* none needed, since the old version ignores it.

8. **Start the app and review the three images.**

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\restart_server.ps1
   ```

   It prints `etsy-listings-server is back up on port 8000`. Open `custom-metal-guitar-pet`, **Images**,
   and look at the mustard, ivory and butter images at the numbers from step 4: each shows its shirt, with
   the pet's photo on a tilted card captioned "your photo". The drawings of Tank, Taco and Salem on the
   shirts are not the ones in the old pictures. That is intended: their proofs were made again since,
   and the new images show the current ones. **Edit** on a tile moves or changes the card. *Undo for one image:* in
   `listings\custom-metal-guitar-pet\listing.yaml`, replace that image's whole entry under `media:`
   with its old line, for example `- ./gallery/tank-mustard-with-photo.png`. The old pictures are
   still in `gallery\`.

9. **Deploy `custom-metal-guitar-pet`.** Press **Deploy changes** and read the review. It shows three new
   images, at the numbers from step 4, and the three old ones removed. Apply it. Other listings show no image
   changes from the migration. To undo one image after deploying, use step 8's undo and deploy again.

The simulator's workspace is a copy. Stop the simulator and run steps 4 to 6 with `$workspace` set to
its folder, or start it once with `--reset` to copy the migrated workspace afresh.

**Going back to the old version** undoes everything up to step 8, including anything edited in the app
since the backup. In the same window, with the id from step 2 in place of `<id>`:

```powershell
sc.exe stop etsy-listings-server
(Get-Service etsy-listings-server).WaitForStatus('Stopped', '00:01:00')
uv run etsy-listings backup restore <id> "$workspace-restored" --root $workspace
Rename-Item $workspace "$(Split-Path $workspace -Leaf)-migrated"
Rename-Item "$workspace-restored" (Split-Path $workspace -Leaf)
git switch --detach $before
uv run --no-project python scripts\setup_worktree.py
powershell -ExecutionPolicy Bypass -File scripts\restart_server.ps1
```

The migrated workspace stays beside it under `-migrated`. `git switch main` returns the checkout to the
new version later.
