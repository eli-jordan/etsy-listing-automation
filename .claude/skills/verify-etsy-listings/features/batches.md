# Batches

A batch turns a set of design PNGs into new draft listings from one listing template. The seller drops the files, reviews them on a staging page (names, duplicates, ignored files), creates the listings with AI-drafted briefs, and follows them on the batch summary, marking each one reviewed.

## Sub-features

- `batch-new` uploads PNGs or a ZIP for a chosen listing template.
- `batch-staging` reviews staged designs, fixes names, merges duplicates and ignores other files.
- `batch-create` creates one draft listing per design, with drafted briefs.
- `batch-summary` shows the batch's listings, their review state, shop sections and the batch label, with cancel, resume, retry and delete record.
- `batch-add` adds more designs to an existing batch.
- `batch-index` lists batches with search and `Status` and `Listing template` filters.

## How to get to it (user POV)

- Choose `Batches` in the sidebar, then `+ New batch` in the page head (`/batches/new`; the empty page shows a `New batch` link instead, and a phone puts it under `⋯`).
- Choose `Continue staging` or `+ Add designs` on a Batches index row.
- Choose the `Start batch` link on a listing template card, or drop PNGs on the card.
- Choose `+ Add designs` on a batch summary (`/batches/<id>/add`).

## Driving it with verify.py

Preconditions:

- A listing template. The seed has none, so first create one from `take-a-hike-classic` as [listing templates](./listing-templates.md) shows (`Create listing template`, name it `heavyweight-tee`).
- Three synthetic RGBA PNGs of 4100×4900 (transparent background, a different shape or colour drawn on each), made in the journey with Pillow, never real designs. Name one `★★★.png` so a name needs fixing.
- The steps below run as one journey, since one `verify.py browser upload` passes one file.

- **New batch.** Open `/batches/new`, choose the template in radiogroup `Listing template`, then set all three files on `get_by_label("Design files")`. The URL becomes `/batches/staging/<id>` with heading `Review 3 designs`; `.bc-counts` reads `2 ready`, `1 name to fix` and `0 won't be created`, and `Create 3 listings` is disabled.
- **Fix a name.** Fill `Listing name for ★★★.png` with a name and press Enter. `.bc-counts` reads `3 ready`.
- **Create.** Choose `Create 3 listings`. The URL becomes `/batches/<id>`; the h1 reads `Batch` while it loads, then the batch label (`heavyweight-tee · <day> <month> <hh:mm>`). Each `listings/<name>/listing.yaml` exists with `design.default: designs/<name>.png`. The batch record is a row in `.state/state.db` (`batches` table); `.state/batches/<id>/` holds only the frozen template.
- **Briefs.** `.bc-counts` reads `3 drafted · 0 drafting · 0 queued · 0 need retry · 0 of 3 reviewed` with `Deploy reviewed (0)`, and each `listing.yaml` has a non-empty `brief` from the chain provider.
- **Review.** Choose a row's `Mark reviewed` chip. `.bc-counts` reads `1 of 3 reviewed` and the button `Deploy reviewed (1)`.
- **Index.** Open `/batches`. The row for the batch carries its status and template; an unfinished staging reads `Staging … Continue staging`.
- **Proof.** Screenshot staging and the summary, and read back the new listings and the batch record (`GET /api/batches/<id>`, read-only).

## Gotchas

- Identical files are merged as duplicates even in one multi-file drop (`2 duplicates merged`, one row), so the counts above need three distinct PNGs.
- `Create` stays disabled while a name needs fixing, while a design is already in the batch, or while no AI provider is ready.
- The summary also offers `Delete batch record` (dialog `Delete the record of <label>?`, `Delete record`; the listings stay), `Cancel batch` / `Resume`, `Retry`, a `Shop section for <name>` select per row, and a label rename on double-click. Deleting the record changes the seed for later recipes.
- A design smaller than 90% of the template's print area, or one with no transparency, is counted under `won't be created`. Make the synthetic PNGs RGBA and print-sized (4100×4900 fits the seeded template).
- The summary polls every 2s only while briefs are drafting.
- Briefs come from the chain provider in a `--fake` run; real drafting is `verified-unreachable` there (prerequisite: a signed-in AI CLI).
- The batch drafts are new deploy candidates: on the Listings page `Deploy changes` counts them ([deploy](./deploy.md)).
- On phones, staging becomes a card list (`Staged designs`) and `Choose files` replaces the drop zone. The summary is the glass layout: swipe a card for `Approve`, `Unreview` or `Delete`, and `⋯` holds `Add designs`, `Cancel batch` or `Resume` and `Delete batch record`.
