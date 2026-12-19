# Phone listing editor — implementation plan

Written 2026-12-19 from the [specification](spec.md) and the [interactions
document](interactions.md). Status: delivered as a PR stack, awaiting review.
This plan owns the delivery sequence. The spec owns requirements and the interactions document owns screen
behaviour, so this plan cites their sections rather than restating them.

The clickable source is the `listing-editor-phone` scene on the local branch
`prototype/listing-editor-phone`, round 7. Read its files with `git show`
(spec, *Sources*). Its frames' screenshots are in [`screenshots/`](screenshots/).

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at medium effort. At most three delegates build at once, because the machine has 20 GB of RAM and is already swapping. A recurring resource check holds launches when memory, swap or CPU run hot. |
| P1 | **Phone only.** Every change sits behind `useIsPhone()` or the `phone:` variants. Desktop markup, behaviour and the style snapshot stay identical. |
| P2 | **One editor, a phone layout.** `ListingEditorShell` keeps owning the listing's state, autosave, issues, AI Mode and the image editor. On a phone it renders the sections page instead of the design strip, the tab strip and the pager. Each section mounts the same tab component the desktop does (spec C3), and phone differences live in those components' phone branches. |
| P3 | **A section is an address.** `/listings/:name/<section>` (and the same under `/listing-templates/:name/`), where `<section>` is `design`, `variants`, `pricing`, `images`, `details`, `customisation` or `messages`. Back, reload and a shared link all work, and a two-segment path already hides the shell's tab bar. On a desktop, a section address shows the listing with that tab chosen, and `design` shows the listing. `/listings/:name/deploy` and `/listings/:name/images/:entryId` keep their meanings. |
| P4 | **Hero.** `GlassDetail`'s hero holds the gallery. The sideways swipe is `usePager` over the gallery's items (one picture on screen at a time), and a tap opens the `Lightbox`. No new viewer and no gesture code in the page (spec C2, C4). |
| P5 | **Pinned buttons.** Back is `BackLink pinned`. On the right, a row of round glass icon buttons sits next to `HeadMore`'s ⋯: Mark reviewed (`ReviewButton`) and Deploy (`DeployControl`'s states drawn as icons, with the same flush-then-navigate). A listing template's row has Start batch instead (PR 8). |
| P6 | **Image page.** On a phone, `/listings/:name/images/:entryId` opens the image page in place of today's Values sheet (`useImageEditorRoute`'s phone branch). The page also opens for gallery items without an entry id (plain files and the video), by gallery position (PR 2 settles the address). The Values sheet's content becomes the page's Layers card, so the sheet is retired on a phone and no second layers editor exists. |
| P7 | **Handle drag** is a new gesture module, `src/phone/useReorder.ts`, with its own tests over `src/test/touch.ts`. It moves rows by transform through refs (no React state during a move), scrolls at the edges, settles in 160 ms, then calls `onCommit(from, to)`, and honours reduced motion. The list commits through `mediaEdits.reorder`, and `canReorder` decides refusals. |
| P8 | **Lightbox `onEdit`.** `Lightbox` takes an optional `onEdit(index)` and an optional `editable(item)`. The listing page passes them on phones only. Returning from the image page re-opens the Lightbox on the edited item's new index, found by its id. |
| P9 | **Swatches** stay a property of the mockup template, set with `mediaEdits.toggleSwatchSource` from the image page's Mockup template card. The images list only shows the chip and one line. |
| P10 | **Related listings** on a phone show the existing market snapshot (`market/useMarketPanel`). Adding a competitor's tag goes through the tags field's existing update. *Your shop* links are not built (spec O1). |
| P11 | **Stack shape.** PR 1 goes first. PRs 2, 5, 6, 7 and 8 build in parallel from PR 1's tip, at most three at once (P0). PRs 3 and 4 build from PR 2's tip. Each build is rebased by the orchestrator onto the current top of the chain when it reports, before it is frozen and pushed, so the stack ends linear. Its order is the order builds report, not the numbering. |
| P12 | **Local checks are light.** Builders and finishers run `poe lint`, the vitest files they touch (`--maxWorkers=2`), and the browser tests they add or touch. The full suite runs on GitHub CI. One full suite runs on the machine at a time (AGENTS rules). e2e runs once, on the top of the stack, dispatched by the orchestrator. |

