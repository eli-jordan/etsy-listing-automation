# The Studio assist Chrome extension

Studio assist puts custom orders' proofs into Etsy Messages and brings buyers' replies back
to the app. It runs in the seller's Chrome and talks only to the app on this computer
([ADR-0066](../adr/0066-ship-a-chrome-extension-as-a-local-client.md)). It never presses
Etsy's Send, or the button that moves a ship-by date.

## Install once

The seller's Chrome already has it (loaded 2026-12-02). On a new computer or Chrome
profile:

1. Start the app once. Its start-up step builds the extension into
   `~/.etsy-listings/browser-extension/chrome`, where `~` is your home folder. To build it
   by hand, run `uv run python scripts/build_extension.py`.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose that `chrome` folder.
4. Pin **Studio assist** from the puzzle-piece menu, open its popup and press **Test
   connection**. If Chrome asks whether the extension may reach devices on your local
   network, allow it: that is how it reaches the app on `localhost:8000`.

Keep Etsy in English. The extension reads Etsy's English screen-reader labels, and the app
raises an alert when a capture finds no messages.

## Updates need nothing

Every app start rebuilds the extension into the same folder. The extension asks the app
for its build every five minutes and before each capture or insert, and reloads itself
when they differ. Open Etsy tabs get the new version without a refresh, and the panel says
"Updated". Chrome has to be running; when it isn't, the extension updates the next time
Chrome starts. A build that adds a permission is the one exception: Chrome then wants a
click on `chrome://extensions`.

## What it does

- **On a conversation** for a custom order, the panel under Etsy's order card shows the
  order's state. When a proof is ready, **Insert proof** attaches the design and the mockup
  and fills the reply box. Read it, edit it if you like, and press Etsy's **Send**. The app
  logs the proof once it appears in the thread.
- **Buyer and seller messages** are captured when you open a conversation. The **hourly
  check** opens Etsy's **All Messages** in a background tab and checks read and unread conversations.
  It loads earlier messages through the latest order date Etsy shows and restores the
  unread marks it found.
- **On an order's page**, when you press **Extend on Etsy** in the app, it opens Etsy's *Update
  ship by date* dialog and fills in the date and your message. Check both and press Etsy's
  **Update and message buyer**. Etsy takes one change per order. The app records the new date
  once the dialog closes.
- **The popup** shows the app connection, the last hourly check and what it did,
  **Check now**, **Open app**, and the **App URL** setting (default
  `http://localhost:8000`). If **Check now** reports that older messages were still loading,
  open that conversation and scroll up. The extension captures messages as Etsy shows them.

## Trying it without the shop's workspace

`uv run python scripts/extension_dev_server.py --receipt <order on an Etsy conversation>`
serves the app on `localhost:8765` against a throwaway workspace whose order for that
receipt has a proof ready (`--status`; `--reply-receipt` adds an order with a captured
reply). It calls no Etsy, Printify or T3 service. Point the popup's App URL at it, and
back at `http://localhost:8000` afterwards.

## When something is off

| You see | Do |
|---|---|
| "Not connected" in the panel | Start the app, or fix the App URL in the popup |
| "Extension out of date, reloading" on the Orders page | Wait a few seconds; it reloads itself |
| Chrome's warning about developer-mode extensions | Dismiss it; the extension stays loaded |
| "Etsy's Update ship by date dialog wasn't found" | Move the date yourself from the order's menu on Etsy, then press **I changed it on Etsy** in the app |
| The app's alert that a capture found no messages | Etsy changed its page; the selectors in `src/browser-extension/chrome/src/etsy/selectors.ts` need updating |
