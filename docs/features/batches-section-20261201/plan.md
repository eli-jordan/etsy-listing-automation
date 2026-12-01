# Batches section implementation plan

Written 2026-12-01 from the [specification](spec.md) and the
[interactions document](interactions.md). Status: implemented as a stacked PR
series, in review (2026-12-01). This plan owns the delivery sequence. The spec
owns requirements and the interactions
document owns UI behaviour, so cite their sections rather than restating them.

The clickable source is the **Batches Page** board
([`src/ui/design/scenes/batches-index-lofi/`](../../../src/ui/design/scenes/batches-index-lofi/)).
Frames `d-table-styled` (desktop) and `e-phone` (phone) are the approved
Batches page; `add-designs` fixes the words of the staging page in append
mode. Frames A to C are discarded directions. Screenshots for comparison are in
[`screenshots/`](screenshots/).

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at medium effort, whatever the PR's difficulty. Fall back down the implement-stack skill's table only when Claude has no headroom. |
| P1 | Split: the Batches section (navigation and the page); adding designs in core and the API; adding designs in the UI. The section is first because it needs nothing new from the server: `GET /api/batches` already returns every field the table shows. The core work is separate from its UI because idempotent appending (P3) needs its own tests. |
| P2 | An add is an ordinary staging session with a new optional field, `batch: str \| None = None`, on `StagingSession` in `core/batches/records.py`. The record `SCHEMA` stays 1: an old record without the field loads as a new-batch session. The session's id is a fresh uuid, never the batch's id. |
| P3 | Confirming an add appends rows to the batch under `BatchStore.lock(batch)` and `StagingStore.lock(session)`. A staged row's id becomes the batch row's id, so a second confirm, or one after a crash, finds those ids already in the batch and appends nothing. Before appending, each row's upload is copied to `workspace.batch_upload_file(batch, sha256)`, so `creation._input`, Retry and thumbnails find it once the add session has gone. Then `create_rows(..., only=<new ids>)` runs, and the add session is removed when every new row is materialised. |
| P4 | Staging an add copies the batch's frozen template from `workspace.batch_template_dir(batch)` into the session's frozen directory, with the batch's `template`, `template_saved_at`, `listing_template` and `label`. It never reads the listing template's current document (spec, *Starting an add*). |
| P5 | An add session is not a row of the Batches table. `recent_batches` in `core/application/batch_workflow.py` skips sessions whose `batch` is set. `BatchIndexEntry` and `BatchDetail` gain `pending_add: str \| None`, the id of the batch's unfinished add, so the table's Add designs and the batch page's in-progress line can reopen it. |
| P6 | The upload step for an add is the New batch page at `/batches/:id/add`, with the template fixed to the batch's and the label hidden. Adding is refused (409) for a batch that has an unfinished add; the UI never sends that request, because it opens `pending_add` instead. |
| P7 | Confirming an add checks AI readiness as a new batch does (`queue.blocked()`), because it queues new briefs. This differs from a confirm that finishes an existing batch, which skips the check today. |
| P8 | The stack base is this branch, `feat/batches-toplevel-add-designs`, holding the wireframe commit, the docs and this plan. |

## Delivery sequence

