# Listing editor head

The listing editor opens one listing in tabs: Variants, Pricing, Listing Images and Listing Details, plus Customisation and Buyer messages on custom listings. Its head shows the name, status and save state. The seller can rename the listing in place, use the actions menu, and start a deploy. `/listings/new` opens an unnamed draft that becomes a listing once named.

## Sub-features

- `editor-tabs` switches tabs, each with a count of its issues. Each listing remembers its open tab across a reload.
- `editor-rename` renames the listing by double-clicking its heading.
- `editor-actions` offers Create listing template, Delete or Mark for deletion, and the lifecycle actions.
- `editor-new` names a new draft into a listing.
- `editor-deploy` saves pending edits and opens the listing's deploy view.
- `editor-back-to-batch` shows a `Back to batch` crumb when the listing was opened from a batch.

## How to get to it (user POV)

- Choose a row on the Listings page.
- Choose a listing on a batch summary ([batches](./batches.md)), which opens `/listings/<name>?batch=<id>`; the head then has `Back to batch`.
- Choose `+ New listing` on the Dashboard or Listings page (`/listings/new`). A custom draft starts only from the typed URL `/listings/new?kind=custom`; no button links it.
- Open `/listings/<name>` directly.

## Driving it with verify.py

Preconditions:

- A fresh launch. Use `take-a-hike-classic` for stock behaviour and `take-a-hike` for custom.

- **Tabs.** Run `verify.py browser goto /listings/take-a-hike`. Six tabs show in `tablist "Listing sections"`: Variants, Pricing, Listing Images, Listing Details, Customisation and Buyer messages. Run `verify.py browser click --css ".tabs .line-tab" --text "Customisation"`: the regions `Buyer questions`, `Style`, `Proofs per order` and `Proof mockup` show, and `verify.py browser text --css ".tabs .line-tab[aria-selected=true]"` reads `Customisation`. `take-a-hike-classic` has only Variants, Pricing, Listing Images and Listing Details.
- **Tab memory.** With Customisation open, run `verify.py browser goto /listings/take-a-hike` again. Customisation is still the open tab.
- **Taken name.** In a journey, double-click `get_by_role("heading", name="take-a-hike-classic")`, fill `get_by_role("textbox", name="Listing name")` with `take-a-hike` and press Enter. Two alerts show, `that name is already taken` and `There is already a listing called “take-a-hike” — pick another name`; match the alert by its text. The URL is unchanged.
- **Rename.** In the same journey, fill the textbox with `trail-classic` and press Enter. The URL becomes `/listings/trail-classic`, and the folder moves: `listings/trail-classic/listing.yaml` exists.
- **New listing.** Run `verify.py browser goto /listings/new`, `verify.py browser fill --label "Listing name" --fill pet-portrait-tee` and `verify.py browser press Enter`. The URL becomes `/listings/pet-portrait-tee` and `listings/pet-portrait-tee/listing.yaml` is written (`media: []`).
- **Actions.** On a draft, `group "Actions"` holds `Create listing template` and `Delete`. Choose `Create listing template`. The URL becomes `/listing-templates/new?from_listing=<name>`; continue in [listing templates](./listing-templates.md).
- **Deploy.** Run `verify.py browser click --role button --name "Deploy changes →"`. It saves pending edits and opens `/listings/<name>/deploy`, which redirects to `/listings/deploy/<runId>?listing=<name>`; continue in [deploy](./deploy.md).
- **Proof.** Snapshot the head before and after, and read back the moved folder.

## Gotchas

- Tabs are `role=tab` buttons (class `line-tab`). Click them with `--css ".tabs .line-tab" --text "Listing Images"`: a tab's name includes its issue count (`Listing Details 3`), so an exact name never matches. The open tab is kept per listing in `sessionStorage` (`editor-view:listing:<name>:tab`), and the previewed colour in a separate slot, so a reload reopens the last tab. On desktop, `/listings/<name>/<section>` (for example `/listings/take-a-hike-classic/pricing`) opens with that tab selected. Phones have no tabs: the editor lists its sections as links (`Listing images`, `Listing details`, `Buyer messages` …), each opening `/listings/<name>/<section>`; see [phone](./phone.md).
- `/listings/new` has no heading until it is named: find the name field by its label, `Listing name`.
- Renaming moves the listing folder and its cached renders, previews, market data and AI proposal. Rename `take-a-hike-classic` in recipes, never `take-a-hike`: renaming `take-a-hike` leaves its orders on the old name (their listing still reads `take-a-hike`, the Listings row loses its orders button, and the order pages still link `take-a-hike`). Report that as a product bug if a check meets it; later recipes in this map also assume the seeded names.
- The head's deploy button changes with the listing's last run: `Deploy changes →`, `Deploying… View progress →`, `Deployed ✓ View result →` or `Deploy failed — view`. All but the first open the run's deploy view. On a phone the control is a round pin named `Deploy changes`.
- `Delete` reads `Mark for deletion` once the listing has an Etsy or Printify id; the other actions are `Retire`, `Un-retire`, `Undo mark for deletion` and `Renew`, each shown only when it applies.
- Deploy flushes autosave first and stays on the editor if the save failed.
- `group "Actions"` exists only on desktop; phones put the same actions in the `More actions` sheet ([phone](./phone.md)).
- `Open in Etsy` and `Open in Printify` show only with remote ids: after a real run's deploy ([deploy](./deploy.md)), never in a `--fake` run.
- `Mark reviewed` shows only on batch members; see [batches](./batches.md).
