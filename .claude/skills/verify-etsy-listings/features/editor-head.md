# Listing editor head

The listing editor opens one listing in tabs: Variants, Pricing, Listing Images and Listing Details, plus Customisation and Buyer messages on custom listings. Its head shows the name, status and save state. The seller can rename the listing in place, use the actions menu, and start a deploy. `/listings/new` opens an unnamed draft that becomes a listing once named.

## Sub-features

- `editor-tabs` switches tabs, each with a count of its issues. The open tab survives a reload.
- `editor-rename` renames the listing by double-clicking its heading.
- `editor-actions` offers Create listing template, Delete or Mark for deletion, and the lifecycle actions.
- `editor-new` names a new draft into a listing.
- `editor-deploy` saves pending edits and opens the listing's deploy view.

## How to get to it (user POV)

- Choose a row on the Listings page.
- Choose `+ New listing` on the Dashboard or Listings page (`/listings/new`). A custom draft starts only from the typed URL `/listings/new?kind=custom`; no button links it.
- Open `/listings/<name>` directly.

## Driving it with verify.py

Preconditions:

- A fresh launch. Use `take-a-hike-classic` for stock behaviour and `take-a-hike` for custom.

- **Tabs.** Run `verify.py browser goto /listings/take-a-hike`. Six tabs show: Variants, Pricing, Listing Images, Listing Details, Customisation and Buyer messages. Run `verify.py browser click --css ".tabs .seg-opt" --text "Customisation"`: the regions `Buyer questions`, `Style`, `Proofs per order` and `Proof mockup` show. `take-a-hike-classic` has only the first four tabs.
- **Tab memory.** With Customisation open, run `verify.py browser goto /listings/take-a-hike` again. Customisation is still the open tab.
- **Taken name.** In a journey, double-click `get_by_role("heading", name="take-a-hike-classic")`, fill `get_by_role("textbox", name="Listing name")` with `take-a-hike` and press Enter. An alert reads `that name is already taken`, and the URL is unchanged.
- **Rename.** In the same journey, fill the textbox with `trail-classic` and press Enter. The URL becomes `/listings/trail-classic`, and `listings/trail-classic/listing.yaml` exists.
- **New listing.** Run `verify.py browser goto /listings/new`, `verify.py browser fill --label "Listing name" --fill pet-portrait-tee` and `verify.py browser press Enter`. `listings/pet-portrait-tee/listing.yaml` is written (`media: []`).
- **Actions.** In `group "Actions"` (`Create listing template`, `Delete`), choose `Create listing template`. The URL becomes `/listing-templates/new?from_listing=<name>`; continue in [listing templates](./listing-templates.md).
- **Deploy.** Run `verify.py browser click --role button --name "Deploy changes →"`. The URL becomes `/listings/<name>/deploy`; continue in [deploy](./deploy.md).
- **Proof.** Snapshot the head before and after, and read back the moved folder.

## Gotchas

- Tabs have no ARIA role. Click them with `--css ".tabs .seg-opt" --text "Listing Images"`: a tab's label includes its issue count (`Listing Details 3`), so exact text never matches. The tab and the previewed colour are kept in `sessionStorage`, so a reload reopens the last tab. On phones Buyer messages is labelled `Messages`.
- `/listings/new` has no heading until it is named: find the name field by its label, `Listing name`.
- Renaming moves the listing folder and its cached renders, previews, market data and AI proposal. Rename `take-a-hike-classic` in recipes, never `take-a-hike`: renaming `take-a-hike` leaves its orders on the old name (their listing still reads `take-a-hike`, the Listings row loses its orders button, and the order pages still link `take-a-hike`). Report that as a product bug if a check meets it; later recipes in this map also assume the seeded names.
- The head's deploy button changes with the listing's last run: `Deploy changes →`, `Deploying… View progress →`, `Deployed ✓ View result →` or `Deploy failed — view`. All but the first open the run's deploy view.
- Deploy flushes autosave first and stays on the editor if the save failed.
- `group "Actions"` exists only on desktop; phones put the same actions in the `More actions` sheet ([phone](./phone.md)).
- `Open in Etsy` and `Open in Printify` show only with remote ids: after a real run's deploy ([deploy](./deploy.md)), never in a `--fake` run.
- `Mark reviewed` shows only on batch members; see [batches](./batches.md).
