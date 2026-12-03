# Keeping the Chrome extension in step with the app

Draft section for design.md, under "Proofs and the Chrome extension". Written
2026-12-02 from a side chat; the session that owns design.md folds it in.

## Extension updates

The extension ships with the app and updates when the app does. A deploy is
`restart_server.ps1 -Update`, and the extension needs no separate step.

**Unpacked, from a fixed folder.** Chrome Web Store updates go through review,
which takes hours to days. A self-hosted `update_url` needs enterprise policy:
on a Windows PC that isn't joined to a domain, Chrome only force-installs and
updates store extensions. So the seller loads the extension once with *Load
unpacked*, pointed at a fixed folder in the app's user directory
(`~/.etsy-listings/browser-extension/chrome`), so it survives checkouts. A `key` in the
manifest pins the extension id, so the app can keep allowing that origin
whatever the folder is called.

**Built with the SPA.** Servy's pre-launch step (`scripts/frontend_gate.py
build`) already rebuilds the SPA before every start. It builds the extension in
the same step and stamps the git commit and the build time into the manifest's
`version_name`. The
build writes to a temporary folder and swaps it in when it finishes, so Chrome
never reads a half-built extension.

**The extension reloads itself.** The app serves `GET /api/extension/version`,
read from the built extension's manifest, not from the app's own commit. The
extension's service worker calls it on startup, every five minutes from a
`chrome.alarms` alarm, and before each capture or insert. When the two differ,
it calls `chrome.runtime.reload()`, and Chrome loads the new files from disk.
Reading the version from the built folder matters because the pre-launch step
runs with `--preLaunchIgnoreFailure`. If the extension build fails, the folder
keeps the old version, the app reports the old version, and the extension does
not reload in a loop.

**No silent drift.** Every request from the extension carries its version in a
header. On a mismatch the app returns 409, refuses captures, and shows
"Extension out of date, reloading" on the Orders page until the versions match.

**Open Etsy tabs.** A reload cuts off the extension's content scripts in tabs
that are already open. The extension waits for any *Insert proof* in progress to
finish, reloads, then injects the content script again into open Etsy tabs with
`chrome.scripting.executeScript`. The panel says "Updated" so the seller knows
why it redrew.

**Limits.**
- Chrome has to be running. When it is closed the extension updates the next
  time Chrome starts, the same way the hourly capture waits.
- Developer mode stays on in Chrome, and Chrome may warn about it now and then.
- A version that asks for a new host permission needs one click from the seller
  on `chrome://extensions`. The app shows that as its own alert.

## Open questions

| Question | Why it matters |
|---|---|
| Does `chrome.runtime.reload()` of an unpacked extension pick up a changed manifest, including new permissions, without the seller touching `chrome://extensions`? | Decides whether permission changes need the seller's click |
| Does Chrome on this PC still show a warning for developer-mode extensions at startup? | Annoyance only, but worth knowing before relying on unpacked |