Commit the spec, the interactions document, the screenshots, the
`batches-index-lofi` scene, the board, the manifest and this plan as
documentation before implementation. That commit is the stack base (`8b88a92e`).
Each PR is based on the preceding tip. Every delegate ran on `claude-opus-5-5`
at medium effort (P0). CI passed on each PR's final head, and the GitHub e2e
workflow passed on PR 3's head, which holds the whole stack
([run 46743967049](https://github.com/eli-jordan/etsy-listing-automation/actions/runs/46743967049)).

| PR | Title | Difficulty | Branch | Link |
|---|---|---|---|---|
| 0 | Stack base: docs and mockups | — | `feat/batches-toplevel-add-designs` | [#274](https://github.com/eli-jordan/etsy-listing-automation/pull/274) |
| 1 | Batches as a top-level section | standard | `feat/batches-1-section` | [#275](https://github.com/eli-jordan/etsy-listing-automation/pull/275) |
| 2 | Adding designs to a batch: core and API | hard | `feat/batches-2-add-core` | [#276](https://github.com/eli-jordan/etsy-listing-automation/pull/276) |
| 3 | Adding designs to a batch: UI | standard | `feat/batches-3-add-ui` | [#277](https://github.com/eli-jordan/etsy-listing-automation/pull/277) |

PR 1's finish added three commits after PR 2 was built on it. PR 2 took them
with a `--no-ff` merge rather than a rebase, because PR 3 already stood on PR
2's tip; PR 3 was then rebased onto that merge before its own build report.

Size: aim for under about 1,500 changed lines per PR, not counting the
regenerated OpenAPI and client files and lockfiles. A PR that cannot fit splits
at a seam the orchestrator agrees, not mid-feature.

### PR 1 — Batches as a top-level section

Spec: *Batches section* (all of it). Interactions: *The Batches page*,
*On a phone*, *Existing screens that change* (sidebar, Listing Templates page,
breadcrumbs). Frames `d-table-styled`, `e-phone`.

Scope:

- Sidebar: a **Batches** item after Listings in `src/ui/src/shell/AppShell.tsx`,
  with `PackageIcon`, active on every `/batches` route. Remove
  `underListingTemplates`. On a phone, five page links and Admin share the tab
  bar in sixths: change `.sidebar__nav`'s `flex` in
  `src/ui/src/phone/shell.css` and its comment.
- A `BatchesPage` at `/batches` in `src/ui/src/main.tsx`, built from
  `d-table-styled.tsx`: page head with **+ New batch**, toolbar (search, Status,
  Template), and the table. The status tag and failure count come from
  `RecentBatches.tsx`; move `BatchStatusTag`, `Failures`, `created` and
  `destination` into a shared module rather than copy them.
- Filters run in the browser over `listBatches()`. Search matches label and
  template name, case-insensitively. Status is one of All, Staging, Drafting,
  Stopped, In review, Complete. Template reads and writes `?template=<name>`.
- Row action: **+ Add designs** links to `/batches/:id/add`, which renders
  nothing useful until PR 3; **Continue staging** opens the staging page. Until
  PR 3 lands, hide Add designs behind a single constant so PR 1 ships a page
  without a dead button.
- Phone: the stacked list (`PhoneBatchList`), status chips with counts, the
  `m-fab` for New batch, no Template filter; a `?template=` link shows a
  clearable chip (interactions, *On a phone*).
- Empty state: "No batches yet" with New batch.
- Listing Templates page: remove `RecentBatches` and the page-level New batch
  button from `ListingTemplatesPage.tsx`; turn *Used by N batches* into a link
  to `/batches?template=<name>`. Delete `RecentBatches.tsx` once nothing
  imports it.
- Breadcrumbs on `NewBatchPage.tsx`, `StagingPage.tsx` and
  `BatchSummaryPage.tsx` lead to `/batches`, and deleting a batch navigates
  there. Update `pageTitle` for `/batches`.
- Update `docs/features/batch-creation-20260927/interactions.md` where it
  describes Recent batches and the sidebar, pointing to this feature.

Exit when:

- vitest covers: the nav item active on `/batches`, `/batches/new`,
  `/batches/staging/x` and `/batches/x`, and Listing Templates not active
  there; each filter, alone and combined; `?template=` set from the URL; the
  empty state; staging rows opening staging; the phone list and chips;
- `ListingTemplatesPage` tests prove Recent batches is gone and *Used by N
  batches* links to the filtered page;
- a browser test (`-m browser`) opens `/batches` from the sidebar and opens a
  batch from a row;
- screenshots of the built page at 1280×800 and 390×844 match
  `d-table-styled` and `e-phone`, differences listed in the PR;
- shared gates pass.

### PR 2 — Adding designs to a batch: core and API

Spec: *Adding designs* (all subsections), *Refusals*. Decisions P2 to P7.

Scope:

- `StagingSession.batch` (P2).
- `stage_pngs` in `core/batches/staging.py` gains an add path (a separate
  function is fine, `stage_into_batch`) that freezes the batch's template copy
  (P4) and the batch label, and refuses when the batch is missing or already
  has an unfinished add.
- `review()` flags a valid row whose `sha256` matches a non-deleted row of the
  target batch: state `invalid`, message `Already in this batch as <name>.`
  Names held by the batch's own listings are taken like any other listing name;
  the existing suffix rule applies.
- `confirm` in `core/batches/creation.py` and `confirm_batch` in
  `core/application/batch_workflow.py` branch on `session.batch`: append per
  P3, check readiness per P7, then `queue.wake()`. New rows enter the queue as
  `queued`; rows that are `stopped` or `cancelled_by_deploy` are untouched.
- Deleting a batch removes its unfinished add (`delete_batch`). A sweep that
  expires an add leaves the batch alone.
- `recent_batches` skips add sessions; `pending_add` on `RecentBatch`,
  `BatchIndexEntry` and `BatchDetail` (P5). `StagingDetail` gains `batch` and
  `batch_label` so the staging page can render append mode.
- API in `server/api/batches.py`: `POST /api/batches/{batch_id}/staging`
  (multipart files, the same 422 refusals as `POST /api/staging`, 409 when an
  add is pending, 404 for an unknown batch). The existing staging routes
  (`GET`, `PATCH`, `DELETE`, confirm, thumbnail) serve add sessions unchanged;
  `PATCH` refuses a label edit on an add session. Regenerate
  `docs/openapi.json` and `src/ui/src/api/schema.ts`.
- `docs/architecture.md`, the batch creation section: a staging session may
  target an existing batch, and its id is then not the batch's id.

Exit when:

- tests prove, through `confirm_batch` and the HTTP routes:
  - an add stages against the batch's frozen template even after the listing
    template was edited, renamed or deleted (spec acceptance 2);
  - confirm appends the new rows at the end, creates their listings, queues
    them, and keeps the batch's id, label and created date (acceptance 1);
  - a second confirm, and a confirm after a simulated crash between append and
    creation, creates no second listing (acceptance 6);
  - a design identical to one in the batch is flagged and not created, a
    deleted row's design is not flagged, and a design elsewhere in `designs/`
    is reused (acceptance 3);
  - adding while rows draft, after Cancel batch and while a deploy holds a
    listing queues only the new rows and leaves `stopped` and
    `cancelled_by_deploy` rows as they were (acceptance 4);
  - a second add for the same batch is refused while one is pending, and
    `pending_add` names it (acceptance 5);
  - deleting the batch removes its pending add; an expired add leaves the
    batch;
  - an add session is not in `GET /api/batches`;
  - Retry of a failed added row works after the add session has gone;
- an old staging record without `batch` still loads;
- `tests/test_export_openapi.py` and `npm run check:api` pass;
- shared gates pass, including the e2e workflow (this PR touches batch
  creation and the AI queue).

### PR 3 — Adding designs to a batch: UI

Spec: *Starting an add*, *Staging an add*, *One unfinished add per batch*.
Interactions: *Adding designs*, *Existing screens that change* (batch page).
Frames `add-designs`, `d-table-styled` (row action).

Scope:

- `/batches/:id/add`: `NewBatchPage` in add mode. It shows the batch label and
  template, has no template picker and no label field, and posts to
  `POST /api/batches/{id}/staging`. Refusals show as they do for a new batch.
- `StagingPage` in append mode when `StagingDetail.batch` is set: breadcrumb
  **Batches / <label> / Add designs**, the frozen-copy note, the count line
  **N designs staged · of 25 per upload · kept for 7 days if you leave**, no
  label editing, confirm **Add N listings to batch**, and after confirm
  navigate to `/batches/:id`. **Cancel staging** returns to `/batches`.
- `BatchSummaryPage`: **+ Add designs** in the head, opening `pending_add`
  when set and `/batches/:id/add` otherwise, and the **Add designs in progress
  · Continue** line while `pending_add` is set.
- Batches page: show the row action PR 1 hid; it opens `pending_add` when set.
- Phone: Add designs on the batch page only (interactions, *On a phone*).

Exit when:

- vitest covers: add mode of the upload page posting to the batch route;
  append-mode staging (heading, note, count line, button label, no label
  field, the duplicate message); navigation after confirm and cancel; the
  in-progress line and Continue; the table action opening `pending_add`;
- a browser test stages two PNGs into an existing batch from the batch page,
  confirms, and sees two more rows on the batch page;
- screenshots of the built staging page in append mode match `add-designs`,
  differences listed in the PR (the frame is a wireframe, so layout follows
  the existing staging page);
- shared gates pass, including the e2e workflow.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui`. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head, where the PR section asks for it. One run at a time. |

## Follow-ups

- **Add more PNGs** on the staging page in append mode, drawn in the `add-designs` frame but outside this plan's scope.
- In PR 3's screenshots a new batch's default label read an hour off the batch page's *Created* time. `_default_label` in `core/batches/staging.py` formats in the server's local zone and the page in the browser's, so this may only be the headless browser's zone differing from the server's. Check in a real browser before treating it as a bug.
