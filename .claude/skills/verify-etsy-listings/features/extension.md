# Studio assist extension

Studio assist is the seller's Chrome extension for custom orders on Etsy Messages. On a buyer's conversation it puts a chip in Etsy's reply toolbar, named after what the order needs; the chip opens a tray above the reply box with the order, what the app wants sent (proof, mockup and message text), `Insert proof` to attach them to the reply box, `Undo`, and capture of the thread's messages into the app. The app's send buttons open Etsy with a hand-off the extension picks up, and `Extend on Etsy` has it fill Etsy's ship-by dialog. The popup shows the connection to the app, the orders waiting on the seller, an hourly check of the inbox, and the App URL.

## Sub-features

- `ext-popup` shows `Connected to <app>`, the orders `Waiting on you`, the App URL with `Test connection`, `Check now` and `Open app`.
- `ext-chip` shows `Studio assist: <status>` in Etsy's reply toolbar and opens the tray.
- `ext-tray` shows the order number, the images it attaches (the mockup only when the order has a proof mockup) and the reply text above the reply box. Its button reads `Insert proof`, `Insert price reply` or `Insert message` by what is sent; a buyer reply shows how the app classed it; strips read `Can't reach the app … Try again` or `Updating to the app's build`.
- `ext-capture` captures the conversation's buyer messages into the order's timeline.
- `ext-insert` attaches the proof and mockup to the reply box and fills the text, with `Undo`.
- `ext-sent` reports the sent message so the order moves to Proof sent; a per-minute watch also picks up messages sent from a phone.
- `ext-handoff` picks up the app's `#studio-assist=proof` link on the order page and asks for the proof message, or the linked-conversation link `/messages/<id>#studio-assist=<kind>&order_id=<receipt>`.
- `ext-ship-by` picks up `…/your/orders/sold?order_id=<receipt>#studio-assist-ship-by=<epoch>` and fills Etsy's `Update ship by date` dialog.
- `ext-hourly` opens the inbox in the background each hour to find new replies.

## How to get to it (user POV)

- Open a buyer's conversation on etsy.com/messages, then choose the `Studio assist` chip in the reply toolbar.
- Choose `Send proof for approval` (or another `Send on Etsy`) on an order page, then open the conversation from the Etsy order page.
- Choose `Extend on Etsy` in an order's ship-by picker ([order tools](./order-tools.md) `tool-ship-by`).
- Choose the Studio assist icon in Chrome's toolbar for the popup.

## Driving it with verify.py

Preconditions:

- A run launched with `verify.py launch --extension`: the build in `<runs>/<run>/extension` is loaded unpacked into the run's Chromium, and its App URL is the run's app. Doctor's last check reports the build version the app serves.
- Etsy pages are the synthetic fixtures in `src/browser-extension/chrome/src/etsy/fixtures/` (made-up names, never saved Etsy pages), answered by `j.etsy_fixture`. `conversation.html` links Hannah's order (#4271093384).
- `journeys/extension_panel.py` drives the popup, chip, tray and capture: `verify.py journey .claude/skills/verify-etsy-listings/journeys/extension_panel.py --run NAME`.

- **Popup.** Open `chrome-extension://gldimlijihppolajjcnaokplbapnimfj/popup.html` in a new page of the run's context. In `region "Studio assist"`, `Connected to` and `Waiting on you` show, and `get_by_label("App URL")` holds the run's URL.
- **Chip.** Answer `https://www.etsy.com/messages/1234567890` with `conversation.html` and open it. Button `Studio assist: Pick a proof` appears in the reply toolbar. Click it unless its `aria-expanded` is already `true`.
- **Tray.** The tray shows `get_by_text("#4271093384", exact=True)`, `img "proof-4271093384.png"` and button `Insert proof`.
- **Capture.** Opening the conversation adds the buyer's message `Just ordered the western tee` to `j.conversation(4271093384)`.
- **Proof.** `evidence/extension_panel/` holds the popup and tray screenshots and snapshots, and the log shows every Etsy request blocked or answered from a fixture.

## Gotchas

- Proven live on 2026-12-03 (popup, panel, capture) through the journey, before the chip and tray replaced the docked panel, and again on 2026-12-20 (popup, chip, tray, capture read back from `.state/state.db`).
- The chip and tray need Etsy's reply box to be recognised. Without it the extension falls back to a floating panel, `region "Studio assist"`; the fixture's reply box is recognised, so a journey sees the chip.
- `#4271093384` also appears as a link elsewhere on the page; match the tray's number with `exact=True` text, not a link.
- **Real Etsy pages are `verified-unreachable`.** Running against a real conversation needs the seller's Etsy sign-in and a real buyer conversation, which only the seller or an approved check can provide. The skill never opens or drives real Etsy: Chromium maps every Etsy host to nothing, and journeys answer Etsy URLs locally.
- `ext-insert` attaches each file in turn and waits up to 20s for Etsy's chip for each one (`button[aria-label="Remove proof-<receipt>.png"]`, then the mockup's), which the fixture lacks. A journey must add both chips on the file input's change event, or Insert fails with `Etsy didn't show … as attached.`; how real Etsy shows them is unverified until a real-page check.
- `ext-sent` needs a seller message row appended to `.scrolling-message-list` after Insert (polled every 2s); `ext-handoff` needs `https://www.etsy.com/your/orders/sold?order_id=<r>#studio-assist=proof` answered by a fixture before the conversation opens. Neither has a shipped journey yet.
- `ext-hourly` and `Check now` open `https://www.etsy.com/messages/all#studio-assist-refresh` in a background tab, then each conversation as `/messages/<id>#studio-assist-refresh`, then a `#studio-assist-restore` pass to put back the unread marks. Chromium refuses to resolve them, so answer `/messages/all` with `inbox.html` (and each conversation with a fixture) to drive the hourly check.
- `ext-ship-by` needs the order page answered with `order-ship-by.html`; the extension then shows `Filled in <date>. Check the date and the note, then press Update and message buyer.` No shipped journey drives it yet.
- The buyer-photo download (`i.etsystatic.com/...`) runs in the service worker, outside page routes. Chromium's host rule refuses it, and the extension only logs the failure.
- Never build without `--out`: `scripts/build_extension.py` defaults to the seller's install folder in `~/.etsy-listings`. `launch --extension` always builds into the run folder.
- The extension's built-in App URL is the seller's live app (`localhost:8000`). Launch rewrites it in the run's copy and refuses if any trace is left. A build loaded any other way would call the live app.
