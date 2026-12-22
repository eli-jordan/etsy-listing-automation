# Order page statuses

The order page (`/orders/<receipt>`) shows one custom order: its status tag and progress, a Next step card saying what the seller does now, the design (or the buyer's photo before there is one), what the buyer sent, and a timeline. What the Next step card offers depends on the status. When the step sends the buyer a message the app has drafted, the card's main button is `Review the … ↓`, which scrolls to the draft at the end of the timeline; see [order tools](./order-tools.md).

## Sub-features

- `status-needs-photo`: Needs a clearer photo. Review the drafted request for a new photo, or generate anyway.
- `status-generating`: Generating. The design agent is working.
- `status-pick`: Pick a proof. Choose a candidate, review the proof message, refine, or adjust the mockup.
- `status-proof-sent`: Proof sent. Waiting for the buyer, with a drafted reminder.
- `status-revision`: Review revision. Check the revision and review its message.
- `status-question`: Buyer asked a question. Answer on Etsy.
- `status-extra-revision`: Extra revision requested. Review the drafted price reply, or make it anyway.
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
| Needs a clearer photo | 4270550912 | `Ask Priya for a new photo` | `Review the message ↓`, `Generate anyway`; the photo caption quotes `Too dark…` |
| Generating | 4271240006 | `The design agent is working` | `Generating…` (disabled) |
| Pick a proof | 4271093384 | `Pick the design for Hannah's proof` | `Review the proof ↓`, `Refine design`, `Adjust mockup`; radiogroup `Versions` |
| Proof sent | 4269902218 | `Waiting for Lena to reply` | `Review the message ↓` |
| Review revision | 4270811257 | `Check revision 1, then send it to Marco` | `Review the proof ↓`, `Edit again`, `Adjust mockup` |
| Buyer asked a question | 4271093392 | `Answer Ada's question` | `Answer on Etsy`, `Edit again` |
| Extra revision requested | 4271093390 | `Ines asked for an extra revision` | `Review the message ↓`, `Make it anyway` |
| Preparing print | 4271093391 | `Approved: making the print file` | `Preparing print…` (disabled) |
| Approve in Printify | 4269177730 | `Approve the order in Printify` | `Approve in Printify` |
| In production | 4271093393 | `In production` | none |
| Shipped | 4271093394 | `Send Mei the shipped note` | `Review the note ↓`, `Mark as sent`, `Skip this message` |
| Blocked | 4271402275 | `Start T3 Code` | `Retry now` |
| Cancelled | 4271093395 | `Cancelled` | none; the design and mockup have no `Edit` pills |
| No reply yet | 4271093396 | `No reply from Kai yet` | `Review the message ↓` |
| Blocked on its print file | 4271093397, 4271093398 | `The print file needs fixing` | `Retry now`, `Supply a print file`, `Fix with an agent`, `Print anyway` |

- **Groups.** On `/orders`, every order is under `Needs you` except Generating, Proof sent, Preparing print, In production and No reply yet (`Waiting`) and Cancelled (`Done`). Shipped is under `Needs you` while its shipped note is due.
- **Pick a candidate.** On 4271093384, choose radio `Candidate B` (its name runs on with the check and the model, so match without `--exact`). `img "Candidate B"` shows, `j.order(4271093384)["current_version"]` becomes `v2`, and the warning `Stray lettering in the lower corner` is visible.
- **Make it anyway.** On 4271093390, choose `Make it anyway`. The h2 becomes `The design agent is working` and `j.order(4271093390)["status"]` becomes `generating`. The job goes into the order's T3 thread; the revision comes from a real T3 design run (real run, minutes) or the scripted agent (`--fake`, about 4s).
- **Retry.** On 4271402275, choose `Retry now`. `j.order(4271402275)["status"]` moves back to `generating` and a design job goes into the order's thread (real or scripted, as above).
- **Review buttons.** `Review the proof ↓`, `Review the note ↓` and `Review the message ↓` scroll to `listitem "Message to send"` at the end of the timeline, where `Send` approves the drafted message for the extension; [order tools](./order-tools.md) drives it. After `Send` the h2 reads `<Kind> on its way to <name>` (for example `Proof on its way to Hannah`), the body `Approved. Chrome sends it on Etsy.`, and the order moves to `Waiting` on `/orders`. A photo request or a price leaves the status as it is; once read back, and until the buyer writes, the h2 reads `Waiting for Priya's new photo` (under Waiting, with `Generate anyway`) or `Create Ines' custom order` (under Needs you, with `Make it anyway`), with no message to send.
- **Etsy and Printify buttons.** Only a step with nothing to draft still hands off: Ada's `Answer on Etsy` opens Etsy in a new tab, and `Approve in Printify` opens printify.com. Catch the tab with `page.context.expect_page()`, record its URL, and close it. The journey's routes answer Etsy with a placeholder. The card then reads `Opened the order on Etsy in a new tab…` or `Opened Printify in a new tab…`.
- **Proof.** One snapshot and screenshot per status, plus the order record (`j.order(<receipt>)`) before and after each action.

## Gotchas

- `journeys/order_statuses.py` visits every seeded order and logs its list group, heading and buttons, with a snapshot and screenshot each; it proved this table live on 2026-12-22. `journeys/order_pick_a_proof.py` drives Pick a proof's actions end to end.
- Some statuses have no seeded order: `Checking the photo`, `Reminder sent to <name>`, `Delivered`, and the blocked cards `The design run failed` and `The order is blocked`. So do the ship-by card and the card that asks what a seller message was. Report them `verified-unreachable` unless a recipe seeds one.
- Mei's `Track on …` needs the shipped note sent and a parcel with a tracking link; the seed's parcel has none, so it never shows.
- Deadlines never run in a verification run, so Proof sent stays Proof sent. The reminder state is seeded as its own order (Kai).
- A screenshot waits for every image to finish loading, and the first mockup render of a page can take most of a minute.
- An approved message stays `on its way`: in a run nothing sends it, since the run's own extension (`launch --extension`) finds every Etsy page unreachable and retries (see [extension](./extension.md)). The status moves on only once the message is read back from a real conversation: `verified-unreachable` (prerequisite: the seller's Etsy sign-in and a real buyer). `Approve in Printify` opens printify.com, which no journey route answers; close the tab at once and assert only its URL (prerequisite for more: the seller's Printify account).
- The Generating order's turn never ends. About 20 minutes into a run the app gives up on it, and the order becomes Blocked (`The design run failed`) and joins Needs you, so counts rise by one. Do not wait for it to finish.
- `Locked: the order was cancelled.` can't be reached: a cancelled order shows no `Edit` pills to open the tools from. Report it `verified-unreachable`.
- Retrying the Blocked order or choosing Make it anyway changes the seed; relaunch before recipes that need those statuses.
- On phones the review buttons are full-width glass buttons with the same names; see [phone](./phone.md).
- The page holds an event stream open. Never wait for network idle.
