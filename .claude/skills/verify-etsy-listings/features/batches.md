# Batches

A batch turns a set of design PNGs into new draft listings from one listing template. The seller drops the files, reviews them on a staging page (names, duplicates, ignored files), creates the listings with AI-drafted briefs, follows them on the batch summary, then reviews them one after another and sends the approved ones to the deploy page.

## Sub-features

- `batch-new` uploads PNGs or a ZIP for a chosen listing template.
- `batch-staging` reviews staged designs, fixes names, merges duplicates and ignores other files.
- `batch-create` creates one draft listing per design, with drafted briefs.
- `batch-summary` shows the batch's listings, their review state, shop sections and the batch label, with cancel, resume, retry and delete record.
- `batch-review` goes from listing to listing, on a laptop and on a phone: every image, the title, the lead and the setup, with one button that approves and moves on.
- `batch-review-end` is its last screen: what is held back with a way to fix each, what is approved, and `Send … drafts to Etsy`.
- `batch-add` adds more designs to an existing batch.
- `batch-index` lists batches with search and `Status` and `Listing template` filters.

## How to get to it (user POV)

- Choose `Batches` in the sidebar, then `+ New batch` in the page head (`/batches/new`; the empty page shows a `New batch` link instead, and a phone puts it under `⋯`).
- Choose `Continue staging` or `+ Add designs` on a Batches index row.
- Choose the `Start batch` link on a listing template card, or drop PNGs on the card.
- Choose `Review <n> listings` on a batch summary, or open `/batches/<id>/review`, which goes to the first listing that waits. Each listing has an address, `/batches/<id>/review/<row>`, and the last screen is `/batches/<id>/review/end`.
- Choose `+ Add designs` on a batch summary (`/batches/<id>/add`).

## Driving it with verify.py

Preconditions:

- A listing template. The seed has none, so first create one from `take-a-hike-classic` as [listing templates](./listing-templates.md) shows (`Create listing template`, name it `heavyweight-tee`).
- Three synthetic RGBA PNGs of 4100×4900 (transparent background, a different shape or colour drawn on each), made in the journey with Pillow, never real designs. Name one `★★★.png` so a name needs fixing.
- The steps below run as one journey, since one `verify.py browser upload` passes one file.

