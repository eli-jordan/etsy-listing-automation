# Gallery overlays implementation plan

Written 2026-12-11 from the [spec](spec.md), the [technical design](technical-design.md) and the
[interactions document](interactions.md). Status: ready to implement with the `implement-stack`
skill. This plan owns the delivery sequence:

- **spec.md** owns what the feature does;
- **technical-design.md** owns how it is built;
- **interactions.md** owns UI behaviour.

Cite their sections rather than restating them.

The clickable source is the marver board **Gallery overlays**
([`src/ui/design/scenes/gallery-overlays/`](../../../src/ui/design/scenes/gallery-overlays/)). Run
`npx marver dev` from `src/ui`, select the board and press **P**. The interactions document's *What
to copy and what not to* section says which parts are the design and which are stand-ins.

## The goal behind every PR

**Write the least code that gets the outcome reliably.** Extend the seams that exist (the
`ListingDocuments` write path, the render stage's work loops, the scene-preview route, the editor's
pure patch builders, the app's `Dialog`, `Menu`, `Tabs` and `Segmented`) before adding new ones.

- Each rule lives in one function.
- Code made dead is deleted in the same PR.
- Nothing speculative: no registries, plugin points, generic form builders or settings knobs the
  spec doesn't ask for.

G5 turns this into an exit condition for every PR.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at **medium** effort, whatever the PR's difficulty. Fall back down the implement-stack skill's table only when Claude has no headroom. |
| P1 | Identity first, then rendering, then the editor. PR 1 gives entries ids, PR 2 makes each entry its own image, PR 3 draws overlays, and PRs 4 and 5 are the editor. |
| P2 | The stack base (PR 0) holds these four documents and the board. |
| P3 | Nothing touches the live or sim workspace during the stack. The migration runs at deploy, after the stack merges, with the seller's OK (spec, *Migration and rollout*). Local runs use `env -u ETSY_LISTINGS_ROOT` and a throwaway workspace. |
| P4 | Stock listings must not re-render. A test in PR 2 pins that an existing stock listing's `input_hash` and scene keys are unchanged. Custom listings re-render once, which is expected. |
| P5 | The GitHub e2e workflow (G4) runs once, on the top of the stack, as the seller prefers. If it fails, bisect down the stack. |
| P6 | Renders must be byte-identical on Windows and ubuntu. The font is bundled, and PR 3's goldens pin the overlay's bytes on both. |

## Delivery sequence

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: docs and board | — |
| 1 | Entry ids and the migration script | hard |
| 2 | Each entry is its own image | hard |
| 3 | Overlays: the Polaroid, render and preview | hard |
| 4 | Gallery strip: chip menu and the edit dialog's mockup layer | standard |
| 5 | Polaroid layers, the image picker and uploads | standard |

**Size:** aim for under about 1,000 changed lines per PR, not counting tests, the regenerated
OpenAPI and client files, and binary assets. Production code should be well under half of that. A PR
that can't fit is split at a seam the orchestrator agrees, never mid-feature.

**After the stack** (not delegate work):

1. merge;
2. deploy and migrate (spec, *Migration and rollout*);
3. a follow-up PR deletes `scripts/migrate_media_ids.py`;
4. the seller moves `custom-metal-guitar-pet` onto Polaroids in the editor.

### PR 0 — Stack base: docs and board

Not implemented by a delegate. The orchestrator commits it on a branch from `main` and opens its PR.

Scope:

- these four documents, and a *Gallery overlays* row in `docs/README.md`'s features table;
- `src/ui/design/`: the `gallery-overlays` scene and its versions `-v1` and `-v2`, the
  `gallery-overlays` board, the `archive` board entries, `assets/gallery-overlays/` and
  `manifest.json`.

Exit when: the PR is open, G1 and G3 pass, and the board opens with the frames that
interactions.md lists.

### PR 1 — Entry ids and the migration script

Technical design: *Media entries*, *Etsy media and colour photos* (refs only), *Migration script*.
Spec: *Each gallery entry is its own image*.

Scope:

- `TemplateMediaEntry.id` (required), `FileMediaEntry`, `entry_ref` and `new_entry_id` in
  `core/config/media.py`.
- `with_entry_ids` in `ListingDocuments`, the one place ids are assigned.
- `manifest_ref` returns the id.
- Delete `renamed_media_refs` and the image half of template rename's lockfile follow.
- `scripts/migrate_media_ids.py`.
- Update test fixtures and `scripts/generate_test_assets.py` output so every mockup entry has an
  id.
- The UI's `MediaEntry` type and `mediaEdits.ts` carry `id` through unchanged.

Exit when:

- Tests cover:
  - parsing and serialising both entry forms, with a bare string still accepted;
  - `new_entry_id` making plain, suffixed and colourless ids;
  - each writer (`create`, `write`, `edit`, batch creation, `etsy-listings new`, listing from a
    listing template) producing ids, through the one `ListingDocuments` path;
  - an existing id never changing on edit;
  - a document with a mockup entry and no id failing validation when read;
  - `manifest_ref` for each entry form;
  - a template rename leaving the lockfile's image refs alone.
- The migration script's test (technical design, *Migration script*) covers:
  - every mockup entry getting an id;
  - lockfile refs being renamed so a following deploy plan uploads nothing for unchanged images;
  - the duplicate entry getting a new id;
  - `--dry-run` writing nothing;
  - a second run being a no-op.
- G1, G3 and G5 pass.

### PR 2 — Each entry is its own image

Technical design: *Render* (scene identity, `entry_image`), *Etsy media and colour photos*,
*Preview* (the `entry` parameter, sample only), *Validation* (per-entry sample).

Scope:

- The scene key includes the sample, and `_referenced_scenes` yields
  `(template, colour, sample)`.
- `_SampleProofs` takes the entry's sample, and `chosen_sample` is deleted.
- `entry_image`, used by `etsy_media._manifest_entry`.
- `swatch_refs` follows the colour photo rule.
- Scene-preview's `entry` parameter, carrying the sample only for now. `listing_scenes(...)`
  takes the sample.
- Per-entry sample validation, with the issue naming the gallery position.
- Editor: tiles build their preview URL from the entry, and `sceneKey`-keyed sample signatures are
  deleted.
- Export OpenAPI and regenerate the client.

Exit when:

- Tests cover:
  - two entries on one template and colour with different samples producing two renders and two
    uploads;
  - two identical entries sharing one render;
  - changing one entry's sample replacing only that Etsy image, in place;
  - the colour photo rule, including the case where every entry for a colour is overlaid (fake
    an overlaid entry by setting `overlays` in the fixture; no drawing yet);
  - **P4**: an unchanged stock listing's scene keys and `input_hash` matching what `main`
    produces;
  - scene-preview with `entry` showing that entry's sample and without it behaving as before;
  - the validation issue's wording.
- Vitest covers the tile URL changing with the entry's sample.
- G1, G2, G3 and G5 pass.

### PR 3 — Overlays: the Polaroid, render and preview

Technical design: *Overlays*, *Render* (overlay pass), *Preview* (overlays), *Validation*
(overlays). Spec: *Overlays*, *When an image can't be made*.

Scope:

- `core/overlays/`: the model, `polaroid.draw`, `apply_overlays`, `OVERLAY_REVISION`, and the
  bundled font with its licence. Add it to the package data and the README's third-party
  section.
- `resolve_overlay_image`.
- `OverlayWork` in the render stage, and `entry_image` returning its output.
- Scene-preview's `entry` carries overlays.
- Overlay validation issues, and the parse-time refusal of sample sources on stock listings.
- A synthetic pet photo in `scripts/generate_test_assets.py`.

Exit when:

- Unit tests cover:
  - the card landing in each corner with that corner's tilt;
  - scaling with scene width (1024 and 2048);
  - Fill vs Whole, and the default by source;
  - an empty caption drawing no text;
  - paint order with two overlays in one corner;
  - deterministic bytes over two runs.
- A golden per corner on a synthetic 2048 scene and photo passes on Windows and ubuntu CI (P6).
- Render stage tests cover:
  - an overlaid entry planning and applying an extra output;
  - a new photo making only the overlay stale;
  - a new proof making both the scene and the overlay stale;
  - a changed caption or corner making a new output;
  - a listing without overlays keeping the same `input_hash` it had in PR 2.
- An Etsy media test shows an overlaid entry uploading the overlay output, with a changed overlay
  replacing the image in place.
- Server tests show scene-preview with overlays differing from the plain picture, honouring the
  ETag, and answering 422 for a removed sample's photo.
- Validation tests cover each broken source (removed sample, no photo, deleted proof, missing
  file) and the stock-listing refusal.
- G1, G3 and G5 pass.

### PR 4 — Gallery strip: chip menu and the edit dialog's mockup layer

Interactions: *The gallery strip*, *The edit dialog* (shell, Mockup layer, footer). Technical
design: *Editor*.

Scope:

- `addEntry`, `entriesFor` and `replaceEntryAt` in `mediaEdits.ts`, with `toggleEntry` removed.
- The chip menu, the remove list and the chip count.
- Tiles get **Edit** and the overlay badge. `SamplePicker.tsx` and `chooseSample` are deleted.
- `EditImageDialog` with the layer list, preview and properties panes:
  - only the Mockup layer works (sample choice);
  - **+ Add** is present but its Polaroid item stays disabled until PR 5;
  - Save sends `replaceEntryAt`.

Exit when:

- Vitest covers:
  - an unselected chip adding;
  - a selected chip opening the menu;
  - Add another, and its 20-image disabled state;
  - Remove with one image, and the list with several;
  - the count;
  - Edit opening the dialog on that entry;
  - Cancel and Escape discarding;
  - Save disabled until changed, then sending the patch with the id kept.
- A browser test adds a second image in one colour from the chip menu, changes its sample in the
  dialog, saves, and the saved `listing.yaml` holds two entries with different ids and samples.
- Screenshots of `strip`, `chip-menu`, `chip-remove` and `edit` (Mockup layer) sit beside the
  board's frames in the PR body.
- G1, G2, G3 and G5 pass.

### PR 5 — Polaroid layers, the image picker and uploads

Interactions: *The edit dialog* (Polaroid), *The image picker*, *Two overlays*, *A broken
overlay*. Technical design: *Uploads to common-media*, *Editor*.

Scope:

- Polaroid layers: add, select, move up and down, remove, and `PolaroidForm` (image, caption,
  corner with the shared-corner hint, fit).
- The image picker with its four tabs, and the stock-listing variant.
- `POST /api/common-media` with the 409 clash and `overwrite`, plus the clash dialog. Export
  OpenAPI and regenerate the client.
- The broken-overlay state in the layer row and the form.
- `docs/architecture.md`: the render stage section gains overlay works. `src/ui/AGENTS.md` gains
  one bullet if the editor's conventions need it.

Exit when:

- Vitest covers:
  - adding a Polaroid with the sample photo as its default image, or no image on a stock listing
    or when the sample has no photo;
  - Save disabled while a Polaroid has no image;
  - move up and down changing paint order;
  - the shared-corner hint;
  - picking a proof setting Whole and anything else setting Fill;
  - the picker's tabs on custom and stock listings;
  - the clash dialog's three actions;
  - the broken state's row text and fixes.
- Server tests cover the upload (new name, clash answering 409 with the suggestion and
  `used_by`, overwrite, refused extension).
- A browser test adds a Polaroid with a sample photo, sets a caption and corner, saves, and checks
  that the saved `listing.yaml` holds the overlay and that the tile's decoded PNG differs from the
  plain mockup's.
- Screenshots of `edit` (Polaroid selected), `edit-same-corner`, `image-picker`, `upload-clash`, `two-overlays`,
  `stock-picker` and `photo-removed` sit beside the board's frames in the PR body.
- G1, G2, G3, G4 (P5) and G5 pass.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes, with `PYTEST_XDIST_AUTO_NUM_WORKERS=4` and `env -u ETSY_LISTINGS_ROOT`, after checking that no other full suite is running. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui`. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Only PR 5 (P5). |
| G5 | **Simplicity, modularity and reuse.** All of the checks below hold, and the PR description has a **Simplicity** section answering each one. |

**The G5 checks:**

1. **Minimal.** Production lines added and removed are reported (`git diff --shortstat` limited
   to `src/` without tests or generated files). Every new function, class, file, parameter or
   option is needed by a success condition in this plan. Nothing exists "for later", apart from
   what the spec names (overlays as a list, the discriminated union).
2. **One home per rule.** Each of these is defined once and called everywhere else, never
   re-implemented in Python or TypeScript:
   - id making (`new_entry_id`) and assigning (`ListingDocuments`);
   - which file an entry is (`entry_image`);
   - resolving an overlay's image (`resolve_overlay_image`);
   - drawing (`apply_overlays`);
   - the overlay hash;
   - the editor's patch builders.

   Searching the diff for a second copy finds none.
3. **Reuse before adding.** New code extends the existing seams named in *The goal behind every
   PR*. It uses the app's UI primitives, HTTP helpers, upload checks and test helpers rather than
   new ones. It adds no new runtime dependency (the font file is an asset). Any new abstraction is
   named in the PR description, with the duplication or complexity it removes.
4. **Deep modules.** Each new module has a small interface that hides a real amount of work (for
   example, `core/overlays` exposes the model, `apply_overlays` and `OVERLAY_REVISION`). Callers
   don't reach into its internals, and tests go through the public interface (the `tdd` skill).
   Use the `codebase-design` skill's vocabulary when describing it.
5. **Dead code deleted.** Everything this PR makes unused is removed in this PR, along with its
   tests and docs. The PR description lists each deletion. The list the technical design expects:
   - `chosen_sample`;
   - `renamed_media_refs` and the lockfile image half of template rename;
   - `toggleEntry`;
   - `SamplePicker.tsx` and `chooseSample`;
   - the `sceneKey` sample signatures;
   - the per-`(template, colour)` sample lookups in validation.
6. **Independent review.** The finisher runs the `code-review-skill`
   (`.claude/skills/code-review-skill/SKILL.md`) against the PR's base, then fixes or answers
   every Standards finding in the PR description. The reviewer is also asked: "What in this diff
   could be deleted or merged with existing code without losing a success condition?" Each answer
   is either acted on or rejected with a reason.

## Follow-ups

- Delete `scripts/migrate_media_ids.py` once both workspaces are migrated.
- Overlays on file entries, listing templates and order proof mockups (spec, *Not in v1*).
