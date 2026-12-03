# Etsy page fixtures (synthetic)

**These are not saved Etsy pages.** They are minimal HTML written on 2026-12-03 from spike 6's
DOM map (`custom-design-spikes/06-chrome-extension/findings.md`, *DOM map and selectors*). Each
reproduces only the structure `../selectors.ts` relies on: the screen-reader labels, the
classes, the bubble ids, the sidebar order link and the compose box. Names, ids and text are
made up.

| File | Page | What it holds |
|---|---|---|
| `inbox.html` | `/messages` | Three conversation rows (one unread), their checkboxes and the bulk *Mark Unread* button |
| `conversation.html` | `/messages/<id>` | A buyer's thread with an image attachment, the sidebar's `#<receipt>` link and an empty reply box |
| `sent-proof.html` | `/messages/<id>` | The same thread after the seller sent a proof: two images and the proof text |

Replace them with anonymised real-page HTML when it is captured from the seller's Etsy (plan
PR 15's manual check). Keep the file names, or add the real pages beside these and point the
tests at them; every selector lives in `../selectors.ts`.