## Delivery sequence

| PR | Title | Difficulty | Branch | Depends on |
|---|---|---|---|---|
| 0 | Stack base: docs and screenshots | — | `feat/phone-editor-0-docs` | `main` |
| 1 | Phone listing page: hero and sections | hard | `feat/phone-editor-1-sections` | 0 |
| 2 | Listing images: handle list and image page | hard | `feat/phone-editor-2-images` | 1 |
| 3 | Image page: sample and layers | standard | `feat/phone-editor-3-image-layers` | 2 |
| 4 | Edit from the slideshow | standard | `feat/phone-editor-4-slideshow-edit` | 2 |
| 5 | Variants: colour slideshow | standard | `feat/phone-editor-5-variants` | 1 |
| 6 | Design section | standard | `feat/phone-editor-6-design` | 1 |
| 7 | Listing details: AI summary and related listings | standard | `feat/phone-editor-7-details` | 1 |
| 8 | Listing templates on a phone | standard | `feat/phone-editor-8-templates` | 1 |

### As delivered

The stack landed in the order builds reported (P11), each PR based on the one
above it in this table:

| Order | PR | Plan PR | Size |
|---|---|---|---|
| 0 | #549 | 0, docs | +675 / −0 |
| 1 | #550 | 1, hero and sections | +1,722 / −471 |
| 2 | #551 | 5, Variants | +531 / −148 |
| 3 | #552 | 7, Listing details | +583 / −16 |
| 4 | #553 | 2, Listing images | +2,209 / −622 |
| 5 | #554 | 3, sample and layers | +1,345 / −776 |
| 6 | #555 | 6, Design section | +1,219 / −96 |
| 7 | #556 | 8, Listing templates | +611 / −90 |
| 8 | #557 | 4, Edit from the slideshow | +364 / −15 |

Deviations from the plan:

- PRs 1 and 2 are over the 1,500-line aim; most of the excess is tests.
- Finish commits that landed after a branch was frozen were carried up the
  stack with `--no-ff` merges, so the upper PRs contain merge commits.
- PR 1 and PR 6 each moved the swatch helpers into a file. PR 6's finish made
  PR 1's `editor/swatches.ts` the one home; `shirtColours.ts` keeps only the
  shades.
- A list card's ⋯ (PR 8) opens the same glass menu as the page's ⋯, placed
  under the button that opened it (`components/ui/menuPlace.ts`).
- *Your shop* links in Related listings are not built (spec O1).
- e2e ran once, on #557.

Size: aim for under about 1,500 changed lines per PR, not counting generated
files and lockfiles. A PR that can't fit splits at a seam the orchestrator
agrees, not mid-feature.

Every phone browser test uses the `phone_page` fixture and `swipe` from
`tests/support/mobile.py`. After a swipe, use `click()`, not `tap()`.

### PR 1 — Phone listing page: hero and sections

Spec: R1–R4, R11; C1, C3, C5. Interactions: *The listing page*. Frame
`listing`. Decisions P1–P5.

Scope:

- A phone layout for `ListingEditorShell`
  (`src/ui/src/pages/ListingEditorPage.tsx`). Its modules go under
  `src/ui/src/pages/editor/` (for example `phone/SectionsPage.tsx` and
  `phone/sections.ts`), not in the page file.
- **Hero** on `GlassDetail` from the listing's gallery, with `usePager`, dots,
  the "n/N" pill, and a tap opening the existing `Lightbox` (P4). A listing
  with no images shows `GlassDetail`'s short band.
- **Pinned buttons** (P5): Back, Mark reviewed, Deploy and ⋯. The phone's
  editor head, with its title, badges, save state and head alerts, moves into
  the sheet. The ⋯ actions are the ones `EditorHead` already passes as
  `more`.
