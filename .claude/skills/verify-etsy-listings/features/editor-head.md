# Listing editor head

The listing editor opens one listing in tabs (Variants, Pricing, Listing Images, Listing Details, and Customisation on custom listings). Its head shows the name, status and save state. The seller can rename the listing in place, use the actions menu, and start a deploy. `/listings/new` opens an unnamed draft that becomes a listing once named.

## Sub-features

- `editor-tabs` switches tabs, each with a count of its issues. The open tab survives a reload.
- `editor-rename` renames the listing by double-clicking its heading.
- `editor-actions` offers Create listing template, Delete or Mark for deletion, and the lifecycle actions.
- `editor-new` names a new draft into a listing.
- `editor-deploy` saves pending edits and opens the listing's deploy view.

## How to get to it (user POV)

- Choose a row on the Listings page.
- Choose `+ New listing` on the Dashboard or Listings page (`/listings/new`). `?kind=custom` starts a custom draft.
- Open `/listings/<name>` directly.

## Driving it with verify.py

Preconditions:

- A fresh launch. Use `take-a-hike-classic` for stock behaviour and `take-a-hike` for custom.

- **Tabs.** Run `verify.py browser goto /listings/take-a-hike` and `verify.py browser click --css ".tabs .seg-opt" --text "Customisation"`. The Customisation tab shows the regions `Buyer questions`, `Style`, `Proofs per order` and `Proof mockup`. On `take-a-hike-classic` there is no Customisation tab.
- **Rename.** In a journey, double-click `get_by_role("heading", name="take-a-hike-classic")`, fill `get_by_role("textbox", name="Listing name")` with `trail-classic` and press Enter. The URL becomes `/listings/trail-classic`, and `listings/trail-classic/listing.yaml` exists.
- **Taken name.** Rename to `take-a-hike` instead. An alert reads `that name is already taken`, and the URL is unchanged.
- **New listing.** Run `verify.py browser goto /listings/new`, fill the name heading's textbox with `pet-portrait-tee` and press Enter. `listings/pet-portrait-tee/listing.yaml` is written (`media: []`).
- **Actions.** In `group "Actions"`, choose `Create listing template`. The URL becomes `/listing-templates/new?from_listing=<name>`; continue in [listing templates](./listing-templates.md).
- **Deploy.** Run `verify.py browser click --role button --name "Deploy changes →"`. The URL becomes `/listings/<name>/deploy`; continue in [deploy](./deploy.md).
- **Proof.** Snapshot the head before and after, and read back the moved folder.

## Gotchas

- Tabs have no ARIA role. Click them with `--css ".tabs .seg-opt" --text "Listing Images"`: a tab's label includes its issue count (`Listing Details 3`), so exact text never matches. The tab and the previewed colour are kept in `sessionStorage`, so a reload reopens the last tab.
- Renaming moves the listing folder and `.cache/renders/<name>`. Renaming `take-a-hike` breaks nothing (orders follow), but later recipes in this map assume the seeded names, so rename `take-a-hike-classic` or relaunch.
- Deploy flushes autosave first and stays on the editor if the save failed.
- `Open in Etsy` and `Open in Printify` show only with remote ids: after a real run's deploy ([deploy](./deploy.md)), never in a `--fake` run.
- `Mark reviewed` shows only on batch members; see [batches](./batches.md).
