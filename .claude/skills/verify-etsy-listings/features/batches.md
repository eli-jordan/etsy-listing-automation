# Batches

A batch turns a set of design PNGs into new draft listings from one listing template. The seller drops the files, reviews them on a staging page (names, duplicates, ignored files), creates the listings with AI-drafted briefs, and follows them on the batch summary, marking each one reviewed.

## Sub-features

- `batch-new` uploads PNGs or a ZIP for a chosen listing template.
- `batch-staging` reviews staged designs, fixes names, merges duplicates and ignores other files.
- `batch-create` creates one draft listing per design, with drafted briefs.
- `batch-summary` shows the batch's listings, their review state and the batch label.
- `batch-add` adds more designs to an existing batch.

## How to get to it (user POV)

- Choose `Batches` in the sidebar, then `+ New batch` (`/batches/new`).
- Choose `Start batch` on a listing template card, or drop PNGs on the card.
- Choose `+ Add designs` on a batch summary (`/batches/<id>/add`).

## Driving it with verify.py

Preconditions:

- A listing template. The seed has none, so first create one from `take-a-hike-classic` as [listing templates](./listing-templates.md) shows (`Create listing template`, name it `heavyweight-tee`).
- Three synthetic PNGs that fit the template's print area. Make them in a journey with Pillow, never real designs.

- **New batch.** Run `verify.py browser goto /batches/new`, choose the template in radiogroup `Listing template`, then `verify.py browser upload --label "Design files" --file <png>` (a journey passes several files). The URL becomes `/batches/staging/<id>` with heading `Review 3 designs`; `.bc-counts` reads `3 ready`.
- **Fix a name.** Fill `Listing name for <file>` and press Enter.
- **Create.** Choose `Create 3 listings`. The URL becomes `/batches/<id>` (heading `Batch`). Each `listings/<name>/listing.yaml` exists with `design.default: designs/<name>.png`; `.cache/batches/<id>.json` holds the batch.
- **Briefs.** `.bc-counts` reads `3 drafted`, and each `listing.yaml` has a non-empty `brief` from the chain provider.
- **Review.** Open a row, choose `Mark reviewed`, then `Back to batch`. `.bc-counts` reads `1 of 3 reviewed`.
- **Proof.** Screenshot staging and the summary, and read back the new listings and the batch record.

## Gotchas

- `Create` stays disabled while a name needs fixing, while a design is already in the batch, or while no AI provider is ready.
- A design larger than the template's print area is refused; size the synthetic PNGs to the template.
- The summary polls every 2s.
- Briefs come from the chain provider; real drafting is `verified-unreachable` (prerequisite: a signed-in AI CLI).
- On phones, staging and summary become card lists (`Staged designs`, `Listings in this batch`) and `Choose files` replaces the drop zone.
