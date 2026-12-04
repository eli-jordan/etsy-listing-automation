# Order follow-ups

Status: built 2026-12-04. Every Etsy order, stock or custom, gets three messages after it
ships: a shipped note with its tracking, a check-in once it arrives, and a review request if
the buyer says they're happy. The text started from the seller's SOP templates (sections 1.1
to 1.3) and the drafts in the *Customer order message drafts* thread, with the emoji taken
out.

## What the seller sees

**Follow-ups** in the nav, with a count of messages to send plus replies that need the
seller. The page has two tabs.

**Orders** lists every followed-up order in four groups:

| Group | Holds | Actions |
|---|---|---|
| To send | A message due now, filled for the order, oldest first | **Send on Etsy**, **Copy message**, **Mark as sent**, **Skip** |
| Needs you | A reply that isn't happy, asks something, reads unclear, or couldn't be read | **Reply on Etsy** + **Handled**, or **They're happy** / **Not happy** |
| Waiting | Not shipped, on the way, waiting out the check-in delay, or waiting for a reply | **Track**, **Undo skip** |
| Done | Reviewed, review requested, happy, handled, no reply, cancelled; folded away | — |

Each order shows its three messages as steps (done, now, skipped, later) with a date or
reason under each. **Check now** runs the sync at once. `?order=<receipt>` scrolls to and
outlines one order; the extension's *Open order in app* uses it.

**Messages** edits `settings.yaml`'s `follow_ups` section: each message on or off, its text
beside a preview filled for a sample order, placeholder chips that insert at the cursor,
*Reset to the default*, the check-in's delay in days (0 to 7, default 1), and the name the
messages are signed with. Every field saves on its own through the settings API.

On a phone *Send on Etsy* is replaced by *Copy message* with a note to paste it into the
Etsy app and mark it sent: the extension only runs in desktop Chrome.

## When each message is due

- **Shipped**: once Etsy reports the receipt shipped, until the parcel is delivered. A
  shipment the app first sees more than 3 days late is skipped as too late.
- **Delivered check-in**: the set number of days after Printify reports every package
  delivered, unless the buyer has already reviewed. A delivery first seen more than 10 days
  late is skipped as too late.
- **Review request**: after the check-in went out, when the buyer's latest reply reads
  *happy* and no review exists for any of the receipt's transactions. Nobody whose reply
  reads unhappy, a question or unclear is ever asked; a review found later cancels it.

Only one message is due at a time. A check-in with no reply for 14 days is done ("No
reply"); a parcel never reported delivered stops waiting after 45 days. The first sync reads
30 days of receipts, so day one records history without messaging anyone about old orders.

Sending stays the seller's click (ADR-0066): *Send on Etsy* opens the order on Etsy with
`#studio-assist=<kind>`, the extension fills the reply box in the buyer's conversation, and
the next capture after the seller presses Send reports it to `/api/extension/sent`.

## Replies

The extension's hourly inbox check, and opening a conversation, post its messages to
`/api/extension/messages` as before. A buyer message dated at or after the check-in's minute
is recorded on the follow-up. The `follow_up_replies` job (every minute) reads each open
reply with the shop's AI providers (Admin → AI providers, in order) as *happy*, *unhappy*,
*question* or *unclear*, with a few words of why; the prompt leans away from *happy*. A
reading that fails is tried three times, then waits on the seller. The seller's reading
always wins.

## Sync

The `follow_ups` job (hourly, and **Check now**), `core/application/follow_ups/sync.py`:

1. Etsy receipts changed since an hour before the last full read: each paid one becomes or
   updates `follow-ups/<receipt>.json` (buyer's first name, items and titles, parcels with a
   carrier tracking link, shipped time, cancellation).
2. Printify orders since the oldest order still on the way (`orders_since`, newest first,
   matched by `metadata.shop_order_id`): delivered once every Printify order for the receipt
   has every package delivered; Printify's tracking page fills a parcel with no carrier link.
3. Etsy reviews since the oldest order that may still be reviewed (120 days), matched by
   transaction id. `getReviewsByShop` needs only the app key.

A step that fails is recorded in `.state/follow-ups-sync.json` and shown on the page; the
others still run.

## Custom orders

A receipt that is also a custom order is followed up too (`custom: true`). On its Etsy
conversation the extension shows the custom order's panel, unless a follow-up was handed off,
or one is due and the custom order has nothing to send or read. Buyer messages go to both.

## Placeholders

`{buyer_first_name}`, `{product}` (the first item's title before its keywords, "and N more"),
`{tracking_url}`, `{tracking_number}`, `{carrier}`, `{review_url}` (the buyer's Purchases
page, where Etsy takes reviews), `{shop_name}`, `{signature}`. A line whose placeholder has
nothing to fill it is left out, as in custom orders' messages. A template naming anything
else is refused when saved.

## Not done

- No automatic send: Etsy has no messaging API, and the extension never presses Send.
- The common-issue templates (delivered but not received, damaged, bad reviews, wrong size)
  stay manual.
- The buyer simulator runs the jobs, but its fake Printify never reports a delivery.
