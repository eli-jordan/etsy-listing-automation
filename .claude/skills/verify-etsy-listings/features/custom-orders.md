# Custom orders page

The Custom orders page lists every order on a custom listing, grouped into Needs you, Waiting and Done, with each order's status and next step. The seller can search by order number, buyer or pet name, filter to one listing, and sync with Etsy to take in new orders.

## Sub-features

- `orders-groups` groups orders into the `Needs you`, `Waiting` and `Done` regions, one row per order.
- `orders-search` matches the receipt, the buyer's first name and the buyer's text answers.
- `orders-filter` narrows the list to one custom listing.
- `orders-sync` takes in new paid receipts and cancellations from Etsy, and shows when it last synced.
- `orders-open` opens an order from its row.

## How to get to it (user POV)

- Choose `Custom orders` in the sidebar (`/orders`).
- Choose a custom listing's orders link on the Listings page (`/orders?listing=take-a-hike`).
- Choose `Custom orders` (the back link) on an order page.

## Driving it with verify.py

Preconditions:

- A fresh launch with the 14 seeded orders. Needs you holds 7 (Needs a clearer photo, Pick a proof, Review revision, Buyer asked a question, Extra revision requested, Approve in Printify, Blocked). Waiting holds 5 (Generating, Proof sent, Preparing print, In production, No reply yet). Done holds 2 (Shipped, Cancelled).

- **Groups.** Run `verify.py browser goto /orders` and `verify.py browser wait --role region --name "Needs you"`. Region `Needs you` holds a row with `#4271093384`, and region `Waiting` a row for Tomas with `Preparing print`.
- **Search.** In a journey: `j.page.get_by_placeholder("Search by order, buyer or pet…").fill("Biscuit")`. Only Hannah's row is left. `zzz` shows `No orders match.`
- **Filter.** Run `verify.py browser select --label Listing --option take-a-hike`. The URL carries `listing=take-a-hike`, and every row stays.
- **Open.** In a journey: `j.page.get_by_role("region", name="Needs you").get_by_role("row").filter(has_text="Hannah").get_by_text("Pick a proof").click()`. The URL becomes `/orders/4271093384` with heading `#4271093384`.
- **Sync.** Run `verify.py browser click --role button --name "Sync orders"`. It reads `Syncing…`, then the meta reads `Synced with Etsy a moment ago`.
- **Proof.** Snapshot the grouped list, and screenshot the filtered and searched states.

## Gotchas

- Sync never takes in a real order: in a real run the receipt guard answers that nothing changed, and in a `--fake` run the fake receipts are empty. Taking in a real buyer's order is refused by design (no real buyer's data enters a run), and so are the print-file and Printify order jobs that would follow it.
- The search box has no label; use its placeholder.
- After three failed syncs an intake alert with `Sync now` appears. Neither mode's receipts fail, so a run cannot show it.
- A separate alert appears when the extension read nothing from Etsy; it needs extension health reports, which only [the extension](./extension.md) produces.
- Wait for the rows rather than for network idle: the list reloads on focus and on order changes.
