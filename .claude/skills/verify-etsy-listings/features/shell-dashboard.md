# Shell and Dashboard

The app shell frames every page: the sidebar names the shop and links each area, a badge on Orders counts the orders waiting on the seller, and a banner appears when backups need attention. The Dashboard at `/` sums up the listings by status and starts a new listing.

## Sub-features

- `shell-nav` reaches every area from the sidebar, and the active link is highlighted.
- `shell-badge` shows how many orders need the seller. An order whose approved message is on its way stops counting until the message is read back, or until its send fails for good.
- `shell-backup-banner` warns when backups need attention, with a link to Admin's Backup section (`/admin?section=backup`).
- `dashboard-stats` shows the Draft, Deployed, Live and Dirty counts.
- `dashboard-new` starts a new listing.

## How to get to it (user POV)

- Open the app's root URL (`/`).
- Choose any sidebar link: Dashboard `/`, Listings `/listings`, Orders `/orders`, Batches `/batches`, Listing Templates `/listing-templates`, Mockup Templates `/templates`, Graphic components `/graphic-components`, Admin `/admin` (in the footer).
- Choose the browser tab: its title reads `<page> · Listings` (`Dashboard · Listings` on the root).

## Driving it with verify.py

Preconditions:

- A fresh launch: 10 of the 16 seeded orders need the seller (Needs a clearer photo, Pick a proof, Review revision, Buyer asked a question, Extra revision requested, Approve in Printify, Blocked, Kim's and Lou's orders blocked on their print file, and Mei's Shipped order, whose shipped note is due).

- **Dashboard.** Open the root. Run `verify.py browser goto /`, `verify.py browser wait --role heading --name Dashboard` and `verify.py browser text --role main`. Four stat cards read `DRAFT 2 not applied yet`, `DEPLOYED 0 applied — publish on Etsy`, `LIVE 0 published on Etsy` and `DIRTY 0 live, but edited since`; both seeded listings are drafts. The tab title is `Dashboard · Listings`.
- **Badge.** Wait for the badge, then read the Orders link. Run `verify.py browser wait --label "10 orders need you"` and `verify.py browser text --role link --name Orders`. The text reads `Orders` then `10`.
- **Nav.** Choose each link. Run `verify.py browser click --role link --name "Listing Templates" --exact`. The URL becomes `/listing-templates` and the heading `Listing templates` appears. `verify.py browser click --role link --name "Graphic components" --exact` opens `/graphic-components`, title `Graphic components · Listings`.
- **New listing.** Run `verify.py browser goto /`, then `verify.py browser click --role button --name "+ New listing"`. The URL becomes `/listings/new` with an unnamed draft editor.
- **Proof.** Run `verify.py browser snapshot shell` and `verify.py browser screenshot shell`.

## Gotchas

- The badge renders only when the count is above 0, and it appears a moment after the page: wait for it before reading the count. Its `aria-label` (`10 orders need you`) joins the link's accessible name (`Orders 10 orders need you`), so `--name Orders --exact` stops matching the sidebar link once the badge shows; match `Orders` without `--exact`.
- On a phone the badge is hidden, and Listing Templates, Mockup Templates, Graphic components and Admin move behind `More`; see [phone](./phone.md).
- The notifications card `Know when an order needs you` (`Turn on notifications`, `Not now`) shows on the Dashboard only in the Home Screen app with push available, so a run cannot show it: report it `verified-unreachable`.
- The badge reloads on window focus, when an order changes in this tab, on each event of the order page on screen, and every 10 seconds while an approved message is on its way. After any other change made elsewhere, refocus or reload before asserting the count. Approving Mei's shipped note (see [Orders page](./custom-orders.md)) drops it to `9 orders need you`.
- Stat cards are plain text on desktop and links (`/listings?status=draft`) only on phones; see [phone](./phone.md).
- The backup banner (`Backups need attention.` with link `Open Backup`) and the Admin nav dot (`img "Backups need attention"`) appear only after a backup has failed, and the banner is hidden on `/admin`. The seed has backups off and in-memory restic never fails on its own, so neither shows in a run: report them `verified-unreachable`.
- An `IntakeAlert` with `Sync now` appears only after three failed Etsy syncs. Neither mode's receipts fail, so a run cannot show it.