- **Sections list** with summaries and issue counts (interactions table), "n
  of m sections ready", and the folded issues banner whose Fix opens the
  section.
- **Section screen** at the section's address (P3). It has a bar with a back
  control and the section's name, and mounts the tab component unchanged. The
  Design section mounts today's `ListingArtwork` (or `DesignSelect` for a
  template) unchanged. PR 6 lays it out for the phone.
- Remove the phone-only tab strip, `TabPanel` pager and `scrollUnderStrip`
  paths that nothing uses any more. Keep everything the desktop uses.
- Listing templates get the same page, with ⋯ and without Mark reviewed and
  Deploy. PR 8 adds Start batch.

Exit when:

- vitest (`onPhone()`) covers:
  - the hero's count;
  - a row per section for a stock listing and for a custom one;
  - each summary;
  - a row opening its section's address, and Back returning;
  - an issue's Fix opening its section;
  - Deploy flushing before it navigates, and not navigating when the flush
    fails;
  - Deploy's four states;
  - Mark reviewed toggling;
  - a template having no Deploy;
- desktop tests are unchanged and pass, and a desktop test proves a section
  address chooses that tab;
- a phone browser test opens a listing, swipes the hero, opens the Lightbox,
  opens every section and comes back, and opens Deploy;
- the desktop style snapshot is unchanged (`src/ui/AGENTS.md`, *Styling*,
  last item);
- screenshots at 390×844 sit next to frame `listing`, with differences listed;
- shared gates.

### PR 2 — Listing images: handle list and image page

Spec: R8 (all but Sample and Layers); C4. Interactions: *Listing images*,
*Image page* cards 1 and 4. Frames `images`, `image-page`. Decisions P6, P7,
P9.

Scope:

- `src/phone/useReorder.ts` (P7), with `useReorder.test.tsx` covering:
  - follow;
  - insertion index;
  - edge scroll;
  - settle then commit;
  - refused drop;
  - reduced motion;
  - a pinch-zoomed page leaving the finger alone.

  Add it to `src/ui/AGENTS.md`'s list of gesture modules.
- `ImagesTab`'s phone branch: the list with handles, the add-media entry, the
  swatch line and chips, and the issue markers. `MediaReel` stays the desktop's.
- **The image page** (P6): its address, the bar with stepping, the picture, and
  the cards *Place in the gallery* (earlier, later, Make thumbnail, Remove)
  and *Mockup template* (colour chips, Design position into the existing
  Position mode, and the swatch switch, P9).

Exit when:

- vitest covers:
  - the list order and its lines;
  - a handle drag committing `reorder` (through `src/test/touch.ts`);
  - a refused drop leaving the order;
  - a tap opening the image page;
  - each Place action's patch;
  - a colour chip adding and removing that colour;
  - the swatch switch's patch equal to `toggleSwatchSource`'s;
- a phone browser test drags image 7 to position 1, sees the video stay
  second, opens an image, makes it the thumbnail, and turns swatches on for a
  template;
- screenshots against `images` and `image-page`;
- shared gates.

### PR 3 — Image page: sample and layers

Spec: R8 (Sample, Layers). Interactions: *Image page* cards 2 and 3. Frame
`image-page`. Decision P6.

Scope:

- The Sample card (custom listings), from the desktop's sample choice
  (`SampleSelect` and `gallerySamples`).
- The Layers card, which takes over `ImageValuesSheet`'s content. Retire the
  phone Values sheet and its opening path in `useImageEditorRoute`.
- Tapping a layer on the photo selects it, and a drag moves it, committing
  x/y on release through the layers' existing save. If the layer model can't
  move a layer on the phone without new geometry work, ship select-only and
  say so in the PR.

Exit when:

- vitest covers choosing a sample and a proof, editing a value, and the Values
  sheet no longer opening on a phone;
- a phone browser test changes a layer value and sees it saved;
- shared gates.

### PR 4 — Edit from the slideshow

Spec: R5; C2. Interactions: *Slideshow and Edit*. Frame `slideshow-edit`.
Decision P8.

Scope:

