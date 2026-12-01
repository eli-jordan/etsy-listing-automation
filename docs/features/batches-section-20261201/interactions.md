# Batches section interactions and prototype reference

Status: design approved 2026-12-01 (direction D). This document records the
behaviour a screenshot cannot explain and points to the prototype code an
implementation agent can copy. The [specification](spec.md) owns the
requirements: the frozen template, the 25-per-upload cap, duplicates, the AI
queue and the routes. Where this document and the spec disagree, the spec wins
and this document is corrected.

The source is the **Batches Page** board, built from
[`src/ui/design/scenes/batches-index-lofi/`](../../../src/ui/design/scenes/batches-index-lofi/).
Run `npx marver dev` from `src/ui`, open the printed URL and select the board.
Frame **D · Table, app style** is the approved Batches page, and **E · Phone**
is the same page on a phone. Frames A, B and C
are the wireframe directions it was chosen from, not implementation targets.
The **Add designs** frame is a wireframe: it fixes the staging page's content
in append mode, and production keeps the existing staging page's look.

Screenshots below were captured from the frames on 2026-12-01 at 1280 × 800,
light theme, scale 1. Every batch, template, count and date in them is a
fixture.

## Where the prototype implements each element

| Element | Prototype implementation | Useful parts to copy |
|---|---|---|
| Sidebar with Batches | [`_Shell.tsx`](../../../src/ui/design/scenes/batches-index-lofi/_Shell.tsx), `Shell` | The nav order and the `PackageIcon`. Fold the item into the real `AppShell` and drop the `underListingTemplates` check. |
| Batches page | [`d-table-styled.tsx`](../../../src/ui/design/scenes/batches-index-lofi/d-table-styled.tsx) | The page head, toolbar and table markup. It already uses the app's classes (`page-head`, `toolbar`, `listings bc-table`, `listings__actions`). |
| Phone layout | [`e-phone.tsx`](../../../src/ui/design/scenes/batches-index-lofi/e-phone.tsx) | The stacked rows (`PhoneBatchList` in [`BatchesPage.tsx`](../../../src/ui/src/pages/BatchesPage.tsx)), the status chips and the `m-fab`. The tab bar's six slots are set in `phone/shell.css`. |
| Status tag | `BatchStatusTag` in [`batches/BatchStatusTag.tsx`](../../../src/ui/src/pages/batches/BatchStatusTag.tsx) | Reused as is; the frame imports it. |
| Failure count | `d-table-styled.tsx`, `Failures` | Same markup as `Failures` in `batches/BatchStatusTag.tsx`, which the app uses. |
| Add designs staging | [`add-designs.tsx`](../../../src/ui/design/scenes/batches-index-lofi/add-designs.tsx) | The words only: heading, the note about the frozen copy, the cap line and the name-clash message. |
| Fixtures | [`_fixtures.ts`](../../../src/ui/design/scenes/batches-index-lofi/_fixtures.ts) | `BatchFixture` follows the API's `BatchIndexEntry`. |
| Wireframe kit | `_wf.css`, `_parts.tsx` | **Do not copy.** Only the wireframe frames use them. |

## Prototype map

```
Sidebar › Batches ──► Batches page
Batches page
  + New batch ──► New batch page
  a batch row, or its name ──► batch page
  a staging row, or Continue staging ──► staging page
  + Add designs on a row ──► upload, then Add designs staging
Add designs staging
  Add N listings to batch ──► batch page, new rows at the end
  Cancel staging ──► Batches page
```

## The Batches page

![The Batches page](screenshots/batches-page.png)

The page lists every batch and every unconfirmed staging session in one table,
newest first. The head reads **Batches** with the count shown, and
**+ New batch** opens the New batch page.

| Column | Content |
|---|---|
| Batch | The label. The whole row opens the batch, or the staging page for a staging row. |
| Status | `BatchStatusTag`, then the failure count when any row needs Retry. |
| Template | The listing template the batch was made from. |
| Listings | Listings the batch holds now. A staging row shows **N staged** instead. |
| Created | Today with the time, Yesterday, or the day and month. |
| Action | **+ Add designs** on a batch; **Continue staging** on a staging row. |

