# Order page statuses

The order page (`/orders/<receipt>`) shows one custom order: its status tag and progress, a Next step card saying what the seller does now, the design (or the buyer's photo before there is one), what the buyer sent, and a timeline. What the Next step card offers depends on the status.

## Sub-features

- `status-needs-photo`: Needs a clearer photo. Ask for a new photo, or generate anyway.
- `status-generating`: Generating. The design agent is working.
- `status-pick`: Pick a proof. Choose a candidate, send the proof, refine, or adjust the mockup.
- `status-proof-sent`: Proof sent. Waiting for the buyer, with a reminder.
- `status-revision`: Review revision. Check the revision and send it.
- `status-question`: Buyer asked a question. Answer on Etsy.
- `status-extra-revision`: Extra revision requested. Reply with a price, or make it anyway.
- `status-preparing`: Preparing print. The print file is being made.
- `status-approve-printify`: Approve in Printify.
- `status-in-production`: In production.
- `status-shipped`: Shipped. Send the buyer the shipped note; `Track on …` shows once it is sent and the parcel has a tracking link.
- `status-blocked`: Blocked. Retry once the cause is fixed.
- `status-cancelled`: Cancelled. The design and mockup offer no edit tools.
- `status-no-reply`: No reply yet. The reply time passed, and a reminder is drafted; the list tags it `Proof sent`.
- `status-blocked-print-file`: Blocked on its print file. Supply a print file, fix it with an agent, or print anyway ([order tools](./order-tools.md)).

## How to get to it (user POV)

- Choose an order's row on the [Orders page](./custom-orders.md).
- Open `/orders/<receipt>` directly.

## Driving it with verify.py

Preconditions:

- A fresh launch. Receipts are in the [index](./README.md) table. Every page has h1 `#<receipt>`, `region "Next step"` with an h2, and `region "Design"` or `region "Buyer's photo"`.

For each status, run `verify.py browser goto /orders/<receipt>`, then `verify.py browser wait --role heading --name "<h2>" --within region "Next step"`, then snapshot and screenshot it:

| Status | Receipt | Next step h2 | Buttons |
|---|---|---|---|
| Needs a clearer photo | 4270550912 | `Ask Priya for a new photo` | `Ask for a new photo`, `Generate anyway`; the photo caption quotes `Too dark…` |
| Generating | 4271240006 | `The design agent is working` | `Generating…` (disabled) |
| Pick a proof | 4271093384 | `Pick the design for Hannah's proof` | `Send proof for approval`, `Refine design`, `Adjust mockup`; radiogroup `Versions` |
| Proof sent | 4269902218 | `Waiting for Lena to reply` | `Send a reminder now` |
| Review revision | 4270811257 | `Check revision 1, then send it to Marco` | `Send revision 1 for approval`, `Edit again`, `Adjust mockup` |
| Buyer asked a question | 4271093392 | `Answer Ada's question` | `Answer on Etsy`, `Edit again` |
| Extra revision requested | 4271093390 | `Ines asked for an extra revision` | `Reply with price`, `Make it anyway` |
| Preparing print | 4271093391 | `Approved: making the print file` | `Preparing print…` (disabled) |
| Approve in Printify | 4269177730 | `Approve the order in Printify` | `Approve in Printify` |
| In production | 4271093393 | `In production` | none |
| Shipped | 4271093394 | `Send Mei the shipped note` | `Send on Etsy`, `Copy`, `Mark as sent`, `Skip this message` |
| Blocked | 4271402275 | `Start T3 Code` | `Retry now` |
| Cancelled | 4271093395 | `Cancelled` | none; the design and mockup have no `Edit` pills |
| No reply yet | 4271093396 | `No reply from Kai yet` | `Send the reminder` |
| Blocked on its print file | 4271093397, 4271093398 | `The print file needs fixing` | `Retry now`, `Supply a print file`, `Fix with an agent`, `Print anyway` |

- **Groups.** On `/orders`, every order is under `Needs you` except Generating, Proof sent, Preparing print, In production and No reply yet (`Waiting`) and Cancelled (`Done`). Shipped is under `Needs you` while its shipped note is due.
- **Pick a candidate.** On 4271093384, choose radio `Candidate B` (its name runs on with the check and the model, so match without `--exact`). `img "Candidate B"` shows, `j.order(4271093384)["current_version"]` becomes `v2`, and the warning `Stray lettering in the lower corner` is visible.
- **Make it anyway.** On 4271093390, choose `Make it anyway`. The h2 becomes `The design agent is working` and `j.order(4271093390)["status"]` becomes `generating`. The job goes into the order's T3 thread; the revision comes from a real T3 design run (real run, minutes) or the scripted agent (`--fake`, about 4s).
- **Retry.** On 4271402275, choose `Retry now`. `j.order(4271402275)["status"]` moves back to `generating` and a design job goes into the order's thread (real or scripted, as above).
- **Etsy and Printify buttons.** `Ask for a new photo`, `Send …`, `Answer on Etsy`, `Reply with price` and `Send a reminder now` open Etsy in a new tab, and `Approve in Printify` opens printify.com. Catch the tab with `page.context.expect_page()`, record its URL, and close it. The journey's routes answer Etsy with a placeholder. The card then reads `Opened the order on Etsy in a new tab…` or `Opened Printify in a new tab…`. On Mei's shipped note, `Send on Etsy` reads `Opened the order on Etsy. Open the conversation with Mei and use the Listings extension to insert the message.`
- **Proof.** One snapshot and screenshot per status, plus the order record (`j.order(<receipt>)`) before and after each action.

## Gotchas

- `journeys/order_statuses.py` visits every seeded order and logs its list group, heading and buttons, with a snapshot and screenshot each; it proved this table live on 2026-12-20. `journeys/order_pick_a_proof.py` drives Pick a proof's actions end to end.
- Some statuses have no seeded order: `Checking the photo`, `Reminder sent to <name>`, `Delivered`, and the blocked cards `The design run failed` and `The order is blocked`. So do the ship-by card and the card that asks what a seller message was. Report them `verified-unreachable` unless a recipe seeds one.
- Mei's `Track on …` needs the shipped note sent and a parcel with a tracking link; the seed's parcel has none, so it never shows.
- Deadlines never run in a verification run, so Proof sent stays Proof sent. The reminder state is seeded as its own order (Kai).
- A screenshot waits for every image to finish loading, and the first mockup render of a page can take most of a minute.
- The Etsy hand-offs stop at the link: sending a message is `verified-unreachable` (prerequisite: the seller's Etsy sign-in and a real conversation), and the status moves on only when [the extension](./extension.md) reports the message sent. `Approve in Printify` opens printify.com, which no journey route answers; close the tab at once and assert only its URL (prerequisite for more: the seller's Printify account).
- The Generating order's turn never ends, so the status stays visible for the whole run. Do not wait for it to finish.
- `Locked: the order was cancelled.` can't be reached: a cancelled order shows no `Edit` pills to open the tools from. Report it `verified-unreachable`.
- Retrying the Blocked order or choosing Make it anyway changes the seed; relaunch before recipes that need those statuses.
- On phones the Etsy buttons read `Send from your computer`, then `Ready on your computer: …`; see [phone](./phone.md).
- The page holds an event stream open. Never wait for network idle.
