# Order tools

The order page's tools let the seller act on an order's design. The design editor runs the design agent to refine a version or generate new ones. The mockup tool adjusts the template or position for this order. `Not right?` corrects how a buyer message was read. Timeline filters narrow the history. Every agent job on an order goes into that order's one T3 thread, and `Open agent session` links that thread once it exists. A blocked print file can be supplied by hand, fixed with an agent, or printed anyway. `Send proof for approval` hands the proof to Etsy, where the extension takes over.

## Sub-features

- `tool-design-editor` edits the current version or generates new ones with notes, models and a generation budget.
- `tool-mockup` adjusts the order's mockup position or template, or resets it to the listing's.
- `tool-not-right` reclassifies a classified buyer message (for example, as a question).
- `tool-timeline` filters the timeline to All, Messages or App.
- `tool-agent-session` links the order's one T3 thread, once its first agent job has started it.
- `tool-print-file` supplies a print file, sends a print-file job into the order's thread, or prints anyway on an order blocked on its print file.
- `tool-send-proof` opens the order on Etsy with the `#studio-assist=proof` hand-off.

## How to get to it (user POV)

- On an order page: `Edit design` (the pill on the design), `Refine design`, `Edit again` or `Generate anyway` open the design editor; `Edit mockup` or `Adjust mockup` open the mockup tool.
- `Not right?` sits on each classified buyer message in the timeline; radiogroup `Show` sits above the timeline.
- `Open agent session` links sit in the design editor, in the Next step card and on timeline run events, once the order has a thread.

## Driving it with verify.py

Preconditions:

- A fresh launch. In a real run, edit and generate jobs are turns of real T3 Code in the order's thread in the run's own project, spending Kittl/Kie credit under the $1.00 cap (minutes each); in a `--fake` run the scripted agent saves one version about 4s after the turn is sent.
- `journeys/order_pick_a_proof.py` drives the editor, mockup and hand-off on Pick a proof: `verify.py journey .claude/skills/verify-etsy-listings/journeys/order_pick_a_proof.py --run NAME`.

- **Design editor.** On 4271093384, choose `Refine design`. In dialog `Design editor`, fill `Notes for the agent` and choose `Run design agent`. Status `Design agent working` shows. When `order.json` gains a version, status returns to `awaiting_review` with the new version current, and `Run design agent` is offered again. `Done` closes it.
- **One thread.** After that first run, `.state/orders/4271093384/runs/thread.json` holds the order's thread. Run the editor a second time: the second pass goes into the same thread (`thread.json` unchanged), and `Open agent session` in the editor links it.
- **Generate new.** In the editor, choose radio `Generate new` in radiogroup `Job`, tick a model and set `Generations`, then run. A generate job is queued into the order's thread, and a version arrives from the real or scripted agent.
- **Mockup.** Choose `Adjust mockup`. In dialog `Mockup`, turn on switch `Adjust position`, focus `Design position — drag to move, arrow keys to nudge` and press ArrowRight. `order.json` gets `mockup.position`, and the design caption reads `adjusted for this order`. `Reset to listing` clears it. Choosing another template's row, then `Use for this order`, sets `mockup.template`.
- **Not right?** On 4270811257, find the buyer message `Can her eyes be greener like the photo?`, choose `Not right?`, then menuitem `Mark as question`, then `Confirm`. Check that `.state/conversations/4270811257.jsonl` contains a seller reading with `value` set to `question` and the timeline reads `Marked as Question. Nothing changed: …`.
- **Timeline.** In radiogroup `Show`, choose `Messages`: only buyer and seller messages remain in `timeline-scroll` (test id). `App` shows app events.
- **Agent session.** `Open agent session` is a plain link to the order's thread (the scripted thread's URL in a `--fake` run, the real T3 thread in a real run). It shows only once the order has a thread and starts nothing.
- **Fix with an agent.** On Lou's order (4271093398), choose `Fix with an agent` in `region "Next step"`. A print-file job goes into the order's thread (`.state/orders/4271093398/runs/thread.json` appears) and `Open agent session` shows in the card. In a `--fake` run the scripted agent makes no print file, so the order stays blocked on its print file.
- **Send proof.** Choose `Send proof for approval` inside `expect_page()`. The new tab's URL is `https://www.etsy.com/your/orders/sold?order_id=4271093384#studio-assist=proof` (answered by a placeholder), and the card reads `Opened the order on Etsy in a new tab…`. The order's status does not change.
- **Proof.** For the journey: `journey.log`, seven screenshots and three ARIA snapshots in `evidence/order_pick_a_proof/`, with `order.json` values in the log. For the thread steps, read back `runs/thread.json` before and after.

## Gotchas

- Proven live on 2026-12-03: the design editor (refine), mockup position and Send proof, through the journey.
- In a `--fake` run the scripted agent saves a magenta key-colour placeholder; a real run saves the skill's real design. Each real design run is held to $0.50, and runs stop starting once the run has spent $1.00.
- In a real run every brief names the run's app with `--server <run URL>`, so the agent's `etsy-listings design` calls reach the run, never the live app. A real design run's thread is titled `Custom order <receipt>` in the run's T3 project.
- While a dialog is open the page behind is inert, so the Next card's `Open agent session` link is found by CSS (`.ox-next a`), not by role.
- `tool-print-file`: Kim's (4271093397) and Lou's (4271093398) orders are seeded blocked on their print file, with a failed `print/cut.png` for Print anyway. `Supply a print file` takes a PNG through the hidden input `get_by_label("Print file", exact=True)` (the plain label also matches the `Fix the print file` group). In a real run, Supply and Print anyway move the order to finishing; the print file uploads to Printify for real, then the order guard refuses the create, and the order shows `Blocked` with `verify-etsy-listings refused: creating a Printify order…`. `journeys/real_print_file.py` drives all three, Fix with an agent included (a real turn in the order's thread). Cleanup archives the uploads. In a `--fake` run the order step is never scheduled, so the order stays finishing.
- In a real run `Fix with an agent` sends a real print-file turn into the order's thread in the run's project (cleanup removes the project with its threads).
- `Not right?` appears on every classified buyer message: Marco's change request, Ada's question and Jo's approval among them.
- The flat-lay template has no crimson or white photos, so Marco's (Crimson) and Jo's (White) mockups say `No mockup photo in …`. Use Hannah's or another Ivory order for mockup recipes.
