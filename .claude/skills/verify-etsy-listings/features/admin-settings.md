# Admin: settings

The Settings half of Admin edits `settings.yaml`, keeping its comments. AI sets the order of AI providers, their models, batch drafting and time limits. Template rendering sets the limits on how far a listing may move, scale or tilt a design. Custom designs holds the custom-order settings (reply and print-anyway hours, free revisions, providers, T3 project and design-run budgets, upscaler), the T3 project setup and the buyer message templates.

## Sub-features

- `admin-ai-providers` reorders providers, turns them on or off, and picks models and reasoning, keeping at least one on.
- `admin-ai-limits` sets batch drafting, market SEO scoring and AI time limits.
- `admin-rendering` reviews and saves template position limits, refitting Marigold templates.
- `admin-custom` edits the custom designs settings, saving on blur.
- `admin-t3-setup` sets up the T3 project for design runs and lists what it cannot fix.
- `admin-buyer-messages` edits the buyer message templates in `common-copy/`.

## How to get to it (user POV)

- Choose `Admin`, then a link under `Settings settings.yaml`: `AI` (`?section=ai`), `Template rendering` (`?section=rendering`), `Custom designs` (`?section=custom`).

## Driving it with verify.py

Preconditions:

- A fresh launch: canned model lists, `custom_designs.design_runs.t3_project: shop-workspace`.

- **Providers.** Run `verify.py browser goto "/admin?section=ai"`. Heading `AI providers` and status `Model lists loaded. Cached for 30 minutes.` show. Focus `Move Codex. Use the up and down arrow keys.` and press ArrowDown: the provider order in `settings.yaml` changes. Turning off all but one shows `At least one provider stays on`.
- **Time limits.** In region `AI time limits`, move slider `Whole run` with the arrow keys. A status like `Run limit increased from 20 to 30 minutes…` appears, and `settings.yaml` changes.
- **Rendering.** Run `verify.py browser goto "/admin?section=rendering"`. In region `Template positions`, move slider `Largest`, then choose `Review and save…`. Confirm in dialog `Save new limits?` (or `Refit 1 Marigold template?` with `Save and refit`). `settings.yaml` gets only the changed leaf, for example `template_positions.scale.max`.
- **Custom designs.** Run `verify.py browser goto "/admin?section=custom"`. In region `Custom designs`, fill `Free revisions` and blur. `custom_designs` changes in `settings.yaml`.
- **T3 setup.** In group `T3 project setup`, choose `Set up`. It writes the skill and settings files into the workspace, and lists what it cannot fix, such as `The app can't find t3.`
- **Buyer messages.** In region `Buyer messages`, open `Proof` on its shop default and choose `Edit`. The textarea labelled `Proof text` is read-only and a note names `common-copy/buyer_messages/default-proof.md`; `Edit for this listing only` makes it editable and writes the text into `listing.yaml`, and the default file doesn't change.
- **Proof.** Screenshot each section, and read back `settings.yaml` and the message file.

## Gotchas

- Model lists are canned (`ModelCli`). Refreshing real lists is `verified-unreachable` (prerequisite: signed-in Codex, Claude or Grok CLIs on PATH, which the run strips).
- `T3 project setup`: a real run launches with its own T3 project needing setup; `journeys/real_t3_setup.py` presses `Set up` in tab `Design agent` and waits for status `Ready` (the agent's env keeps the run's workspace for its Kie key). In a `--fake` run the client host has no `t3`, so it reports `The app can't find t3.`
- Rendering limits that put a seeded position outside the range show issues in the editor; see [deploy](./deploy.md) `deploy-issues`.