- `Lightbox`'s `onEdit` and `editable`, with the Edit button in the phone's
  hint slot. With no `onEdit`, the desktop and the other callers are
  unchanged.
- The listing page opens the image page above the Lightbox. The page's back
  reads "Slideshow" and returns to the same item at its new index.

Exit when:

- `Lightbox.test.tsx` covers Edit present, absent for video, and absent
  without `onEdit`;
- a listing-page test covers Edit, then Make thumbnail, then back, landing on
  the same item at index 0;
- a phone browser test does the same round trip;
- shared gates.

### PR 5 — Variants: colour slideshow

Spec: R7. Interactions: *Variants*. Frame `listing` (Variants section; round
4's `variants` frame is in `listing-editor-phone-v4`).

Scope:

- `VariantsTab`'s phone branch: the slideshow of colour slides with a
  `Switch` on each, the On sale chips, and the existing garment, size and
  shade controls below.
- It replaces the phone's sticky preview and colour rows. The confirm before
  deleting images with layers stays.

Exit when:

- vitest covers:
  - one slide per colour;
  - the switch patching the colours;
  - On sale listing the enabled colours in order;
  - a chip going to its slide;
  - the layered-images confirm;
- a phone browser test turns a colour on by its slide;
- screenshots;
- shared gates.

### PR 6 — Design section

Spec: R6, and R10's design note. Interactions: *Design*. Frames
`design-one`, `design-light-dark`, `design-per-order`, `template`.

Scope:

- Phone layouts of `DesignSource`, `ArtworkStrip` and `CustomSummary` (one
  design, light and dark slots with their colours and empty-but-needed flags,
  and the shirt colour chosen by luminance), and `ArtworkPicker` in a
  `PhoneSheet`.
- The per-order set-up list for an unset custom listing.
- For a template, the note on a PNG per listing and its minimum, plus
  `DesignSelect`.

Exit when:

- vitest covers:
  - the split on and off;
  - each slot's colours;
  - the empty-slot flag;
  - the picker choosing a design for a slot;
  - per order asking first;
  - a live custom listing's lock;
  - the template note;
- a phone browser test turns the split on and picks a dark design;
- screenshots;
- shared gates.

### PR 7 — Listing details: AI summary and related listings

Spec: R9. Interactions: *Listing details*. Frame `details-ai`. Decision
P10.

Scope:

- `DetailsTab`'s phone branch:
  - the summary card while a proposal waits;
  - the existing per-field choices, laid out for the phone;
  - Related listings from the market panel's state, with a sheet for a
    listing's tags and Add.

Exit when:

- vitest covers:
  - the summary listing exactly the waiting fields;
  - its links scrolling to them;
  - a related listing's sheet marking shared tags;
  - Add patching the tags;
  - the loading, empty and failed states;
- a phone browser test adds a tag from a related listing;
- screenshots;
- shared gates.

### PR 8 — Listing templates on a phone

Spec: R10–R12. Interactions: *Listing templates*. Frames `templates`,
`template`, `template-from-listing`.

Scope:

- The template editor's right pins: Start batch (round, accent), leading to
  the existing new batch flow, and ⋯ with Clone and Delete.
- The name in place and the "Listing template" tag.
- `ListingTemplatesPage`'s phone cards (`ListCard` or the page's existing
  phone layout, whichever the phone lists use), with Start batch, ⋯ and a tap
  opening the template.
- Create listing template from a listing's ⋯ works on a phone.

Exit when:

- vitest covers:
  - Start batch's target;
  - ⋯'s actions;
  - no Mark reviewed, Deploy or AI Mode on a template;
  - the templates page's cards;
- a phone browser test opens a template from the page and starts a batch from
  its pin;
- screenshots;
- shared gates.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe lint` passes, and the vitest and pytest files the PR adds or touches pass. The full suite runs on CI (P12). |
| G2 | The browser tests the PR adds or touches pass after `npm run build` in `src/ui`, and so does the desktop style snapshot comparison. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the top of the stack (orchestrator). |

## Follow-ups

- Spec O1–O4.
