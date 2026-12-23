# ADR-0080: Send the messages the seller approves from the extension

Status: accepted. First recorded 2026-12-21 for
[sending from the order's timeline](../features/remote-send-20261221/spec.md). Supersedes
ADR-0066's *It fills, the seller confirms*.

The seller answers buyers from the phone, away from the PC. Etsy has no API for conversations
or ship-by dates, so a phone send meant *Copy & open in Etsy*, pasting into Etsy's app and
marking it sent. The Chrome extension on the PC already fills the reply box and Etsy's
*Update ship by date* dialog; only the final press was the seller's.

**Decision.** The seller approves a message in the app, on the order's timeline, where the
whole conversation sits above it; the extension then sends exactly those words itself. It
presses Etsy's Send in the conversation (attaching the proof's images first) or *Update and
message buyer* in the ship-by dialog, in a background tab. Nothing is sent without an approval
naming the order, the message kind and its words, and an approval sends once.

- **The app keeps an outbox.** An approval is a record per receipt (`approved → sending →
  sent | retrying | failed`). The extension's per-minute send-watch poll returns what is approved; it
  claims one before sending, and a claim is refused unless the record is still approved, so a
  second Chrome or a retried poll can't send it twice. The claim answers what to send and a
  token the report repeats, so a Chrome whose claim timed out can't report on a later one.
- **Sent means read back.** A message counts as sent once the extension reads it back from the
  conversation, and that read is what moves the order (the kind the seller approved, applied as
  ADR-0070 applies a send). A claim with no report within five minutes, or a press with no read
  back, shows as *couldn't confirm*: the seller checks the conversation before trying again, so
  it is never retried by itself.
- **A failure before the press is retried.** Etsy never had it, so it goes back to the
  extension with doubling gaps for half an hour. Then it waits for the seller: the order joins
  Needs you and the phone gets a push.
- **The page must be the order's.** The extension sends only on a conversation whose sidebar
  names the approved receipt, and moves only that order's date, so no other buyer gets it.
- **Polling, not a stream.** The poll already runs every minute, survives the service worker
  stopping, the PC sleeping and Chrome restarting, and a minute's wait is fine for a send the
  seller approved and walked away from. A WebSocket would keep the worker awake with pings and
  still need the poll as a backstop. The app shows the extension as online while its last poll
  is under three minutes old.

**Considered.**

- *Keep filling, the seller presses Send* (ADR-0066). It needs the seller at the PC, which is
  the friction this removes.
- *Send straight from the list or a swipe.* Approval belongs where the conversation is
  readable, so every send button now opens the order's timeline at the draft.
- *Retrying every failure.* A failure after the press may come after Etsy took the message; a
  retry could send it twice.

**Consequences.** Sending leans on Etsy's markup for Send, the conversation's order link and the
ship-by dialog, as capture does; a markup change fails a send visibly rather than silently. The
extension still has no token (ADR-0066), so anyone on the seller's network who can reach the
app could approve a message; that was already true of every other endpoint.
