# Etsy page fixtures (synthetic)

**These are not saved Etsy pages.** They are minimal HTML, written on 2026-12-03, with
made-up names, ids and text. Buyer pages aren't copied without the seller's say-so. The inbox
is shaped after the live inbox's structure as seen on 2026-12-03 (no buyer data): the
`main#main-content > div.conversations-subapp.fs-mask` container, `a.convo-card-link` cards
whose first child is the "read message" / "unread message" label, `clg-profile-avatar`, the
"You have replied to this message" label, the time span, and the toolbar's Trash, Mark Unread,
Mark Read and Label buttons. Where the row checkboxes sit wasn't seen; spike 6 found
`input[data-clg-id="WtCheckbox"]`, and the parser takes any checkbox in the card. The
conversation pages follow spike 6's DOM map (`custom-design-spikes/06-chrome-extension/
findings.md`, *DOM map and selectors*). The reply box's toolbar row (three icon buttons, a
divider, "Create custom order", then Send) follows the orchestrator's real-page look on
2026-12-03, which recorded no markup: its tags and classes here are guesses, and the assist
floats its panel when the real row doesn't match.

| File | Page | What it holds |
|---|---|---|
| `inbox.html` | `/messages` | Three conversation rows (one unread, one replied), their checkboxes and the toolbar |
| `conversation.html` | `/messages/<id>` | A buyer's thread with an image attachment, the sidebar's `#<receipt>` link and an empty reply box |
| `sent-proof.html` | `/messages/<id>` | The same thread after the seller sent a proof: two images and the proof text |
| `conversation-new-photo.html` | `/messages/<id>` | A photo request, then the buyer's reply that is only a photo, linked to its full-size file |

How Etsy shows a buyer's photo attachment has not been seen on a real page: the image inside the
buyer's bubble, and the link to a full-size file, are guesses until the launch checklist's
real-conversation check.

If the seller agrees to anonymised real pages, add them beside these and point the tests at
them; every selector lives in `../selectors.ts`.
