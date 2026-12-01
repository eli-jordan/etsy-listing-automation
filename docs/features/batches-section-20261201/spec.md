# Batches section and adding designs to a batch

Status: agreed in a design interview on 2026-12-01, with the Batches page design
approved the same day. This specification owns the requirements under the
[documentation authority rules](../../README.md#documentation-authority). The
[interactions document](interactions.md) covers the UI. It
amends the [batch creation specification](../batch-creation-20260927/spec.md)
and its [interactions](../batch-creation-20260927/interactions.md) where they
say a batch is fixed at confirmation and that batches live on the Listing
Templates page.

## Outcome

A seller can add new designs to a batch that already exists. The new designs go
through the same staging review and become listings made from the batch's
frozen template. They join the end of the batch, so the batch keeps growing as
one collection instead of splitting into one batch per export.

Batches get their own **Batches** section in the sidebar, after Listings. The
new-batch, staging and batch pages move under it. Listing Templates goes back to
being about templates, and keeps only shortcuts for starting a batch from a
template.

## Scope and decisions

| Area | Agreed behaviour |
| --- | --- |
| Template for added listings | The batch's frozen template, even if the listing template has been edited, renamed or deleted since the batch was made. |
| Entry point | An **Add designs** action on the batch page. |
| Review | The usual staging page, locked to the batch. Names, validation and refusals work as they do for a new batch. |
| Design cap | 25 unique designs per upload, as for a new batch. A batch has no total limit. |
| When adding is allowed | Any time: while briefs are drafting, while a Deploy reviewed run is going, and after Cancel batch. |
| Identical design already in the batch | Flagged on staging and not created unless the seller removes the row. |
| Unfinished adds | At most one per batch. |
| How added rows appear | Appended to the batch's single list of rows, with no grouping and no added date. |
| Batch label | Not editable from an add's staging page. It is still renamed from the batch page. |
| Sidebar | Dashboard, Listings, **Batches**, Listing Templates, Mockup Templates. |
| Listing Templates page | Loses Recent batches and its page-level New batch button. Template cards keep their batch shortcuts. |
| Batches page | One table of every batch and unconfirmed staging session, newest first, with no progress column. |

The frozen template beat the current template because a batch is meant to be one
consistent set: the same product, colours, gallery and positions on every
listing. A seller who wants the newer template starts a new batch. Asking each
time was rejected because it brings back the *Refresh to latest* choice the
batch creation spec ruled out for staging.

Reusing staging beat creating listings straight from the dropped files because
naming, validation and content deduplication are where a batch goes wrong, and
staging already shows those problems before any listing exists. A second path
would also break the batch creation rule that later producers must not add a
second naming, validation, deduplication or creation path.

## Adding designs

### Starting an add

**Add designs** on the batch page opens the batch's unfinished add if one
exists. Otherwise it opens an upload step for that batch. The upload accepts
exactly what New batch accepts: one ZIP, or one or more loose PNGs, with at most
25 unique designs. A larger upload is refused before staging, never truncated.

The staging session records the batch it adds to. It copies that batch's frozen
template and its owned files rather than the listing template's saved document,
so validation and the print-area check use what the new listings will be made
from.

### Staging an add

The staging page heading reads **Add designs to <batch label>**. It shows the
template name and the batch label, and neither can be changed there. Confirm
reads **Add N listings to batch**, where N is the number of rows that will be
created.

Validation, slugs, name conflicts, suffix suggestions and the AI prerequisite
check are those of the batch creation spec. Names already taken by the batch's
own listings count as taken, like any other listing name.

Content deduplication gains one rule. A row whose PNG bytes match a design
already used by a row of this batch, deleted rows excepted, shows
**Already in this batch as <listing name>**. It cannot be created, and Confirm
stays disabled until the seller removes it. Bytes held by a design outside the
batch are reused as they are today: the new listing points at the existing file.

### One unfinished add per batch

A batch has at most one staging session adding to it. While one exists, the
batch page shows **Add designs in progress** with a **Continue** link, and Add
designs reopens it. It expires seven days after its last edit, as every staging
session does, and cancelling it removes it. Neither affects the batch. An
unfinished add is not its own row on the Batches page: the batch's row and
page lead to it.

### Confirming an add

Confirming appends one row per creatable staged row to the end of the batch's
rows and creates their listings exactly as batch confirmation does: the
production design is materialised or reused, the frozen template is copied, and
the design ref and an empty brief are set. Names are rechecked atomically, a
row-specific failure is recorded against that row without blocking the others,
and Retry resumes from the recorded state. Confirming the same add twice, or
after a crash, never creates a second listing for a row.

The batch keeps its id, label and created date. Its counts, status and Deploy
reviewed scope include the new rows from then on. The seller returns to the
batch page.

### AI for added rows

Each created row joins the batch AI queue as `queued`, under the existing
round-robin and concurrency rules. This holds while other rows are drafting,
while a Deploy reviewed run holds some of the batch's listings, and after
**Cancel batch**. Rows an earlier Cancel batch stopped stay `stopped` until
Resume, and rows a deploy cancelled stay `cancelled_by_deploy` until their own
Retry. Adding designs never resumes them.

## Batches section

### Routes and navigation

| Route | Page |
| --- | --- |
| `/batches` | Batches page (new) |
| `/batches/new` | New batch, unchanged |
| `/batches/staging/:id` | Staging, for a new batch or an add |
| `/batches/:id` | Batch summary |

The sidebar gains a **Batches** item after Listings, active on every `/batches`
route. Those routes no longer mark Listing Templates active. The breadcrumbs on
New batch, staging and the batch summary lead to Batches, and deleting a batch
returns there. A listing opened from a batch keeps its Back to batch link.

### Batches page

The Batches page is one table, newest first, holding every cached batch and
every unconfirmed staging session. Its columns are batch label, status (with
the failure count), template, listings, created date, and an action: **Add
designs** on a batch, **Continue staging** on a staging session. A **New
batch** action sits in the page head.

The status is the one the Recent batches list derives today: Staging, Drafting,
Stopped, In review or Complete. A toolbar searches label and template name and
filters by status and by template. `/batches?template=<name>` opens the page
filtered to that template.

The table has no progress column. Three directions were compared in the design
canvas: a dense table with brief, reviewed and live meters, cards grouped by
template, and a list beside the selected batch's summary. The table won because
it scans fastest once there are dozens of batches. The meters were dropped
because the status tag and failure count already say what needs the seller,
and the batch page carries the counts. Unconfirmed staging stays in the same
table rather than a separate strip, so everything the seller started is in one
place.

### Listing Templates page

The Recent batches list and the page-level **New batch** button are removed.
Each template card keeps **Start batch**, keeps accepting a drop of PNGs or a ZIP
to start a batch, and keeps its **Used by N batches** line, which now links to
the Batches page filtered to that template.

## Refusals

| Failure | Required outcome |
| --- | --- |
| More than 25 unique PNGs in one add | Refuse before staging, as for a new batch. |
| PNG identical to a design in this batch | Keep the row, flagged **Already in this batch as <name>**; Confirm stays disabled until it is removed. |
| Batch deleted while an add is staged | Remove the add's staging session with the batch. |
| Batch record missing on confirm | Refuse the confirm; nothing is created. |
| Missing AI prerequisite | Block the confirm before creating listings, as for a new batch. |
| Cache cleared | Lose the batch and any unfinished add, with the same losses the batch creation spec lists. |

## Out of scope

- Adding existing listings to a batch, or moving listings between batches.
- Switching a batch to the listing template's current version.
- Grouping a batch's rows by upload, or showing when a row was added.
- More than one unfinished add per batch.
- A CLI for adding designs.

## Acceptance criteria

1. Add designs on a batch page stages up to 25 designs against that batch's
   frozen template. Confirming it appends the new listings to the same batch and
   queues them for AI.
2. A listing added after the listing template was edited matches the batch's
   earlier listings, not the edited template.
3. A PNG identical to one of the batch's designs is flagged on staging and
   cannot be created.
4. Adding works while briefs are drafting, during a Deploy reviewed run and
   after Cancel batch, and leaves stopped and deploy-cancelled rows as they were.
5. A second Add designs reopens the unfinished add, and the batch page shows it
   as in progress.
6. Confirming an add twice or after a restart never creates a listing twice.
7. The sidebar shows Batches after Listings, active on every `/batches` route,
   and the Listing Templates page has no Recent batches list.
8. Used by N batches on a template card opens the Batches page filtered to that
   template.
