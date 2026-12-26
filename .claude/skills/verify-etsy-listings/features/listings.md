# Listings page

The Listings page lists every listing with its status. The seller can filter by status and type (stock or custom), search by name, see which listings are custom and how many of their orders need attention, delete or mark a listing for deletion, and start a deploy of every pending change.

## Sub-features

- `listings-filter` filters by Status and Type (Any, Stock, Custom) in the `Filter listings` dialog, shown as chips in the search field, and searches by name. A phone has both in its `Find listings` sheet ([phone](./phone.md)). The filters and the search live in the URL (`?status=`, `?type=`, `?q=`) on desktop and phone.
- `listings-custom-tag` marks custom listings with a `Custom` tag.
- `listings-orders-link` links a custom listing's open orders, with how many need the seller.
- `listings-delete` deletes a never-deployed listing, or marks a deployed one for deletion (with undo).
- `listings-deploy` starts a batch deploy of every candidate change.
- `listings-resume` returns to a workspace deploy that is running or unseen (`Planning… · View batch progress →`, `Review ready · View batch review →`).
- `listings-lifecycle` offers Retire, Un-retire and Renew on a row, and Etsy and Printify links, once the listing has remote ids.
- `listings-new` starts a new listing (`+ New listing` → `/listings/new`).

## How to get to it (user POV)

- Choose `Listings` in the sidebar.
- Choose a Dashboard stat card on a phone (`/listings?status=draft`).
- Open `/listings?type=custom` or another filtered URL directly.

## Driving it with verify.py

Preconditions:

- A fresh launch: `take-a-hike` (custom, 16 seeded orders, 15 of them open and 10 needing the seller) and `take-a-hike-classic` (stock), both drafts.
- Run the recipes in this order: Deploy changes before Delete, and Delete last, since deleting `take-a-hike-classic` leaves only the custom listing, which has nothing to deploy.

- **List.** Run `verify.py browser goto /listings` and `verify.py browser wait --role heading --name Listings`. Two rows show, and the meta reads `2 shown`.
- **Type filter.** Run `verify.py browser click --role button --name Filters`. The dialog `Filter listings` holds radiogroups `Status` (Any, Draft) and `Type` (Any, Stock, Custom), each option with its count. Run `verify.py browser click --role radio --name Custom --within radiogroup Type`, then `verify.py browser press Escape`. Only `take-a-hike` remains, carrying the `Custom` tag (`get_by_text("Custom", exact=True)`); the search field shows chip `type:custom` (remove button `Remove type:custom`), the button reads `Filters (1 on)`, the meta `1 shown`, and the URL `/listings?type=custom`. Typing `type:custom ` in the search does the same.
- **Search.** In a journey: `j.page.get_by_role("searchbox", name="Search listings").fill("classic")`. Only `take-a-hike-classic` remains; the meta reads `1 shown` and the URL `/listings?q=classic`. A search that matches nothing shows `No listings match.`
- **Orders link.** The custom row's orders button is named `15 orders · 10 need you` (it shows `15 orders` and `10 need you` on two lines). Run `verify.py browser click --role button --name "15 orders · 10 need you"`. The URL becomes `/orders?listing=take-a-hike`.
- **Deploy changes.** The button shows `Deploy changes` with `+2` and is named `Deploy changes: 2 to add`; its `Candidate changes` tooltip lists the names. Run `verify.py browser click --role button --name "Deploy changes: 2 to add"`. The URL becomes `/listings/deploy/<runId>`; the heading reads `Planning all listings…`, then `Review all changes`. Continue in [deploy](./deploy.md).
- **Delete.** On `take-a-hike-classic`'s row, choose `Delete`, then the dialog `Are you sure you want to delete take-a-hike-classic?` and its `Delete` button. The folder `listings/take-a-hike-classic/` is gone; check with `(j.workspace / "listings" / "take-a-hike-classic").exists()`.
- **Proof.** Snapshot and screenshot the filtered list, and read back the deleted folder.

## Gotchas

- `Delete` turns into `Mark for deletion` once a listing has Printify or Etsy ids (a `state.lock.json` with remote ids). In a real run, deploy `take-a-hike-classic` first ([deploy](./deploy.md)); marking it then shows `Pending delete` and `Undo mark for delete`, and deploying the deletion removes the run's own Printify product and Etsy draft through the guards. A `--fake` run never gets remote ids, so there these are `verified-unreachable`.
- Rows are buttons named by the listing (`get_by_role("button", name="take-a-hike", exact=True)`). `exact=True` matters because `take-a-hike-classic` also matches.
- The order counts are fetched only when a custom row exists. They load after the rows, so wait for the button.
- `Deploy changes` counts only what is pending: after `take-a-hike-classic` is deployed or deleted, the review reads `Everything is up to date.` with no Apply, because the custom listing's stages are all blocked until it has samples.
- The page polls every 500ms while a workspace deploy runs.
- The search field's placeholder changes once a chip is on, so find it by its role and name, never the placeholder.
- On a phone the rows are cards in `list "Listings"`: swipe a card left (scroll it into view first) to reveal `Delete` (or `Mark for deletion`), and Etsy and Printify once deployed; see [phone](./phone.md).
- Deleting `take-a-hike` deletes the listing all 16 orders point at. Delete only `take-a-hike-classic`, or relaunch afterwards.
