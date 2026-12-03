# Studio assist extension

Studio assist is the seller's Chrome extension for custom orders on Etsy Messages. On a buyer's conversation it shows a panel for the order: what the app wants sent (proof, mockup and message text), `Insert proof` to attach them to Etsy's reply box, `Undo`, and capture of the thread's messages into the app. The app's `Send proof for approval` opens the order on Etsy with a hand-off the extension picks up. The popup shows the connection to the app, an hourly check of the inbox, and the App URL.

## Sub-features

- `ext-popup` shows `Connected to <app>`, the App URL with `Test connection`, `Check now` and `Open app`.
- `ext-panel` shows the order, its status, the images it attaches and the reply text on a conversation.
- `ext-capture` captures the conversation's buyer messages into the order's timeline.
- `ext-insert` attaches the proof and mockup to the reply box and fills the text, with `Undo`.
- `ext-sent` reports the sent message so the order moves to Proof sent.
- `ext-handoff` picks up the app's `#studio-assist=proof` link on the order page and asks for the proof message.
- `ext-hourly` opens the inbox in the background each hour to find new replies.

## How to get to it (user POV)

- Open a buyer's conversation on etsy.com/messages: the panel docks on the page.
- Choose `Send proof for approval` on an order page, then open the conversation from the Etsy order page.
- Choose the Studio assist icon in Chrome's toolbar for the popup.

## Driving it with verify.py

Preconditions:

- A run launched with `verify.py launch --extension`: the build in `<runs>/<run>/extension` is loaded unpacked into the run's Chromium, and its App URL is the run's app. Doctor's last check reports the build version the app serves.
- Etsy pages are the synthetic fixtures in `src/browser-extension/chrome/src/etsy/fixtures/` (made-up names, never saved Etsy pages), answered by `j.etsy_fixture`. `conversation.html` links Hannah's order (#4271093384).
- `journeys/extension_panel.py` drives the popup and panel: `verify.py journey .claude/skills/verify-etsy-listings/journeys/extension_panel.py --run NAME`.

- **Popup.** Open `chrome-extension://gldimlijihppolajjcnaokplbapnimfj/popup.html` in a new page of the run's context. In `region "Studio assist"`, `Connected to` shows, and `get_by_label("App URL")` holds the run's URL.
- **Panel.** Answer `https://www.etsy.com/messages/1234567890` with `conversation.html` and open it. In `region "Studio assist"` (an open shadow root; roles pierce it), `Connected` and `Order #4271093384` show, with `Pick a proof`, `Attaches 2 images` (proof and mockup) and `Fills the reply`.
- **Capture.** Opening the panel records the conversation: `orders/4271093384/events.jsonl` gains `buyer_message` events.
- **Proof.** `evidence/extension_panel/` holds the popup and panel screenshots and snapshots, and the log shows every Etsy request blocked or answered from a fixture.

## Gotchas

- Proven live on 2026-12-03 (popup, panel, capture) through the journey.
- **Real Etsy pages are `verified-unreachable`.** Running against a real conversation needs the seller's Etsy sign-in and a real buyer conversation, which only the seller or an approved check can provide. The skill never opens or drives real Etsy: Chromium maps every Etsy host to nothing, and journeys answer Etsy URLs locally.
- `ext-insert` waits up to 20s for Etsy's attachment chip (`button[aria-label="Remove proof-<receipt>.png"]`), which the fixture lacks. A journey must add the chip on the file input's change event, or Insert fails with `Etsy didn't show … as attached.`; how real Etsy shows it is unverified until a real-page check.
- `ext-sent` needs a seller message row appended to `.scrolling-message-list` after Insert (polled every 2s); `ext-handoff` needs `https://www.etsy.com/your/orders/sold?order_id=<r>#studio-assist=proof` answered by a fixture before the conversation opens. Neither has a shipped journey yet.
- `ext-hourly` and `Check now` open `https://www.etsy.com/messages` in a background tab, which Chromium refuses to resolve. Answer it with `inbox.html` to drive the hourly check.
- The buyer-photo download (`i.etsystatic.com/...`) runs in the service worker, outside page routes. Chromium's host rule refuses it, and the extension only logs the failure.
- Never build without `--out`: `scripts/build_extension.py` defaults to the seller's install folder in `~/.etsy-listings`. `launch --extension` always builds into the run folder.
- The extension's built-in App URL is the seller's live app (`localhost:8000`). Launch rewrites it in the run's copy and refuses if any trace is left. A build loaded any other way would call the live app.
