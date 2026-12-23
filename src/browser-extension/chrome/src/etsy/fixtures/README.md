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
findings.md`, *DOM map and selectors*). The reply box's toolbar follows a
structure-only capture of the real page on 2026-12-03 (tags, classes and button labels, no
message text): two groups, Etsy's unlabelled icon buttons then `create-custom-order-divider`
on the left, Send on the right, with Etsy's file input inside the image button's wrapper.

| File | Page | What it holds |
|---|---|---|
| `inbox.html` | `/messages` | Three conversation rows (one unread, one replied), their checkboxes and the toolbar |
| `conversation.html` | `/messages/<id>` | A buyer's thread with an image attachment, the sidebar's `#<receipt>` link and an empty reply box |
| `sent-proof.html` | `/messages/<id>` | The same thread after the seller sent a proof: two images and the proof text |
| `conversation-new-photo.html` | `/messages/<id>` | A photo request, then the buyer's reply that is only a photo, linked to its full-size file |
| `order-ship-by.html` | `/your/orders/sold/new?order_id=<id>` | Two order rows and the order's drawer, each with an *Order actions* menu; the drawer's *Message buyer*; the *Update ship by date* dialog and the reply box *Message buyer* opens, in templates the tests open |

The ship-by page follows a structure-only look at the real one on 2026-12-16: the menu buttons'
labels, the dialog's fields, its date values and its buttons. The rows' markup around the order
number is a guess. The drawer sits in `#wt-portals`, which Etsy marks `aria-hidden` while the
drawer shows: the dialog was seen there, the drawer is assumed to be. Nobody has yet pressed the real dialog's confirm button with the extension
watching.

The drawer's *Message buyer* follows a structure-only look at a real open order on 2026-12-21:
with no conversation yet the drawer says "No messages about this order yet" beside a *Message
buyer* button, which opens a reply box in the drawer (`textarea[name="message"]`, placeholder
"Type your reply", filled with a link to the purchase), with *Text snippets*, *Attach image*
(a hidden `input[type=file]` taking images and PDFs) and *Send*. The page doesn't move to a
conversation. What the drawer shows after Send hasn't been seen: nobody has sent from it with
the extension watching.

Once the order holds a message, such as the note an *Update ship by date* sends, the drawer
shows that message with a *Reply* button instead (seen 2026-12-23 on a completed order). *Reply*
opens the same reply box, prefilled with the purchase link, and the page stays put.

The drawer's reply box is Preact. It copies the box's text into its state about 155 ms after an
`input` event, reading the box then, and *Send* posts that state, not the box: pressed sooner, it
sent Etsy's link (2026-12-23). *Send* is `disabled` with class `is-disabled` while the state is
empty. The fake order page models both.

The drawer shows the order's latest message as a `pre.note` beside a date link to
`/conversations/<id>` (seen on a fresh load 2026-12-23); the drawer send counts it as sent only once
a new one with its words shows. Whether Etsy adds it there straight after *Send* hasn't been seen.

A guest buyer's conversation (2026-12-23) has no buyer sidebar, so no `#<receipt>` link. Its page
data names the conversation first (`"conversation_id":<id>`) and the order as
`"context":{"receipt":{"receipt_id":<receipt>`. The conversation's reply box takes an `input`
event's text into Etsy's state at once and redraws about 10 ms later; its *Send* is never disabled.

How Etsy shows a buyer's photo attachment has not been seen on a real page: the image inside the
buyer's bubble, and the link to a full-size file, are guesses until the launch checklist's
real-conversation check.

If the seller agrees to anonymised real pages, add them beside these and point the tests at
them; every selector lives in `../selectors.ts`.
