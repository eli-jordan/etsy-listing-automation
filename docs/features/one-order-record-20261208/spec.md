# One order record: specification

Written 2026-12-08. [ADR-0070](../../adr/0070-keep-one-order-record-per-receipt.md) records
the design; the [plan](plan.md) owns the delivery. The
[order follow-ups spec](../order-follow-ups-20261204/spec.md) and the
[custom designs design](../customizable-designs-20261201/design.md) stay the source for what
each message is and when it is due; this spec covers what changes.

## What the seller sees

Nothing about the Orders page, the order page or the extension changes in layout, except the
two additions under *Messages the app couldn't place*. The behaviour changes are:

- **Any message the seller sends moves the order on, wherever it was sent from.** A follow-up,
  a proof, a revised proof, a reminder, a photo request or any other message the app drafts is
  recognised when the extension next reads the conversation, whether the seller sent it with
  Studio assist, pasted it on a desktop, or sent it from Etsy's phone app. **Mark as sent**
  stays, in the quiet row, for a message the app has no way to read (sent by email, say).
- **The type the Studio assist panel inserted is checked against what was sent.** A message
  rewritten into something else is classified like any other message, not labelled with the
  draft the panel put in.
- **The seller's own words count as their own words.** On a custom order waiting for the
  seller's answer, that is the answer, as today.

## How a message the seller sent gets its type

In order, for every order at every stage, on both ways the app learns of a send (the
extension's send report and a conversation read):

1. The type the panel inserted, when the words read alike its draft (85% similar after
   normalising, `conversations.alike`).
2. Otherwise, the message the order could send now whose draft the words read most alike, at
   or above that threshold. "Could send now": each follow-up not yet sent, and each custom
   message the custom part's status allows (the proof kinds while a proof can be sent, the
   reminder while one can be, the photo request while the photo is refused, the extra
   revision price while an extra revision is asked for, the printing notice while it is due).
3. Otherwise, a turn in the order's T3 thread, given the words and the drafts it could be,
   answers with one of those types or *own words*. Until it answers, the message shows in the
   timeline untagged and moves nothing.

The type is then applied the one way it is applied today for a send the extension saw: a
follow-up is marked sent at the time Etsy shows; a custom message moves the custom part as the
transition table says; own words answer a pending question or are only recorded.

## Messages the app couldn't place

When three turns bring no answer, the order's Next card asks the seller *What was this
message?* under the quoted words, with one button per type it could be and *My own words*. The
seller's answer is applied as in step 3's. A message the classifier or the AI placed shows its
tag in the timeline with a quiet *Not right?* that offers the same choice, as a buyer reply's
reading does today.

*Not right?* re-tags the message and applies the new type as any send. It undoes the old type
only where an undo is defined: a follow-up the message marked sent is due again. A custom
message's move is not reversed, because the custom status has no way back (ADR-0070, *One way
to know what the seller sent*): a proof's reply clock already started stays, and the timeline
notes the correction with the order left where the first type moved it.

## Migration

After the stack merges, the seller stops the server and runs `etsy-listings migrate orders`
once (ADR-0070). It moves `orders/` and `conversations/` under `.state/`, then folds each
`follow-ups/<receipt>.json` into `.state/orders/<receipt>/order.json`. `--dry-run` lists every
move and rewrite. A workspace that still keeps conversations in its order logs runs
`etsy-listings migrate conversations` first; the command says so. The app refuses to start
while `follow-ups/`, a top-level `orders/` or a top-level `conversations/` is left, with a
message naming the command.
