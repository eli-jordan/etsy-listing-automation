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
- Choose the browser tab: its title reads `<page> · Listings` (`Dashboard · Listings` on the root).

## Driving it with verify.py

Preconditions:

- A fresh launch: 9 of the 16 seeded orders need the seller (Needs a clearer photo, Pick a proof, Review revision, Buyer asked a question, Extra revision requested, Approve in Printify, Blocked, and Kim's and Lou's orders blocked on their print file).

- **Dashboard.** Open the root. Run `verify.py browser goto /`, `verify.py browser wait --role heading --name Dashboard` and `verify.py browser text --role main`. Four stat cards read Draft, Deployed, Live and Dirty (shown upper-case, as `DRAFT 2`); both seeded listings are drafts.
- **Badge.** Read the Custom orders link. Run `verify.py browser wait --role link --name "Custom orders"` and `verify.py browser text --role link --name "Custom orders"`. The text reads `Custom orders` then `9`. The count loads apart from the page, so read it again if it is missing.
- **Nav.** Choose each link. Run `verify.py browser click --role link --name "Listing Templates" --exact`. The URL becomes `/listing-templates` and the heading `Listing templates` appears.
- **New listing.** Run `verify.py browser goto /`, then `verify.py browser click --role button --name "+ New listing"`. The URL becomes `/listings/new` with an unnamed draft editor.
- **Proof.** Run `verify.py browser snapshot shell` and `verify.py browser screenshot shell`.

## Gotchas

- The badge renders only when the count is above 0, and it is hidden on phones. On desktop it has no accessible name of its own, so assert the link's text, not a `9 orders need you` name.
- The badge reloads on window focus and when an order changes. After a status change in another tab, refocus or reload before asserting the count.
- Stat cards are plain text on desktop and links (`/listings?status=draft`) only on phones; see [phone](./phone.md).
- The backup banner (`Backups need attention.` with link `Open Backup`) and the Admin nav dot (`img "Backups need attention"`) appear only after a backup has failed, and the banner is hidden on `/admin`. The seed has backups off and in-memory restic never fails on its own, so neither shows in a run: report them `verified-unreachable`.
- An `IntakeAlert` with `Sync now` appears only after three failed Etsy syncs. Neither mode's receipts fail, so a run cannot show it.
