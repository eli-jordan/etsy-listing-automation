# Batches

A batch turns a set of design PNGs into new draft listings from one listing template. The seller drops the files, reviews them on a staging page (names, duplicates, ignored files), creates the listings with AI-drafted briefs, and follows them on the batch summary, marking each one reviewed.

## Sub-features

- `batch-new` uploads PNGs or a ZIP for a chosen listing template.
- `batch-staging` reviews staged designs, fixes names, merges duplicates and ignores other files.
- `batch-create` creates one draft listing per design, with drafted briefs.
- `batch-summary` shows the batch's listings, their review state and the batch label.
- `batch-add` adds more designs to an existing batch.

## How to get to it (user POV)

- Choose `Batches` in the sidebar, then the `New batch` link (`/batches/new`), which the empty Batches page shows.
- Choose the `Start batch` link on a listing template card, or drop PNGs on the card.
- Choose `+ Add designs` on a batch summary (`/batches/<id>/add`).

## Driving it with verify.py

Preconditions:

- A listing template. The seed has none, so first create one from `take-a-hike-classic` as [listing templates](./listing-templates.md) shows (`Create listing template`, name it `heavyweight-tee`).
- Three synthetic RGBA PNGs of 4100×4900 (transparent background, a shape drawn on it), made in the journey with Pillow, never real designs. Name one `★★★.png` so a name needs fixing.
- The steps below run as one journey, since one `verify.py browser upload` passes one file.

- **New batch.** Open `/batches/new`, choose the template in radiogroup `Listing template`, then set all three files on `get_by_label("Design files")`. The URL becomes `/batches/staging/<id>` with heading `Review 3 designs`; `.bc-counts` reads `2 ready`, `1 name to fix` and `0 won't be created`.
- **Fix a name.** Fill `Listing name for ★★★.png` with a name and press Enter. `.bc-counts` reads `3 ready`.
- **Create.** Choose `Create 3 listings`. The URL becomes `/batches/<id>`; the h1 reads `Batch` while it loads, then the batch label (`heavyweight-tee · <day> <month> <hh:mm>`). Each `listings/<name>/listing.yaml` exists with `design.default: designs/<name>.png`; `.cache/batches/<id>.json` holds the batch.
- **Briefs.** `.bc-counts` reads `3 drafted`, and each `listing.yaml` has a non-empty `brief` from the chain provider.
- **Review.** Open a row, choose `Mark reviewed`, then `Back to batch`. `.bc-counts` reads `1 of 3 reviewed`.
- **Proof.** Screenshot staging and the summary, and read back the new listings and the batch record.

## Gotchas

- `Create` stays disabled while a name needs fixing, while a design is already in the batch, or while no AI provider is ready.
- A design smaller than 90% of the template's print area, or one with no transparency, is counted under `won't be created`. Make the synthetic PNGs RGBA and print-sized (4100×4900 fits the seeded template).
- The summary polls every 2s only while briefs are drafting.
- Briefs come from the chain provider in a `--fake` run; real drafting is `verified-unreachable` there (prerequisite: a signed-in AI CLI).
- The batch drafts are new deploy candidates: on the Listings page `Deploy changes` counts them ([deploy](./deploy.md)).
- On phones, staging and summary become card lists (`Staged designs`, `Listings in this batch`) and `Choose files` replaces the drop zone.
