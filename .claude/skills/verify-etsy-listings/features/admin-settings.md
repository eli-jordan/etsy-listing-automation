# Admin: settings

The Settings half of Admin edits `settings.yaml`, keeping its comments. AI sets the order of AI providers, their models, batch drafting and time limits. Template rendering sets the limits on how far a listing may move, scale or tilt a design. Custom designs holds the custom-order settings in two tabs: Orders (reply and print-anyway hours, free revisions) and Design agent (the T3 project and its setup, the image providers and design-run budgets). Buyer messages are set on each custom listing ([buyer messages](./editor-buyer-messages.md)).

## Sub-features

- `admin-ai-providers` reorders providers, turns them on or off, and picks models and reasoning, keeping at least one on.
- `admin-ai-limits` sets batch drafting, market SEO scoring and AI time limits.
- `admin-rendering` reviews and saves template position limits, refitting Marigold templates.
- `admin-custom` edits the custom designs settings, saving on blur.
- `admin-t3-setup` sets up the T3 project for design runs and lists what it cannot fix.

## How to get to it (user POV)

- Choose `Admin`, then a link under `Settings settings.yaml`: `AI` (`?section=ai`), `Template rendering` (`?section=rendering`), `Custom designs` (`?section=custom`).

## Driving it with verify.py

Preconditions:

- A fresh launch: canned model lists in a `--fake` run, `custom_designs.design_runs.t3_project: shop-workspace` (`--fake`) or the run's own project (real).

- **Providers.** Run `verify.py browser goto "/admin?section=ai"`. Heading `AI providers` and status `Model lists loaded. Cached for 30 minutes.` show. Focus `Move Codex. Use the up and down arrow keys.` and press ArrowDown: the provider order in `settings.yaml` changes.
- **Last provider.** Turn providers off until one is left: only then does `At least one provider stays on` show on the last one.
- **Time limits.** In region `AI time limits`, focus slider `Per step` and press ArrowRight until the step limits outgrow the run limit. A status reads `Run limit increased from <a> to <b> minutes to allow <n> providers × <m> minutes. Both values save together.` (for example `from 42 to 45 minutes to allow 3 providers × 15 minutes`), and both limits change in `settings.yaml`.
- **Rendering.** Run `verify.py browser goto "/admin?section=rendering"`. In region `Template positions`, move slider `Largest`, then choose `Review and save…`. Confirm in dialog `Save new limits?` (or `Refit 1 Marigold template?` with `Save and refit`). `settings.yaml` gets only the changed leaf, for example `template_positions.scale.max`.
- **Custom designs.** Run `verify.py browser goto "/admin?section=custom"`. In the `Orders` tab, fill the textbox `Free revisions` (`get_by_role("textbox", name="Free revisions")`) and press Tab. `custom_designs` changes in `settings.yaml`.
- **T3 setup.** Choose tab `Design agent` (`--role tab --name "Design agent"`). In region `T3 project`, choose `Set up`. In a `--fake` run the only thing left is `The app can't find t3.`; the workspace's `AGENTS.md` gains the design-run note and `CLAUDE.md` imports it (`@AGENTS.md`). In a real run the status reads `Ready`.
- **Proof.** Screenshot each section, and read back `settings.yaml`, `AGENTS.md` and `CLAUDE.md`.

## Gotchas

- Model lists are canned (`ModelCli`) in a `--fake` run. Refreshing real lists is `verified-unreachable` there (prerequisite: signed-in Codex, Claude or Grok CLIs on PATH, which the fake run strips).
- `Free revisions` names both a group and the textbox inside it; use role `textbox`.
- The `Design agent` tab's name can carry a status icon's text after it, so match it without `--exact`.
- `T3 project setup`: a real run launches with its own T3 project needing setup; `journeys/real_t3_setup.py` presses `Set up` in tab `Design agent`, waits for status `Ready`, and checks `.claude/settings.json` (no server pinned, the run's Kie key folder kept), the `AGENTS.md` note and the `CLAUDE.md` import. In a `--fake` run the client host has no `t3`, so `Set up` writes no `.claude/settings.json` and reports `The app can't find t3.`
- Rendering limits that put a seeded position outside the range show issues in the editor; see [deploy](./deploy.md) `deploy-issues`.
