### Send from your phone: review on the order

**A (On the order) won on 2026-12-21**, redrawn in the phone's glass style. The first round, with B (Outbox) and C (Messages), is the *remote-send-v1* band on the Archive board.

Press P and walk it: [order page](goto:remote-send-v2/entry) → **Review and send** → **Send from computer** → [waiting](goto:remote-send-v2/sending) → **Close** → [sent](goto:remote-send-v2/sent).

- **Order page:** the photo across the top with clear glass Back and ⋯, and the sheet over it holding the Next and Timeline panels, like the app's phone order page.
- **Review:** a frosted sheet over the order. The whole Etsy conversation, the draft dashed at its end, and a floating glass bar with the computer's status and the one action.
- **The bar shows where the send has got to:** waiting (Cancel send), amber when the computer is offline (Copy & open in Etsy), red when it failed (Try again).
- **Desktop:** the same review as a dialog; the extension sends from a background tab.

**How a send works:**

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
- A **custom proof** can be approved from the phone too: the computer attaches the images.

**Open questions**
1. This reverses ADR-0066 ("it fills, the seller confirms"): the extension would press Send and Etsy's *Update and message buyer*. That needs an ADR change first.
2. Should an approved message expire if the computer stays offline too long (e.g. a shipped note after delivery)?
3. Push the result to the phone, or is the order's status enough?