There is no progress column. The status tag and the failure count say what
needs the seller; the batch page has the counts.

**Statuses.** A staging session reads **Staging**. A batch's status is derived
from its rows, as `core/batches/status.py` computes it:

| Status | Means |
|---|---|
| Drafting | At least one listing's AI brief is queued or running. The tag carries a small spinner. |
| Stopped | Nothing is drafting, and Cancel batch left some listings without a brief. |
| In review | Nothing is drafting or stopped, and some listings are not marked Reviewed. Failed briefs count here, shown by the failure count. |
| Complete | Every listing in the batch is marked Reviewed. |

**Toolbar.** Search matches the batch label and template name. **Status**
filters to one of All, Staging, Drafting, Stopped, In review and Complete.
**Template** filters to one listing template; `/batches?template=<name>`
opens the page with it set, which is where Used by N batches on a template card
leads.

**Add designs on a row** opens the same upload step as New batch, already bound
to that batch. When the batch has an unfinished add, it opens that staging
session instead.

## On a phone

![The Batches page on a phone](screenshots/batches-page-phone.png)

The table becomes the stacked list Recent batches already uses on a phone: the
label and status tag on top, the failure count under it when there is one, then
template, listings (or **N staged**) and created date. A tap opens the batch, or
staging for a staging row.

- The Status filter becomes chips with counts, scrolling sideways, as on the
  Listings page. Only statuses some batch has get a chip.
- There is no Template filter. A `?template=` link from a template card still
  filters, and shows the template as a chip the seller can clear.
- **+ New batch** becomes the round **+** button above the tab bar, as New
  listing does.
- Rows have no Add designs button. On a phone it is on the batch page, where the
  upload picker opens.
- The bottom tab bar gains Batches between Listings and Templates. Five page
  links and Admin share it in sixths instead of fifths; at 390 px every label
  still fits on one line. The frame's last slot reads Setup because the design
  shell has no Admin link; the app shows Admin there.

## Adding designs

![Add designs staging](screenshots/add-designs.png)

The staging page in append mode keeps the existing staging page's layout and
controls, with these differences:

- The breadcrumb reads **Batches / <batch label> / Add designs**.
- A note under the head says which rows the designs become, names the template,
  says the batch's copy was frozen on its created date and that later template
  edits do not apply, and says the briefs join the batch's AI queue.
- The count line reads **N designs staged · of 25 per upload · kept for 7 days
  if you leave**.
- The confirm button reads **Add N listings to batch**. **Cancel staging**
  works as it does today and returns to the Batches page.
- A name already used by a listing in the batch shows **Taken by a listing in
  this batch; it will be saved as <name>-2**, the existing suffix rule.
- A design identical to one already in the batch shows **Already in this batch
  as <listing name>** (spec, *Staging an add*). The frame has no such row.
- An upload of more than 25 designs is refused with: *This upload has 31 PNGs.
  A batch takes up to 25 at a time: choose 25 now and add the rest after.*
  Nothing is staged.

On the batch page, an unfinished add shows **Add designs in progress** with
**Continue**, next to the Add designs button. The frames do not show this
state.

## Existing screens that change

| Screen | Change |
|---|---|
| App sidebar | Batches after Listings, active on every `/batches` route. |
| Listing Templates page | Recent batches and the page-level New batch button go. Template cards keep Start batch, the drop target and Used by N batches, now a link to `/batches?template=<name>`. |
| New batch, staging, batch page | Breadcrumbs lead to Batches instead of Listing Templates. Deleting a batch record returns to Batches. |
| Batch page | **+ Add designs** in the head, and the in-progress line above. |

## What the production implementation must finish

- The template chip a `?template=` link shows on a phone, which no frame draws.
- The empty state: no batches yet, with New batch.
- Keyboard focus on rows, matching the Listings table.
