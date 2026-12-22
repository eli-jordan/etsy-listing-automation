# Order tools

The order page's tools let the seller act on an order's design. The design editor runs the design agent to refine a version or generate new ones. The mockup tool adjusts the template or position for this order. `Not right?` corrects how a buyer message was read. Timeline filters narrow the history. The `Buyer and ship dates` panel shows the ship-by date and drafts the note that moves it. Every agent job on an order goes into that order's one T3 thread, and `Open agent session` links that thread once it exists. A blocked print file can be supplied by hand, fixed with an agent, or printed anyway. A message the app drafts for the buyer (a proof, a reminder, a shipped note, a new ship-by date) waits at the end of the timeline: the seller edits it and presses `Send`, which approves it for the Studio assist extension to send on Etsy, and can cancel it until it goes.

## Sub-features

- `tool-design-editor` edits the current version or generates new ones with notes, models and a generation budget.
- `tool-mockup` adjusts the order's mockup position or template, or resets it to the listing's.
- `tool-not-right` reclassifies a classified buyer message (for example, as a question).
- `tool-timeline` filters the timeline to All, Messages or App; the message to send shows under All and Messages.
- `tool-agent-session` links the order's one T3 thread, once its first agent job has started it.
- `tool-print-file` supplies a print file, sends a print-file job into the order's thread, or prints anyway on an order blocked on its print file.
- `tool-review-send` reviews a drafted message at the end of the timeline (`listitem "Message to send"`): `Edit` / `Undo changes`, then `Send` approves it into the app's outbox, and `Cancel` withdraws it while it waits. The line under it says whether the extension is online.
- `tool-ship-by` shows the buyer, the recipient and the ship-by date, and drafts a note that moves the date once on Etsy when it sends (`Move date and send`).

## How to get to it (user POV)

- On an order page: `Edit design` (the pill on the design), `Refine design`, `Edit again` or `Generate anyway` open the design editor; `Edit mockup` or `Adjust mockup` open the mockup tool.
- `Not right?` sits on each classified buyer message in the timeline; radiogroup `Show` sits above the timeline.
- `Open agent session` links sit in the design editor, in the Next step card and on timeline run events, once the order has a thread. While a run works, the editor shows `Design agent working` and the link is only on the Next step card.
- `Extend` in region `Buyer and ship dates`, or `/orders/<receipt>?extend`, opens the ship-by picker.
- `Review the proof ↓`, `Review the note ↓` or `Review the message ↓` on the Next step card (or `Review & send` on the Orders list) scrolls to the message to send.

## Driving it with verify.py

Preconditions:

- A fresh launch. In a real run, edit and generate jobs are turns of real T3 Code in the order's thread in the run's own project, spending Kittl/Kie credit under the $1.00 cap (minutes each); in a `--fake` run the scripted agent saves one version about 4s after the turn is sent.
- `journeys/order_pick_a_proof.py` drives the editor, mockup, and approving then cancelling the proof message on Pick a proof: `verify.py journey .claude/skills/verify-etsy-listings/journeys/order_pick_a_proof.py --run NAME`.

