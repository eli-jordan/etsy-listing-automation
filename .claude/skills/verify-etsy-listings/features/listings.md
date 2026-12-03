# Listings page

The Listings page lists every listing with its status. The seller can filter by kind (stock or custom) and status, search by name, see which listings are custom and how many of their orders need attention, delete or mark a listing for deletion, and start a deploy of every pending change.

## Sub-features

- `listings-filter` filters by Kind (All kinds, Stock, Custom designs) and Status, and searches by name; filters live in the URL (`?kind=`, `?status=`, `?q=`).
- `listings-custom-tag` marks custom listings with a `Custom` tag.
- `listings-orders-link` links a custom listing's open orders, with how many need the seller.
- `listings-delete` deletes a never-deployed listing, or marks a deployed one for deletion (with undo).
- `listings-deploy` starts a batch deploy of every candidate change.

## How to get to it (user POV)

- Choose `Listings` in the sidebar.
- Choose a Dashboard stat card on a phone (`/listings?status=draft`).
- Open `/listings?kind=custom` or another filtered URL directly.

## Driving it with verify.py

Preconditions:

- A fresh launch: `take-a-hike` (custom, 14 orders) and `take-a-hike-classic` (stock), both drafts.

- **List.** Run `verify.py browser goto /listings` and `verify.py browser wait --role heading --name Listings`. Two rows show, and the meta reads `2 shown`.
- **Kind filter.** Choose Custom designs. Run `verify.py browser select --label Kind --option "Custom designs"`. Only `take-a-hike` remains, carrying the `Custom` tag (`span.cls-kind`), and the URL has `?kind=custom`.
- **Search.** In a journey: `j.page.get_by_placeholder("Search listings…").fill("classic")`. Only `take-a-hike-classic` remains.
- **Orders link.** The custom row's orders button is named `<n> orders · 7 need you`. Click it (`j.page.get_by_role("button", name=re.compile(r"orders · \d+ need you"))`). The URL becomes `/orders?listing=take-a-hike`.
- **Delete.** On `take-a-hike-classic`'s row, choose `Delete`, then the dialog `Are you sure you want to delete take-a-hike-classic?` and its `Delete` button. The folder `listings/take-a-hike-classic/` is gone; check with `(j.workspace / "listings" / "take-a-hike-classic").exists()`.
- **Deploy changes.** Run `verify.py browser click --role button --name "Deploy changes: 2 to add"`. The URL becomes `/listings/deploy/<runId>` with the heading `Review all changes`. Continue in [deploy](./deploy.md).
- **Proof.** Snapshot and screenshot the filtered list, and read back the deleted folder.

## Gotchas

- `Delete` turns into `Mark for deletion` once a listing has Printify or Etsy ids (a `state.lock.json` with remote ids). In a real run, deploy `take-a-hike-classic` first ([deploy](./deploy.md)); marking it then shows `Pending delete` and `Undo mark for delete`, and deploying the deletion removes the run's own Printify product and Etsy draft through the guards. A `--fake` run never gets remote ids, so there these are `verified-unreachable`.
- Rows are buttons named by the listing (`get_by_role("button", name="take-a-hike", exact=True)`). `exact=True` matters because `take-a-hike-classic` also matches.
- The order counts are fetched only when a custom row exists. They load after the rows, so wait for the button.
- The page polls every 500ms while a workspace deploy runs.
- Deleting `take-a-hike` deletes the listing all 14 orders point at. Delete only `take-a-hike-classic`, or relaunch afterwards.
