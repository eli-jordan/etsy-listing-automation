# Shell and Dashboard

The app shell frames every page: the sidebar names the shop and links each area, a badge on Custom orders counts the orders waiting on the seller, and a banner appears when backups need attention. The Dashboard at `/` sums up the listings by status and starts a new listing.

## Sub-features

- `shell-nav` reaches every area from the sidebar, and the active link is highlighted.
- `shell-badge` shows how many custom orders need the seller.
- `shell-backup-banner` warns when backups need attention, with a link to Admin's Backup section.
- `dashboard-stats` shows the Draft, Deployed, Live and Dirty counts.
- `dashboard-new` starts a new listing.

## How to get to it (user POV)

- Open the app's root URL (`/`).
- Choose any sidebar link: Dashboard `/`, Listings `/listings`, Custom orders `/orders`, Batches `/batches`, Listing Templates `/listing-templates`, Mockup Templates `/templates`, Admin `/admin` (in the footer).
- Choose the browser tab: its title reads `<page> · Listings`.

## Driving it with verify.py

Preconditions:

- A fresh launch: 7 orders need the seller (Needs a clearer photo, Pick a proof, Review revision, Buyer asked a question, Extra revision requested, Approve in Printify, Blocked).

- **Dashboard.** Open the root. Run `verify.py browser goto /` and `verify.py browser wait --role heading --name Dashboard`. Four stat cards read Draft, Deployed, Live and Dirty; both seeded listings are drafts.
- **Badge.** Read the Custom orders link. Run `verify.py browser wait --role link --name "Custom orders"` and `verify.py browser text --role link --name "Custom orders"`. It contains `7`; its badge's accessible name is `7 orders need you`. The count loads apart from the page, so wait for it.
- **Nav.** Choose each link. Run `verify.py browser click --role link --name "Listing Templates" --exact`. The URL becomes `/listing-templates` and the heading `Listing templates` appears.
- **New listing.** Run `verify.py browser goto /`, then `verify.py browser click --role button --name "+ New listing"`. The URL becomes `/listings/new` with an unnamed draft editor.
- **Proof.** Run `verify.py browser snapshot shell` and `verify.py browser screenshot shell`.

## Gotchas

- The badge renders only when the count is above 0, and it is hidden on phones.
- The badge reloads on window focus and when an order changes. After a status change in another tab, refocus or reload before asserting the count.
- Stat cards are plain text on desktop and links (`/listings?status=draft`) only on phones; see [phone](./phone.md).
- The backup banner (`Backups need attention.` with link `Open Backup`) and the Admin nav dot (`img "Backups need attention"`) appear only after a backup has failed. The seed has backups off, so neither shows on a fresh launch.
- An `IntakeAlert` with `Sync now` appears only after three failed Etsy syncs. The fake receipts never fail, so the run cannot show it without changing the doubles.
