# Admin: settings

The Settings half of Admin edits `settings.yaml`, keeping its comments. Notifications chooses which iPhone notifications the shop sends. AI sets the order of AI providers, their models, batch drafting and time limits. Template rendering sets the limits on how far a listing may move, scale or tilt a design. Custom designs holds the custom-order settings in two tabs: Orders (reply and print-anyway hours, free revisions) and Design agent (the T3 project and its setup, the image providers and design-run budgets). Buyer messages are set on each custom listing ([buyer messages](./editor-buyer-messages.md)).

## Sub-features

- `admin-notifications` turns each kind of iPhone notification on or off; turning push on happens in the Home Screen app.
- `admin-ai-providers` reorders providers, turns them on or off, and picks models and reasoning from a fixed list, keeping at least one on.
- `admin-ai-limits` sets batch drafting, market SEO scoring and AI time limits.
- `admin-rendering` reviews and saves template position limits, refitting Marigold templates.
- `admin-custom` edits the custom designs settings, saving on blur.
- `admin-t3-setup` sets up the T3 project for design runs and lists what it cannot fix.

## How to get to it (user POV)

- Choose `Admin`, then a link under `Settings settings.yaml`: `Notifications` (`?section=notifications`), `AI` (`?section=ai`), `Template rendering` (`?section=rendering`), `Custom designs` (`?section=custom`). `Backup` (`?section=backup`) is [admin-backup](./admin-backup.md).

## Driving it with verify.py

Preconditions:

- A fresh launch: no `ai:` or `notifications:` block in `settings.yaml`, and `custom_designs.design_runs.t3_project: shop-workspace` (`--fake`) or the run's own project (real).

- **Notifications.** Run `verify.py browser goto "/admin?section=notifications"`. In a desktop or phone browser (not the Home Screen app) the page reads `Notifications go to iPhones. Turn them on from the Listings app on your iPhone's Home Screen.` Switches `Orders that need you`, `Follow-ups due`, `Shop alerts` and `Morning roll-up` show, with field `Roll-up time` (disabled while Morning roll-up is off, saved on blur). `Orders that need you` also covers an approved message that failed to send for good. Turn `Orders that need you` off: `settings.yaml` gets `notifications: {orders: false}`.
- **Providers.** Run `verify.py browser goto "/admin?section=ai"`. Heading `AI providers`; each provider has a switch (`Codex is step 1. Turn it off`, `Claude is step 2…`, `Grok is step 3…`), a move handle (`Move Codex. Use the up and down arrow keys.`) and selects `Codex model`, `Codex reasoning`, `Claude model`, `Claude reasoning`, `Grok model`. Focus `Move Codex. Use the up and down arrow keys.` and press ArrowDown: `ai.providers` in `settings.yaml` is written as `claudeAgent`, `codex`, `cursor` (Grok's entry), each `{name, enabled, model}`, with `options` once a reasoning level is picked.
- **Last provider.** Turn providers off until one is left: only then does `At least one provider stays on` show on the last one.
- **Time limits.** In region `AI time limits`, focus slider `Per step` and press ArrowRight twice. With the fresh defaults the status reads `Run limit increased from 20 to 21 minutes to allow 3 providers × 7 minutes. Both values save together.`, and both limits change in `settings.yaml`.
- **Rendering.** Run `verify.py browser goto "/admin?section=rendering"`. In region `Template positions`, move slider `Largest`, then choose `Review and save…`. Dialog `Save new limits?` lists the change (for example `Largest: 110% → 105%.`) with `Keep current limits` and `Save` (or `Refit 1 Marigold template?` with `Save and refit`). After `Save`, `settings.yaml` gets only the changed leaf under `template_positions`, for example `template_positions.scale.max`.
- **Custom designs.** Run `verify.py browser goto "/admin?section=custom"`. In the `Orders` tab, fill the textbox `Free revisions` (`get_by_role("textbox", name="Free revisions")`) and press Tab. `custom_designs` changes in `settings.yaml`.
- **T3 setup.** Choose tab `Design agent` (`--role tab --name "Design agent"`). In a `--fake` run region `T3 project` reads `Needs setup` with `The app can't find t3.`, `No .claude/skills/custom-order-design link to the repo's skill.`, `AGENTS.md doesn't explain how design runs find the repo.` and `CLAUDE.md doesn't import AGENTS.md.`, and a `Set up` button. Choose `Set up`: only `The app can't find t3.` is left, the workspace's `AGENTS.md` gains the design-run note and `CLAUDE.md` imports it (`@AGENTS.md`). In a real run the status reads `Ready`.
- **Proof.** Screenshot each section, and read back `settings.yaml`, `AGENTS.md` and `CLAUDE.md`.

## Gotchas

- Models come from a fixed list: there is no model-list status and no refresh.
- `Free revisions` names both a group and the textbox inside it; `--label "Free revisions"` matches both, so use role `textbox`.
- The `Design agent` tab's name can carry a status icon's text after it, so match it without `--exact`.
- `T3 project setup`: a real run launches with its own T3 project needing setup; `journeys/real_t3_setup.py` presses `Set up` in tab `Design agent`, waits for status `Ready`, and checks `.claude/settings.json` (no server pinned, the run's Kie key folder kept), the `AGENTS.md` note and the `CLAUDE.md` import. In a `--fake` run the client host has no `t3`, so `Set up` writes no `.claude/settings.json` and reports `The app can't find t3.`
- Turning push on, the devices list and the Home Screen badge need the Listings app installed on an iPhone's Home Screen: `verified-unreachable` in a run.
- Rendering limits that put a seeded position outside the range show issues in the editor; see [deploy](./deploy.md) `deploy-issues`.
