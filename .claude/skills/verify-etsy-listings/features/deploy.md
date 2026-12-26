# Plan and deploy

Deploy shows what applying a listing would change (renders, the Printify product, the Etsy listing and its media) and applies it on request, for one listing or for every pending change at once. An issues banner in the editor lists what must be fixed before deploying. When a custom listing was deleted on Etsy, the deploy view offers to create it again or unlink it.

## Sub-features

- `deploy-single` plans one listing, applies it, and reattaches to the run from the editor.
- `deploy-batch` plans every candidate listing, opens a listing's changes in a drawer and applies them all, skipping a listing edited after review as stale.
- `deploy-issues` lists blocking issues and warnings above the editor's tabs, with Fix and Remove actions.
- `deploy-deleted-on-etsy` offers `Create it again` and `Unlink` for a custom listing Etsy no longer has.

## How to get to it (user POV)

- Choose `Deploy changes →` in a listing's editor head (`Deploy →` on a phone). `/listings/<name>/deploy` only redirects to `/listings/deploy/<runId>?listing=<name>`, the review page with that listing's drawer open.
- Choose `Deploy changes: <n> to add` on the Listings page (`/listings/deploy/<runId>`, heading `Review all changes`).
- Choose `Deploy approved (<n>)` on a batch summary (heading `Review batch changes`).
- Choose `Deploying… View progress →`, `Deployed ✓ View result →` or `Deploy failed — view` in the editor head while a run exists (`Deploying… →` / `Deployed ✓ →` on a phone).
- Choose the Listings page's reattach button while a workspace run is running or unseen: `Deploying… · View batch progress →`, `Deployed ✓ · View batch result →` or `Review ready · View batch review →`.

## Driving it with verify.py

Preconditions:

- A fresh launch. In a `--fake` run deploy has no Printify or Etsy client: render runs for real, and the Printify and Etsy stages report `Blocked` (no shop ids).
- Run the batch recipe before any single deploy: once `take-a-hike-classic` is deployed, only the custom listing is left and the batch review reads `Everything is up to date.` with no Apply.

- **Batch.** On `/listings`, run `verify.py browser click --role button --name "Deploy changes: 2 to add"`. The URL becomes `/listings/deploy/<runId>`; the heading reads `Planning all listings…`, then `Review all changes`, with one `.batch-listing-row` per listing (`take-a-hike` shows `Blocked`). Open a row: a dialog drawer with `Expand drawer` and `Close`. The Apply button is named `Apply 1 listing` (`take-a-hike` is left out, since all its stages are blocked); choose it once enabled. The heading becomes `Batch result`, with `All planned work finished.`, `1 listing succeeded · 1 listing blocked` and the overall run stages; `listings/take-a-hike-classic/state.lock.json` exists. `← Back to listings` returns.
- **Stale.** In a fresh run, edit `take-a-hike-classic`'s title in another tab after the review, then apply. The result reads `Some listings became stale.`
- **Plan one.** Open `/listings/take-a-hike-classic` and choose `Deploy changes →`. The URL becomes `/listings/deploy/<runId>?listing=take-a-hike-classic`: heading `Deploy`, and `dialog "take-a-hike-classic"` holds the `Render mockups` and `Blocked` stages. Wait until `Apply 1 listing` is enabled (previews render first).
- **Apply one.** Choose `Apply 1 listing`. A callout starting `Deployed.` appears in the drawer. `.cache/renders/take-a-hike-classic/flat-lay-01/black.png` and `listings/take-a-hike-classic/state.lock.json` exist. `← Back to editor` returns to a head whose pill reads `Deployed`.
- **Custom render.** `take-a-hike` has no samples in a `--fake` run, so its render is blocked (`Mockup photos print a sample's proof, and this listing has none yet.`) until a sample's proofs exist ([customisation](./editor-customisation.md)).
- **Issues.** The seed has no `template_positions`, so first save one (the Position step in [Listing Images](./editor-images.md)). Then copy that entry in `take-a-hike-classic/listing.yaml` under a missing template name (`template_positions: {gone: …}`) and reload the editor. `.issues` shows a button reading `Remove`, named `Remove template_positions.gone`; choosing it removes the key. Other issues offer `Fix →` (named `Fix: <message>`, it opens the issue's tab), or read `Below` when that tab is already open.
- **Proof.** Screenshot the plan and the result, and list the render and lock files.

## Gotchas

- **A real run deploys a real draft.** `take-a-hike-classic` becomes a real Printify product published to an Etsy **draft** (`journeys/real_deploy_draft.py`, about 30s), and cleanup deletes both. In a real run the review's footer has a `Publish on Etsy` (`Publish new listings on Etsy` for a batch) checkbox, hint `Off: it stays an Etsy draft for you to publish yourself.`; leave it unchecked. `Publish on Etsy`, `apply --publish` and activation are refused by the guard, so the pill never reads `Live`, and publishing (which costs Etsy's listing fee) stays the seller's. A `--fake` run renders only, shows no publish checkbox, and its Printify and Etsy stages report `Blocked`.
- `deploy-deleted-on-etsy`: `journeys/real_deleted_on_etsy.py` deploys `take-a-hike` (the real run seeds it a print-size sample) as a real draft, deletes that draft through the Etsy API (only the run's own listing passes the guard), plans again and drives `Create it again` (a new draft, deleted at cleanup), then deletes again and drives `Unlink`. After `Create it again`, wait for the callout to go before reading the new plan. Etsy's batch read answers a deleted listing with a 404, which the journey and cleanup read as gone. It needs a fresh live Etsy sign-in, since the run never refreshes it. Proven in `real-7`. A `--fake` run can't reach it.
- The Apply count names only the listings that can apply: the `to add` count includes `take-a-hike`, which never applies without samples, so with three batch drafts and `take-a-hike-classic` pending, `Deploy changes: 5 to add` leads to `Apply 4 listings`.
- The result is marked seen 750ms after it shows. Wait 800ms before leaving if you will reattach.
- A small batch can finish before the Listings page polls, so `View batch progress` may never show. Wait for `View batch result`.
- `Waiting for backup` shows while a backup runs.
- Editing seed listings for `deploy-issues` changes them for later recipes; relaunch after.
- `Remove` shows only for a removable template position. On a phone the issues fold behind `Show` / `Hide`.
