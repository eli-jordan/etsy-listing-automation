# Order tools

The order page's tools let the seller act on an order's design. The design editor runs the design agent to refine a version or generate new ones. The mockup tool adjusts the template or position for this order. `Not right?` corrects how a buyer message was read. Timeline filters narrow the history. Agent sessions open the design agent's thread. A blocked print file can be supplied by hand, fixed with an agent, or printed anyway. `Send proof for approval` hands the proof to Etsy, where the extension takes over.

## Sub-features

- `tool-design-editor` edits the current version or generates new ones with notes, models and a generation budget.
- `tool-mockup` adjusts the order's mockup position or template, or resets it to the listing's.
- `tool-not-right` reclassifies a buyer message (for example, as a question).
- `tool-timeline` filters the timeline to All, Messages or App.
- `tool-agent-session` opens a design run's agent session, or starts one to work with an agent.
- `tool-print-file` supplies a print file, fixes it with an agent, or prints anyway on an order blocked on its print file.
- `tool-send-proof` opens the order on Etsy with the `#studio-assist=proof` hand-off.

## How to get to it (user POV)

- On an order page: `Edit design` (the pill on the design), `Refine design`, `Edit again` or `Generate anyway` open the design editor; `Edit mockup` or `Adjust mockup` open the mockup tool.
- `Not right?` sits on a classified buyer message in the timeline; radiogroup `Show` sits above the timeline.
- `Open agent session` links sit on timeline run events and in the Next step card while a run works.

## Driving it with verify.py

Preconditions:

- A fresh launch. In a real run, edit and generate runs are real T3 Code runs in the run's own project, spending Kittl/Kie credit under the $1.00 cap (minutes each); in a `--fake` run the scripted agent saves one version about 4s after a run starts.
- `journeys/order_pick_a_proof.py` drives the editor, mockup and hand-off on Pick a proof: `verify.py journey .claude/skills/verify-etsy-listings/journeys/order_pick_a_proof.py --run NAME`.

- **Design editor.** On 4271093384, choose `Refine design`. In dialog `Design editor`, fill `Notes for the agent` and choose `Run design agent`. Status `Design agent working` shows. When `order.json` gains a version, status returns to `awaiting_review` with the new version current, and `Run design agent` is offered again. `Done` closes it.
- **Generate new.** In the editor, choose radio `Generate new` in radiogroup `Job`, tick a model and set `Generations`, then run. A generate run is queued, and a version arrives from the real or scripted agent.
- **Mockup.** Choose `Adjust mockup`. In dialog `Mockup`, turn on switch `Adjust position`, focus `Design position — drag to move, arrow keys to nudge` and press ArrowRight. `order.json` gets `mockup.position`, and the design caption reads `adjusted for this order`. `Reset to listing` clears it. Choosing another template's row, then `Use for this order`, sets `mockup.template`.
- **Not right?** On 4270811257, find the buyer message `Can her eyes be greener like the photo?`, choose `Not right?`, then menuitem `Mark as question`, then `Confirm`. `events.jsonl` records the new reading.
- **Timeline.** In radiogroup `Show`, choose `Messages`: only buyer and seller messages remain in `timeline-scroll` (test id). `App` shows app events.
- **Agent session.** Timeline run events carry link `Open agent session`, pointing at the seeded thread URL. In the editor, `Work on this with an agent` starts a session through the client host (no `t3` installed), so it reports that it cannot start.
- **Send proof.** Choose `Send proof for approval` inside `expect_page()`. The new tab's URL is `https://www.etsy.com/your/orders/sold?order_id=4271093384#studio-assist=proof` (answered by a placeholder), and the card reads `Opened the order on Etsy in a new tab…`. The order's status does not change.
- **Proof.** For the journey: `journey.log`, seven screenshots and three ARIA snapshots in `evidence/order_pick_a_proof/`, with `order.json` values in the log.

## Gotchas

- Proven live on 2026-12-03: the design editor (refine), mockup position and Send proof, through the journey.
- In a `--fake` run the scripted agent saves a magenta key-colour placeholder; a real run saves the skill's real design. Each real design run is held to $0.50, and runs stop starting once the run has spent $1.00.
- The scripted agent saves with the run's first allowed model; a run whose allowed models exclude every scripted choice fails, and the order turns Blocked.
- While a dialog is open the page behind is inert, so the Next card's `Open agent session` link is found by CSS (`.ox-next a`), not by role.
- `tool-print-file`: Kim's (4271093397) and Lou's (4271093398) orders are seeded blocked on their print file, with a failed `print/cut.png` for Print anyway. `Supply a print file` takes a PNG through the hidden input `get_by_label("Print file", exact=True)` (the plain label also matches the `Fix the print file` group). In a real run, Supply and Print anyway move the order to finishing; the print file uploads to Printify for real, then the order guard refuses the create, and the order shows `Blocked` with `verify-etsy-listings refused: creating a Printify order…`. `journeys/real_print_file.py` drives all three, Fix with an agent included (a real T3 session). Uploads stay in Printify's media library; cleanup reports them. In a `--fake` run the order step is never scheduled, so the order stays finishing.
- `Work on this with an agent` and `Fix with an agent` start a real T3 session in the run's project in a real run (cleanup removes the project with its threads). In a `--fake` run the client host has no `t3`, so they report that the session cannot start.
- `Not right?` appears only on classified buyer messages: Marco's change request and Jo's approval.
- The flat-lay template has no crimson or white photos, so Marco's (Crimson) and Jo's (White) mockups say `No mockup photo in …`. Use Hannah's or another Ivory order for mockup recipes.
