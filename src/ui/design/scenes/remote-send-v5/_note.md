### Send from your phone v5 (archived): liquid glass, old desktop

**v5, 2026-12-21.** Liquid glass buttons: mostly clear, a faint blue tint, blue text (v4 was solid blue, v3 ink). No review sheet: the draft sits at the end of the order's timeline, below the messages it answers. v1 (three directions), v2 (glass review sheet), v3 (ink buttons) and v4 (solid blue) are on the Archive board.

Press P and walk it: [order](goto:remote-send-v5/order) → **Review the note** → [draft](goto:remote-send-v5/draft) → **Send** → [approved](goto:remote-send-v5/approved).

**The message's own styling shows the state:**

| State | Border | Line under it |
| --- | --- | --- |
| Draft | dashed blue | Send · Edit · Studio PC is online |
| Approved | dotted grey, text muted | Approved 3:05 pm · waiting for Studio PC · Cancel |
| Sent | plain, like any message | ✓ Approved 3:05 pm · Sent 3:07 pm |
| Offline | dotted amber | offline since 6:12 pm · Copy & open in Etsy |
| Failed | solid red | Not sent: Etsy showed an error · Try again |

- **Ship-by:** the date is picked in the ship-by card as today. The timeline only adds a read-only line above the note ("Moves Etsy's ship-by date… when it sends"), and the button reads *Move date and send*.
- **Custom order:** Hannah's proof goes out with the mockup attached; the computer uploads the picture.
- **Desktop:** the same timeline in the order page's right column.

**How a send works:**

```mermaid
sequenceDiagram
  participant P as Phone (app)
  participant A as App server
  participant X as Extension on Studio PC
  participant E as Etsy
  P->>A: Send (text, pictures, ship-by date)
  X->>A: Checks in every minute
  A-->>X: Approved send
  X->>E: Background tab: fill, press Send
  X->>E: Read the conversation back
  X->>A: Sent, with Etsy's time (or failed)
```

- **It only counts as sent once it's read back**, so a buyer never gets the same message twice.

**Open questions**
1. This reverses ADR-0066 ("it fills, the seller confirms"): the extension would press Send and *Update and message buyer*. That needs an ADR change first.
2. Should an approved message expire if the computer stays offline too long?
3. Push the result to the phone, or is the timeline enough?
