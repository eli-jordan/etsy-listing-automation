# Plan and deploy

Deploy shows what applying a listing would change (renders, the Printify product, the Etsy listing and its media) and applies it on request, for one listing or for every pending change at once. An issues banner in the editor lists what must be fixed before deploying. When a custom listing was deleted on Etsy, the deploy view offers to create it again or unlink it.

## Sub-features

- `deploy-single` plans one listing, applies it, and reattaches to the run from the editor.
- `deploy-batch` plans every candidate listing, opens a listing's changes in a drawer and applies them all, skipping a listing edited after review as stale.
- `deploy-issues` lists blocking issues and warnings above the editor's tabs, with Fix and Remove actions.
- `deploy-deleted-on-etsy` offers `Create it again` and `Unlink` for a custom listing Etsy no longer has.

## How to get to it (user POV)

- Choose `Deploy changes →` in a listing's editor head (`/listings/<name>/deploy`).
- Choose `Deploy changes: <n> to add` on the Listings page (`/listings/deploy/<runId>`, heading `Review all changes`).
- Choose `Deploy reviewed (<n>)` on a batch summary (heading `Review batch changes`).
- Choose `View progress` or `View result` in the editor head while a run exists.

## Driving it with verify.py

Preconditions:

- A fresh launch. Deploy runs against a run context with no Printify or Etsy client: render runs for real, and the Printify and Etsy stages report `Blocked` (no shop ids).

- **Plan one.** Open `/listings/take-a-hike-classic` and choose `Deploy changes →`. The heading `Deploy` shows `Render mockups` and `Blocked` stages. Wait until `Apply` is enabled (previews render first).
- **Apply one.** Choose `Apply`. `Deployed.` appears. `.cache/renders/take-a-hike-classic/flat-lay-01/black.png` and `listings/take-a-hike-classic/state.lock.json` exist. `← Back to editor` returns to a head whose pill reads `Deployed`.
- **Custom render.** `take-a-hike` has no samples, so its render is blocked (`Mockup photos print a sample's proof, and this listing has none yet.`) until a sample's proofs exist ([customisation](./editor-customisation.md)).
- **Batch.** On `/listings`, choose `Deploy changes: 2 to add`. Under `Review all changes`, open a `.batch-listing-row`: a dialog drawer with `Expand drawer` and `Close`. Choose the button named `Apply 2 listings` once enabled. `← Back to listings`, then `View batch result`.
- **Stale.** Edit `take-a-hike-classic`'s title in another tab after the review, then apply. The result reads `Batch partially applied.` with one listing stale.
- **Issues.** Write `template_positions: {gone: …}` (copy a real entry under a missing template name) into `take-a-hike-classic/listing.yaml` and reload the editor. `.issues` shows `Remove template_positions.gone`; choosing it removes the key.
- **Proof.** Screenshot the plan and the result, and list the render and lock files.

## Gotchas

- **A real run deploys a real draft.** `take-a-hike-classic` becomes a real Printify product published to an Etsy **draft** (`journeys/real_deploy_draft.py`, about 30s), and cleanup deletes both. `Publish on Etsy`, `apply --publish` and activation are refused by the guard, so the pill never reads `Live`, and publishing (which costs Etsy's listing fee) stays the seller's. A `--fake` run renders only; its Printify and Etsy stages report `Blocked`.
- `deploy-deleted-on-etsy`: `journeys/real_deleted_on_etsy.py` deploys `take-a-hike` (the real run seeds it a print-size sample) as a real draft, deletes that draft through the Etsy API (only the run's own listing passes the guard), plans again and drives `Create it again` (a new draft, deleted at cleanup), then deletes again and drives `Unlink`. After `Create it again`, wait for the callout to go before reading the new plan. Etsy's batch read answers a deleted listing with a 404, which the journey and cleanup read as gone. It needs a fresh live Etsy sign-in, since the run never refreshes it. Proven in `real-7`. A `--fake` run can't reach it.
- The result is marked seen 750ms after it shows. Wait 800ms before leaving if you will reattach.
- A small batch can finish before the Listings page polls, so `View batch progress` may never show. Wait for `View batch result`.
- `Waiting for backup` shows while a backup runs.
- Editing seed listings for `deploy-issues` changes them for later recipes; relaunch after.
