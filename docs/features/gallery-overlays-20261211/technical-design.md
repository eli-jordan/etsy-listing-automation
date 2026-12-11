# Gallery overlays technical design

Status: agreed 2026-12-11. The [spec](spec.md) owns what the feature does, and
[interactions.md](interactions.md) owns the UI. This document says how it's built and where. File
paths are relative to `src/etsy_listings/` unless they start with `src/ui/`, `scripts/` or `tests/`.

**Principle:** extend the seams that exist and add as little as possible. Each rule below lives in
one function, and both the server and the UI call it rather than copy it. Code this feature makes
dead is deleted in the PR that makes it dead.

## Media entries

`core/config/media.py`:

- `TemplateMediaEntry.id: str`, required, with the slug pattern `^[a-z0-9][a-z0-9-]*$`.
- `TemplateMediaEntry.overlays: list[Overlay]`, which defaults to empty and is left out of the
  YAML when empty, the same way `sample` is.
- `FileMediaEntry{ref: str, id: str}` for the object form. `MediaEntry` becomes
  `TemplateMediaEntry | FileMediaEntry | str`. Add one helper, `entry_ref(entry) -> str | None`,
  for the file path; callers that handle `str` today go through it rather than gaining a second
  branch.
- `new_entry_id(media, template, colour) -> str`: slugifies `template-colour` (or `template` when
  there's no colour), then adds `-2`, `-3` and so on until no other id in `media` has it. This is
  the only place ids are made.
- `chosen_sample` is deleted. Every caller now has the entry in hand (*Render*).

**Assigning ids.** `ListingDocuments` (`core/workspace/listing_documents.py`) is where every
`listing.yaml` writer ends up: `create`, `write` and `edit`. Before validating, it calls
`with_entry_ids(document)`, which gives each mockup entry without an id one from `new_entry_id`.
So the editor's PATCH, batch creation, `etsy-listings new`, listing creation from a listing template
and the migration script all get ids without each having to remember. The UI never makes ids. An
entry it adds comes back with one in the saved listing. Listing templates keep their media without
ids; check that their own validation doesn't require them.

## Overlays

New package `core/overlays/`:

- `model.py`:
  - `Corner = Literal["bottom-right", "top-right", "bottom-left", "top-left"]`;
  - `Fit = Literal["fill", "whole"]`;
  - `OverlayImage`: exactly one of `sample_photo: str`, `sample_proof: SampleChoice` or
    `ref: str`;
  - `Polaroid{type: Literal["polaroid"], image, corner = "bottom-right", caption = "", fit:
    Fit | None = None}`;
  - `Overlay = Annotated[Polaroid, Field(discriminator="type")]`. Union more types in when they
    exist.
- `polaroid.py`: `draw(scene: Image, image: Image, overlay: Polaroid) -> Image`. It's pure and
  deterministic and is the only code that knows what the card looks like. All sizes are
  fractions of the scene's width, taken from the hand-made images. The photo goes through EXIF
  transpose, then `ImageOps.fit` for Fill or `ImageOps.contain` on the card colour for Whole. When
  `fit` is `None` it means Whole for a `sample_proof` and Fill otherwise. The font loads through
  `importlib.resources`.
- `fonts/GochiHand-Regular.ttf` and `fonts/OFL.txt`, shipped as package data (check that the
  wheel includes them), with a third-party notice in the README.
- `__init__.py`: `apply_overlays(scene, overlays, images) -> Image`, which folds `draw` over the
  list in order. `OVERLAY_REVISION = 1` goes into every overlay hash, so changing the look
  re-renders on purpose.

Don't build a registry framework, plugin loading or a generic form builder. "Built into the app,
in code" means the discriminated union, plus a `match` in `apply_overlays`. The editor's Polaroid
form is written by hand.

**Resolving an overlay's image.** `resolve_overlay_image(workspace, listing, image) -> (Path, hash)
| Blocked` lives beside the sample helpers in `core/orders/samples.py`, or in
`core/overlays/images.py` if that reads better. It resolves:

- a sample photo to `samples/<id>/<answers[photo question id]>`;
- a proof through the existing proof path, the plain proof and not `printed_proof`'s key-colour
  cut;
- a ref through `Workspace.resolve_ref`.

Each failure is a `Blocked` with the spec's wording. The render stage, the preview route and
validation all call this one function.

## Render

`core/engine/stages/render.py`:

- **Scene identity includes the sample.** A custom listing's scene is
  `(template, colour, sample)`. The key becomes `template/colour/<sample id>-<proof>` for an entry
  with a sample and stays as today otherwise, so stock lockfiles keep their keys and don't
  re-render. `_referenced_scenes` yields `(template, colour, sample)` from the entries, deduped.
  `_SampleProofs` takes the sample from there, and `chosen_sample` goes. This fixes today's
  collision. Custom listings re-render once, because their keys change. `recipe()` keeps its shape:
  the sample is already in `design_hash`.
- **Overlay pass.** For each distinct `(scene key, overlays)` with at least one overlay, an
  `OverlayWork{key, scene, overlays, images: tuple[(Path, hash)], output}`.
  - Its hash is `canonical_hash({scene_hash, overlays as JSON, image hashes, OVERLAY_REVISION})`.
  - Its key and output file are named from the first 12 hex characters of that hash, beside the
    scene's render. A `Workspace` accessor builds the name, as `render_file` does.
  - Preview and apply compose from the scene's preview file or written render, with
    `apply_overlays`.
  - It goes into `_input_hash`, `snapshot`, `preview` and `apply` exactly as scene works do.
    Extend those loops rather than adding parallel ones, and keep `RenderDesired.works` for scenes
    beside a new `overlays` tuple.
  - When the photo, the proof or the base scene changes, the hash changes, so the image goes
    stale. Nothing else needs to invalidate it.
- **One answer to "which file is this entry?":** `entry_image(desired, entry) -> Path`, the overlay
  output when the entry has overlays and the scene render otherwise. Etsy media uploads that file.

## Etsy media and colour photos

- `manifest_ref(entry)` returns `entry.id` for mockup entries and object-form file entries, and the
  path for a bare string. Changing an entry's sample or overlays changes its file's content hash
  under the same ref, which today's code already handles by replacing the image in the same slot.
- `etsy_media._manifest_entry` uploads `entry_image(...)`.
- `swatch_refs` picks, per colour, the first entry on the swatch template with no overlays,
  falling back to the first one.
- **Template rename:** refs no longer contain template names, so `renamed_media_refs`
  (`core/engine/stages/etsy_media.py`) and the lockfile half of template rename
  (`core/engine/template_refs.py`, `follow_template_rename_locked`) stop being needed for image
  refs. Delete what's left dead, along with its tests, after checking that video refs don't depend
  on it (`etsy_videos.py` uses `manifest_ref` for image refs).

## Preview

Reuse `GET /api/listings/{name}/scene-preview` (`server/api/listings.py`) and its check route. Don't
add a new endpoint. They gain one optional query parameter, `entry`: the JSON of a mockup entry's
`sample` and `overlays`.

- Without it, behaviour is unchanged. The Variants stage keeps working.
- With it, `_scene_layers` uses the entry's sample instead of the listing's choice
  (`listing_scenes(...).artwork` takes the sample as an argument and stops looking it up). After
  the picture is made, `apply_overlays` runs with images from `resolve_overlay_image`. The
  composite is cached in `PREVIEW_IMAGES` under the base picture's identity plus the overlay hash,
  and the ETag follows it.
- A `Blocked` image answers 422 with its message.

The tile and the dialog both build this URL from the entry, so the URL changes when the content
changes. The editor's per-scene sample signatures (`sceneKey`, `samples` by scene key in
`media.ts` and `gallerySamples.ts`) become dead and are deleted. Only the existing `version`
signature stays, so a replaced photo or proof file is fetched again: fold the sample's `saved_at`
into it.

## Validation

`core/config/listing_validation.py`, beside `_sample_issue`: for each mockup entry, a block issue
for every overlay whose `resolve_overlay_image` is `Blocked`. It names the gallery position:
"Image 5: …". Delete `check_gallery_samples`'s per-`(template, colour)` lookups that the per-entry
sample replaces. Overlays on a stock listing can't use sample sources; a parse-time validator on
the listing refuses them.

## Uploads to common-media

`POST /api/common-media` (`server/api/media_files.py`) takes an `UploadFile` and an optional
`overwrite: bool = false`. It reuses the extension checks in `media.py` and the atomic write the
design upload already uses (`upload_listing_design` in `server/api/listings.py`).

- A taken name answers 409 with `{name, suggestion: "<stem>-2<ext>", used_by: int}`. `used_by`
  counts listings whose media or overlays reference the file. Count with the existing listing
  iteration, and add no index.
- `overwrite=true` replaces the file.
- After any HTTP change, export OpenAPI and regenerate `src/ui/src/api/schema.ts`.

## Editor

`src/ui/src/pages/editor/`:

- **`mediaEdits.ts`:**
  - `toggleEntry` splits into `addEntry(detail, template, colour)` and
    `removeEntryAt(detail, index)` (or reuses `removeAt`);
  - `entriesFor(media, template, colour)` serves the chip count and the remove list;
  - `replaceEntryAt(detail, index, entry)` is what Save sends.

  These are all pure patch builders, as today. `isInMedia` keeps its meaning.
- **The chip menu and remove list** (interactions, *The gallery strip*): a small component beside
  the template list (`LocatorTemplate.tsx` / `MediaLocator.tsx`), built on `Menu`/`MenuItem`.
- **Tiles** (`MediaReel.tsx`): **Edit** replaces `SamplePicker`, and the overlay badge is added.
  `SamplePicker.tsx` and `chooseSample` are deleted; the dialog's Mockup layer takes their place.
- **`EditImageDialog.tsx`**, with its parts (`OverlayLayers`, `PolaroidForm`, `ImagePicker`,
  `UploadClash`) copied from the board as interactions directs. It holds a draft entry in local
  state, previews through the scene-preview URL with `entry`, and on Save sends
  `replaceEntryAt`. The image picker reads the sample photos and proofs the editor already loads
  for `SamplePicker`, the media list from `/api/common-media` plus the listing's own files, and
  uploads with the new route.
- The listing's issue banner needs no change. The new issues come through the existing issues
  list.

## Migration script

`scripts/migrate_media_ids.py <workspace>`: a script, not a CLI command, deleted after use.

1. For each listing, give every mockup entry without an id one, through `ListingDocuments.edit`,
   which assigns ids itself.
2. In the lockfile, rename each `template:colour` (or `template`) image ref to the id of the first
   entry with that template and colour, in `AppliedEtsyMedia.manifest`, `variation_images` and
   `lock.remote`'s image id map.
3. Print a line per listing, and do nothing in `--dry-run`.

It is idempotent: a second run changes nothing. It's tested against a fixture workspace with:

- a stock listing;
- a custom listing;
- two entries on the same template and colour, where the second gets a new id and uploads on the
  next deploy;
- a swatch template.
