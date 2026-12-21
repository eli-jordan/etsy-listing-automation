# ADR-0066: Ship a Chrome extension as a local client

Status: accepted. First recorded 2026-12-02.

Etsy has no API for conversations, so proofs go out and replies come back
through a Chrome extension on the seller's Etsy pages. It lives in the repo at
`src/browser-extension/chrome/` (other browsers can sit beside it), is built
with Vite, TypeScript and React like the SPA, and uses the SPA's generated
OpenAPI types. Servy's pre-launch step builds it into a fixed folder that the
seller loaded once with *Load unpacked*; a version handshake makes it reload
itself after an app update (extension-updates.md).

**Unauthenticated, like the app.** The extension's service worker talks to
`http://localhost:8000` by default (the popup can change the address) with no
token, matching the rest of the app, which serves the seller's own network
without auth. A pairing token was considered and left out: it would protect
only these endpoints while every other endpoint stays open.

**It fills, the seller confirms.** *Superseded 2026-12-21 by ADR-0079: the extension sends the
messages and ship-by changes the seller approves in the app.* Ship-by dates have no API either, so since 2026-12-16 the
extension also opens Etsy's *Update ship by date* dialog and fills in the date and the note. As
with Send, it never presses the button that commits: the change messages the buyer and Etsy
allows it once per order.

**Why not the Chrome Web Store.** Store updates go through review, and a
self-hosted update URL needs enterprise policy on a PC that isn't joined to a
domain. Shipping the extension with the app keeps it on the app's version.

**Consequences.** Capture depends on Etsy's markup (English screen-reader
labels and a CSS class); the extension reports zero-message captures so a
markup change can't fail silently.
