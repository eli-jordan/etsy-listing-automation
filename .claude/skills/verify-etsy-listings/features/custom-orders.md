# Orders page

The Orders page lists every Etsy receipt, custom and regular (stock), grouped into Needs you, Waiting and Done, with each order's status, next step and ship-by date. The seller can search by order, buyer, item or pet, filter by status, type and custom listing, and sync with Etsy to take in new orders. A row whose next step sends the buyer a drafted message links to it with `Review & send`; once the seller approves it, the row moves to Waiting and says how the message is going. A second tab, Follow-up messages, holds the follow-up messages: the ship-by note sent when the seller moves the date, and the messages sent after an order ships.

## Sub-features

- `orders-groups` groups orders into the `Needs you`, `Waiting` and `Done` regions, one row per order, with columns Order, Status, Next and Ship by.
- `orders-search` matches the receipt, the buyer's first name, the item and the buyer's text answers.
- `orders-filter` narrows the list by status, type (custom or regular) and custom listing, as chips kept in the URL.
- `orders-ship-by` shows each order's ship-by date (`On time`, `<n> days early`, `<n> days late`, `At risk`) and links `Move the ship-by date`.
- `orders-sync` takes in new paid receipts and cancellations from Etsy, and shows when it last synced.
- `orders-follow-ups` (tab `Follow-up messages`) sets who signs follow-up messages and turns each one on or off.
- `orders-open` opens an order from its row.
- `orders-send` shows, in the Next column, `Review & send` (to `/orders/<receipt>#outgoing`) for a step that sends a message, `Mark as sent` on a due follow-up, and for an approved message `<Kind> on its way to <name>` with a line such as `Approved, sending soon`; a send that failed for good brings the order back to Needs you.

## How to get to it (user POV)

- Choose `Orders` in the sidebar (`/orders`).
- Choose a custom listing's orders button on the Listings page (`15 orders · 10 need you`, to `/orders?listing=take-a-hike`).
- Choose `Orders` (the back link) on an order page.
- Choose tab `Follow-up messages` (`/orders?tab=messages`).

## Driving it with verify.py

Preconditions:

- A fresh launch with the 16 seeded orders, all custom. Needs you holds 10 (Needs a clearer photo, Pick a proof, Review revision, Buyer asked a question, Extra revision requested, Approve in Printify, Shipped (its shipped note is due), Blocked, and Kim's and Lou's orders blocked on their print file). Waiting holds 5 (Generating, Proof sent, Preparing print, In production, and Kai's No reply yet, whose tag reads `Proof sent`). Done holds 1 (Cancelled).

- **Head.** Run `verify.py browser goto /orders`. Heading `Orders`, meta `Not synced with Etsy yet` (or `Synced with Etsy <ago>`), button `Sync orders`, and tabs `Orders` (with the needs-you count) and `Follow-up messages`.
- **Groups.** Run `verify.py browser wait --role region --name "Needs you"`. Region `Needs you` holds a row with `#4271093384` and Mei's Shipped row, and region `Waiting` a row for Tomas with `Preparing print`. Mei's Ship by cell reads `Shipped <date> · 7 days early`.
- **Search.** In a journey: `j.page.get_by_role("searchbox", name="Search orders").fill("Biscuit")` (placeholder `Search by order, buyer, item or pet…`). Only Hannah's row is left and the URL gains `?q=Biscuit`. `zzz` shows `No orders match.`
- **Filter.** Choose `Filters`. Dialog `Filter orders` has radiogroups `Status` (`Any 16`, `Needs you 10`, `Waiting 5`, `Done 1`), `Type` (`Any`, `Custom`) and `Custom listing` (`Any`, `take-a-hike`). Choose `take-a-hike`: chip `listing:take-a-hike` shows, every row stays (all orders are on `take-a-hike`), and the URL gains `?listing=take-a-hike`. `Remove listing:take-a-hike` clears it.
- **Follow-up messages.** Choose tab `Follow-up messages`. The URL gains `?tab=messages`, and the tab shows `Sign messages as` and the messages `Ship-by date extended`, `Shipped`, `Delivered check-in` and `Review request`, each On or Off.
- **Review and send.** In region `Needs you`, Mei's row has link `Review & send` and button `Mark as sent`. Choose `Review & send`: the URL becomes `/orders/4271093394#outgoing` with `listitem "Message to send"` in view; choose its `Send`. Back on `/orders`, Mei's row is in region `Waiting`, reading `Shipped note on its way`, `Shipped note on its way to Mei` and `Approved, sending soon`; tab `Orders` and the sidebar badge (`9 orders need you`) drop by one, and `j.outbox(4271093394)["state"]` is `approved`.
- **Open.** In a journey: `j.page.get_by_role("region", name="Needs you").get_by_role("row").filter(has_text="Hannah").get_by_text("Pick a proof").click()`. The URL becomes `/orders/4271093384` with heading `#4271093384`.
- **Sync.** Run `verify.py browser click --role button --name "Sync orders"`. In a `--fake` run it reads `Syncing…`, then the meta reads `Synced with Etsy a moment ago`. In a real run an alert reads `This server doesn't sync orders.`
- **Proof.** Snapshot the grouped list, and screenshot the filtered and searched states.

## Gotchas

- Sync never takes in a real order: a real run's server takes in no receipts, so Sync answers with the alert above, and in a `--fake` run the fake receipts are empty. Taking in a real buyer's order is refused by design (no real buyer's data enters a run), and so are the print-file and Printify order jobs that would follow it.
- The seed has no regular (stock) orders, so `Type: Regular`, regular rows and the regular order page can't be reached without seeding one (`tests/support/orders.py` `seed_regular_order`); report them `verified-unreachable` otherwise.
- Done folds after 8 rows behind `Show all <n> finished`; the seed's one Done order never shows it.
- On a phone a bare `/orders` shows only Needs you, and the search and filters are in the `Find orders` sheet ([phone](./phone.md)).
- After three failed syncs an intake alert with `Sync now` appears. Neither mode's receipts fail, so a run cannot show it.
- A separate alert appears when the extension read nothing from Etsy; it needs extension health reports, which only [the extension](./extension.md) produces.
- Wait for the rows rather than for network idle: the list reloads on focus and on order changes.
- The other message lines (`Sending…`, `Not sent yet, trying again`, `Sent, checking Etsy`, `Not sent: open the order`) need an extension: in a `--extension` run the row follows a message through `Sending…` and `Not sent yet, trying again` to `Not sent: open the order` after 30 minutes, but never `Sent, checking Etsy` (see [extension](./extension.md)).
- Sending Mei's note changes the seed: run it last or in its own run.