- **New batch.** Open `/batches/new`, choose the template in radiogroup `Listing template`, then set all three files on `get_by_label("Design files")`. The URL becomes `/batches/staging/<id>` with heading `Review 3 designs`; `.bc-counts` reads `2 ready`, `1 name to fix` and `0 won't be created`, and `Create 3 listings` is disabled.
- **Fix a name.** Fill `Listing name for ★★★.png` with a name and press Enter. `.bc-counts` reads `3 ready`.
- **Create.** Choose `Create 3 listings`. The URL becomes `/batches/<id>`; the h1 reads `Batch` while it loads, then the batch label (`heavyweight-tee · <day> <month> <hh:mm>`). Each `listings/<name>/listing.yaml` exists with `design.default: designs/<name>.png`. The batch record is a row in `.state/state.db` (`batches` table); `.state/batches/<id>/` holds only the frozen template.
- **Briefs.** `.bc-counts` reads `3 drafted · 0 drafting · 0 queued · 0 need retry · 0 of 3 approved` with `Deploy approved (0)`, and each `listing.yaml` has a non-empty `brief` from the chain provider.
- **Approve on the batch page.** Choose a row's `Approve` chip. `.bc-counts` reads `1 of 3 approved` and the button `Deploy approved (1)`. Choose the chip (now `Approved`) again, so all three still wait for the review.
- **Write the words.** Choose `Review 3 listings`. No listing has a title yet, and the first one opens all the same: the status reads `<First name>, 1 of 3` and the button `Write a title first`, with `Skip for now` beside it. Choose `Skip for now` on each of the three, a second apart: the last screen opens (`/batches/<id>/review/end`) with heading `3 can't go to Etsy`. Wait a second, then choose `Write it` in the first article: the listing opens with the cursor in textbox `Title`. Type a title and press Enter, and the button reads `Write the lead first`. Press Enter, type the lead in textbox `Lead`, press Enter. `listing.yaml` has both, and the button reads `Approve and finish`, since the other two are skipped. Don't press it. Do the same for the other two, choosing each in navigation `Listings in this batch` and starting with Enter, the button being `Write a title first`. The button ends as `Approve and next`, because a skipped listing waits again once it has its words.
- **Approve on a laptop.** Open `/batches/<id>/review`. The status reads `<First name>, 1 of 3`, every image shows without scrolling, and the button reads `Approve and next` once they have loaded. Choose it, or press Enter. The status reads `<Second name>, 2 of 3`, the count `1 of 3 approved`, and `<First name> approved` with `Undo` stands beside the button for eight seconds. `GET /api/batches/<id>` has `"reviewed": true` on that row.
- **Flag.** On the second listing choose `Flag` on the large image, or press F. The button reads `Next`, with `Held back until it's fixed` beside it. Press Enter for the third listing.
- **Approve on a phone.** `with j.phone() as phone:` open the third listing's address there. The button reads `See all images`; each press goes further down until every image was on screen, and then it reads `Approve and finish`. A tap on an image opens it alone (dialog with `Edit`, `Flag`, `Zoom` and `Done`). Choose `Approve and finish`: the last screen reads `2 approved, 1 listing flagged`.
- **Send.** On the laptop open `/batches/<id>/review/end`. In the flagged listing's article choose `Remove flag`, then `Approve`. The heading reads `All 3 approved`. Wait a second and choose `Send 3 drafts to Etsy`: today's deploy page opens (`/listings/deploy/<plan>`) with the three listings, and nothing is sent until its `Apply`.
- **Index.** Open `/batches`. The row for the batch carries its status and template; an unfinished staging reads `Staging … Continue staging`.
- **Proof.** Screenshot staging, the summary, one listing in the review on both layouts and the last screen, and read back the new listings and the batch record (`GET /api/batches/<id>`, read-only).

## Gotchas

- Identical files are merged as duplicates even in one multi-file drop (`2 duplicates merged`, one row), so the counts above need three distinct PNGs.
- `Create` stays disabled while a name needs fixing, while a design is already in the batch, or while no AI provider is ready.
- The summary also offers `Delete batch record` (dialog `Delete the record of <label>?`, `Delete record`; the listings stay), `Cancel batch` / `Resume`, `Retry`, a `Shop section for <name>` select per row, and a label rename on double-click. Deleting the record changes the seed for later recipes.
- A design smaller than 90% of the template's print area, or one with no transparency, is counted under `won't be created`. Make the synthetic PNGs RGBA and print-sized (4100×4900 fits the seeded template).
- The review asks `Which garment?`, `Which description?` or `Which price?` in the button's place only for a listing that isn't as the batch's template says. A fresh batch has none: change one listing's price in the full editor first to see it (`Use …` and `Keep …`, keys 1 and 2).
- A press right after a listing opened does nothing (450 ms), nor does one right after the last screen opened (a second for `Send`). This keeps a double click from approving a listing nobody saw. Wait for the new status, then a second.
- Enter presses the main button wherever no button or field has the focus, but never `Send`.
- Below 940 px the review has the phone's layout, so a laptop check needs a wider window.
- *Approved* on the summary, in the editor and in the review is one value, stored as `reviewed`.
- The summary polls every 2s only while briefs are drafting.
- Briefs come from the chain provider in a `--fake` run; real drafting is `verified-unreachable` there (prerequisite: a signed-in AI CLI).
- The batch drafts are new deploy candidates: on the Listings page `Deploy changes` counts them ([deploy](./deploy.md)).
- On phones, staging becomes a card list (`Staged designs`) and `Choose files` replaces the drop zone. The summary is the glass layout: swipe a card for `Approve`, `Take back` or `Delete`, and `⋯` holds `Add designs`, `Cancel batch` or `Resume` and `Delete batch record`.
