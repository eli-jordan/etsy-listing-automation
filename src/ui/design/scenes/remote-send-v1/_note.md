### Send from your phone: three directions

Approve on the phone, and the Chrome extension on the computer sends it. Each row is one state; `[` and `]` in play mode (P) swap A, B and C in place.

| | Where you start | Review | After approving |
|---|---|---|---|
| **A · On the order** | The order's Next card: **Review and send** | A sheet over the order: the whole conversation, the draft dashed at the end | Progress in the sheet; the order's Next card moves on |
| **B · Outbox** | A new **Outbox** tab with every draft across orders | One at a time (1 of 3): conversation above, reply pinned below, **Approve** goes to the next | *On its way* and *Sent today* lists, Undo while queued |
| **C · Messages** | A new **Messages** tab mirroring Etsy's inbox | A chat screen: the draft waits in the composer; the arrow approves | Ticks on the message (clock, sending, sent), Undo toast |

A changes least and keeps each message with its order. B is fastest for a batch from the sofa. C is the biggest build, but it's the only one that lets you also answer a buyer's question from the phone.

**How a send works (all three):**

```mermaid
sequenceDiagram
  participant P as Phone (app)
  participant A as App server
  participant X as Extension on Studio PC
  participant E as Etsy
  P->>A: Approve (text, images, ship-by date)
  X->>A: Checks in every minute
  A-->>X: Approved send
  X->>E: Background tab: fill, press Send
  X->>E: Read the conversation back
  X->>A: Sent, with Etsy's time (or failed)
  A-->>P: Push: sent / didn't send
```

- **It only counts as sent once it's read back.** Without the read-back it's *Couldn't confirm*, and the seller checks before retrying, so a buyer never gets the same message twice.
- **Undo** works until the extension picks the message up.
- A **custom proof** can be approved from the phone too: the computer attaches the images, which a phone can't do today.
- **Desktop row:** the same review on a computer; Send works through a background tab, so the seller doesn't leave the app.

**Open questions**
1. This reverses ADR-0066 ("it fills, the seller confirms"): the extension would press Send and Etsy's *Update and message buyer*. That needs an ADR change first.
2. Should an approved message expire if the computer is offline too long (e.g. a shipped note after delivery)?
3. Should approving on the phone push the result back to the phone, or is the badge enough?
