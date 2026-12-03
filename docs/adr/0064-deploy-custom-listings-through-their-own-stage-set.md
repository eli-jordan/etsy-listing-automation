# ADR-0064: Deploy custom listings through their own stage set

Status: accepted. First recorded 2026-12-02. Supersedes ADR-0029 for listings
with `kind: custom`; amends ADR-0001, ADR-0026 and ADR-0028.

A custom listing can't be a Printify-synced listing: Printify's API cannot
change the art on an imported order, so each order needs its own print file.
The app therefore creates and maintains custom listings on Etsy itself. They
still go through plan/apply: the engine picks its stage list by `kind`, and
`kind: custom` gets `Render → EtsyDraft → EtsyInventory → EtsyProperties →
EtsyPersonalization → EtsyListing → EtsyMedia → EtsyVideos`. `EtsyDraft` mints
`etsy_listing_id` with `createDraftListing`, which Printify publish does for
stock listings. `EtsyProperties` (added 2026-12-03) sets the listing attributes
Printify's sync sets on a stock listing, with `updateListingProperty`.

**Why one engine.** A separate coordinator would have been quicker to start,
but it would give listings two ways to reach Etsy, with different dirty
checks, retire paths and lockfile rules. One engine keeps the Deploy button,
the lockfile and retire the same for both kinds.

**What it changes.**
- ADR-0029 (never call `updateListingInventory`) no longer holds for custom
  listings: the app writes their size × colour inventory and reads it back.
- ADR-0001 (Printify creates the listing) holds for stock listings only.
- ADR-0028: the production partner is found by the garment profile's provider
  name; the stage refuses until the seller adds a missing partner in Shop
  Manager, and reads every write back because Etsy accepts an unknown id
  silently.
- ADR-0026: the app creates the one 3 to 7 day processing profile custom
  listings share, with `shops_w`, and adds `transactions_r` and
  `transactions_w` to read receipts and post tracking. Shipping profiles stay
  in Shop Manager. Deleting a custom listing calls Etsy's `deleteListing`,
  since no Printify cascade removes it, so the app also asks for `listings_d`
  (added 2026-12-02 with the custom stage set). A token granted before keeps
  working; only deleting a custom listing needs the seller to run `auth` again.

`kind` is explicit in `listing.yaml` rather than inferred from the `custom:`
block, so the kind is visible at a glance and a custom listing missing its
block fails validation instead of deploying as stock.