- **Design editor.** On 4271093384, choose `Refine design`. In dialog `Design editor`, fill `Notes for the agent` and choose `Run design agent`. Status `Design agent working` shows. When `j.order(4271093384)["versions"]` gains a version, `status` returns to `awaiting_review` with the new version current, and `Run design agent` is offered again. `Done` closes it.
- **Editor on a revision.** On Marco's order (4270811257) the design's pills are `Edit design` and `Edit mockup` (both read `Edit`), and the Next step card offers `Review the proof ↓`, `Edit again` and `Adjust mockup`. `Edit design` or `Edit again` opens dialog `Design editor` with radiogroup `Job` (`Edit Revision 1`, `Generate new`), textbox `Notes for the agent`, spinbutton `Generations` and `Run design agent`.
- **One thread.** After that first run, `.state/orders/4271093384/runs/thread.json` holds the order's thread. Run the editor a second time: the second pass goes into the same thread (`thread.json` unchanged), and `Open agent session` in the editor links it.
- **Generate new.** In the editor, choose radio `Generate new` in radiogroup `Job`, tick a model and set `Generations`, then run. A generate job is queued into the order's thread, and a version arrives from the real or scripted agent.
- **Mockup.** Choose `Adjust mockup`. In dialog `Mockup`, turn on switch `Adjust position`, focus `Design position — drag to move, arrow keys to nudge` and press ArrowRight. `j.order(4271093384)["mockup"]` gets `position`, and the design caption reads `adjusted for this order`. `Reset to listing` clears it. Choosing another template's row, then `Use for this order`, sets `mockup.template`.
- **Not right?** On 4270811257, find the buyer message `Can her eyes be greener like the photo?`, choose `Not right?`, then menuitem `Mark as question`, then `Confirm`. The timeline reads `Marked as Question. Nothing changed: the order is awaiting review.`, and `j.conversation(4270811257)` gains a reading with `by: seller` and `value: question`.
- **Timeline.** In radiogroup `Show`, choose `Messages`: only buyer and seller messages, and the message to send, remain in `timeline-scroll` (test id). `App` shows app events and hides the message to send.
- **Agent session.** `Open agent session` is a plain link to the order's thread (the scripted thread's URL in a `--fake` run, the real T3 thread in a real run). It shows only once the order has a thread and starts nothing.
- **Fix with an agent.** On Lou's order (4271093398), choose `Fix with an agent` in `region "Next step"`. A print-file job goes into the order's thread (`.state/orders/4271093398/runs/thread.json` appears) and `Open agent session` shows in the card. In a `--fake` run the scripted agent makes no print file, so the order stays blocked on its print file.
- **Review and send.** On 4271093384, choose `Review the proof ↓` in `region "Next step"`. `listitem "Message to send"` reads `Draft`, `Proof`, the drafted text, `Send`, `Edit`, and, without the extension, `Studio assist hasn't checked in yet: it sends once Chrome is open with the extension` with an `Open on Etsy` fallback. Choose `Send`: the h2 becomes `Proof on its way to Hannah`, `j.outbox(4271093384)["state"]` is `approved`, and `j.order(4271093384)["status"]` does not change. The entry reads `Approved <time> · …` with `Cancel`; choosing it brings back `Review the proof ↓` and `j.outbox(4271093384)` becomes None.
- **Ship-by.** Run `verify.py browser goto "/orders/4271093384?extend"`. Region `Buyer and ship dates` reads `Hannah Etsy buyer · Ship by In 6 days <date> · Extend · name not known recipient · No ship date yet`, and the picker is open: select `New date` offers 21 dates (`<day> (+1 day)` …). Choose a date, then `Review the note ↓`: the message to send is tagged `New ship-by date`, reads `Moves Etsy's ship-by date from <due> to <new> when it sends`, and offers `Move date and send`, `Edit` and `Not now`. `Not now` drops the draft. Choose `I changed it on Etsy` instead: the panel reads `… · moved from <due>` and `Extend` is gone (Etsy takes one change per order).
- **Proof.** For the journey: `journey.log`, nine screenshots and four ARIA snapshots in `evidence/order_pick_a_proof/`, with `j.order` and `j.outbox` checks in the log. For the thread steps, read back `runs/thread.json` before and after.

## Gotchas

- Proven live on 2026-12-22: the design editor (refine), mockup position, and approving then cancelling the proof message, through the journey; the ship-by note draft and the timeline filters through a scratch journey.
- In a `--fake` run the scripted agent saves a placeholder; a real run saves the skill's real design. Each real design run is held to $0.50, and runs stop starting once the run has spent $1.00.
- In a real run every brief names the run's app with `--server <run URL>`, so the agent's `etsy-listings design` calls reach the run, never the live app. A real design run's thread is titled `Custom order <receipt>` in the run's T3 project.
- While a dialog is open the page behind is inert, so the Next card's `Open agent session` link is found by CSS (`.ox-next a`), not by role.
- `tool-print-file`: Kim's (4271093397) and Lou's (4271093398) orders are seeded blocked on their print file, a see-through `versions/v1.png` that Print anyway sends. `Supply a print file` takes a PNG through the hidden input `get_by_label("Print file", exact=True)` (the plain label also matches the `Fix the print file` group). In a real run, Supply and Print anyway move the order to finishing; the print file uploads to Printify for real, then the order guard refuses the create, and the order shows `Blocked` with `verify-etsy-listings refused: creating a Printify order…`. `journeys/real_print_file.py` drives all three, Fix with an agent included (a real turn in the order's thread). Cleanup archives the uploads. In a `--fake` run the order step is never scheduled, so the order stays finishing.
- In a real run `Fix with an agent` sends a real print-file turn into the order's thread in the run's project (cleanup removes the project with its threads).
- `Not right?` appears on every classified buyer message: Marco's change request, Ada's question and Jo's approval among them.
- The flat-lay template has no crimson or white photos, so Marco's (Crimson) and Jo's (White) mockups say `No mockup photo in …`. Use Hannah's or another Ivory order for mockup recipes.
- The design pills' visible text is `Edit`, but their names are `Edit design` and `Edit mockup`; `--name Edit --exact` matches neither.
- The `Ship-by date at risk` card with `Dismiss` needs a Printify ship estimate or a ship-by date within 36 hours; the seed has neither, so it is `verified-unreachable`.
- An approved message is sent only by an extension that polls the run's app. Without `--extension` it stays `approved`; with it, the run's extension claims it and retries, since every Etsy page is unreachable (see [extension](./extension.md)). `sending now`, `Sent`, `Not sent: …` with `Try again` / `Put aside` after retries run out, and the read-back from a real conversation are `verified-unreachable` beyond that (prerequisite: the seller's Etsy sign-in and a real buyer).
- Not driven by any recipe yet: the seller-message tagging card `What was this message?`, `Open conversation on Etsy` in the timeline, and an Etsy hand-off on a phone (`Send from your computer`, which shows only for a step with nothing drafted, such as Ada's question).
