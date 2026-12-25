# etsy-listings verification map

This directory is the maintained source for verifying the user-facing behaviour of the etsy-listings app: the web UI, the `etsy-listings` CLI and the Listings Chrome extension. Read this index before driving the app, then use the matching feature file as the recipe. `verify.py` is the command [SKILL.md](../SKILL.md) defines.

## Baseline preconditions

- A run launched with `verify.py launch` and a healthy `verify.py doctor`. Add `--extension` for the extension.
- The app at the URL launch printed, serving `<runs>/<run>/workspace`. Never drive an instance this run did not start.
- The seeded workspace (`scripts/seed.py`) contains these listings:
  - `take-a-hike`: a **custom** listing ("Designed per order"). It has two buyer questions (photo, name), the brief "A woodcut of the {subject}.", proofs nano-banana-2.1 and gpt-image-2, and proof mockup `flat-lay-01`.
  - `take-a-hike-classic`: a **stock** copy ("One design file") with `designs/take-a-hike.png`, colours black, blue-jean, ivory and moss, inline NOK prices, empty title and tags.
- Mockup templates: `flat-lay-01` (colour-matrix: black, blue-jean, ivory, moss), `colour-chart-01` (multiple) and `marigold-shirt` (one photo, renderer `photo-warp`).
- `prompts/` holds the SEO, brief and market-queries prompts, so AI Mode is ready. `settings.yaml` names the T3 project: the run's own (real) or `shop-workspace` (scripted, `--fake`).
- In a `--fake` run, `shop.yaml` has no `printify.shop_id` or `etsy.shop_id`, so deploy's Printify and Etsy stages report themselves blocked and only renders run. A real run copies the live `shop.yaml` (the real shop ids and listing defaults), `.env`, `garment-profiles/` and `pricing-plans/`, and gives `take-a-hike-classic` a 4200×4800 synthetic design, `designs/verify-print-size.png`, priced at 349 NOK for each of the live profile's sizes, so it can deploy as a real draft. `pricing-plans/tee-basic.yaml` is the seeded pricing plan (a real run adds the live plans). There is no listing template, batch or `backup:` block.
- One custom order per order-page status, all on `take-a-hike`. Deadlines, print files and Printify checks never run, so these hold for the whole run:

| Status | Receipt | Buyer |
|---|---|---|
| Needs a clearer photo | 4270550912 | Priya |
| Generating | 4271240006 | Sam (its design run is held and never finishes) |
| Pick a proof | 4271093384 | Hannah (candidates v1, v2) |
| Proof sent | 4269902218 | Lena |
| Review revision | 4270811257 | Marco |
| Buyer asked a question | 4271093392 | Ada |
| Extra revision requested | 4271093390 | Ines |
| Preparing print | 4271093391 | Tomas |
| Approve in Printify | 4269177730 | Jo |
| In production | 4271093393 | Ravi |
| Shipped | 4271093394 | Mei |
| Blocked (T3 not running) | 4271402275 | Noor |
| Cancelled | 4271093395 | Olu |
| No reply yet (reminder drafted) | 4271093396 | Kai |
| Blocked on its print file (for Supply a print file) | 4271093397 | Kim |
| Blocked on its print file (for Fix with an agent, Print anyway) | 4271093398 | Lou |

## What answers each service

A run is real unless it was launched with `--fake`. [SKILL.md](../SKILL.md) lists the guards and which features reach a real service.

| Service | Real run (default) | `--fake` run |
|---|---|---|
| Etsy listings, shop, sections, market | The real shop, guarded: drafts only, deletes only its own | `FakeClients`, in memory |
| Etsy receipts | The server takes in no receipts: Sync shows `This server doesn't sync orders.`, and no real receipt is read or written; a seeded order's receipt is made up (test recipient) so fulfilment reaches the order step | Fake receipts, none seeded |
| Printify products | Real, guarded: recorded, deleted at cleanup | `FakeClients` |
| Printify orders | A job places finishing orders: the print file uploads for real, then the guard refuses the create like a Printify 403, so the order shows blocked with the reason | Fake (no job creates one) |
| Deploy plan/apply | Real Printify product and Etsy draft; `Publish on Etsy` is refused | Render only; Printify and Etsy stages show "Blocked" |
| T3 Code design runs | Real, in the run's own T3 project: one thread per order and one per custom listing's samples, each job a turn whose brief names the run's app with `--server`; spending Kittl/Kie credit under the $1.00 cap; the seeded Generating order's run is held, never started | Scripted `t3`: the same threads; each turn saves a placeholder design (or the samples' proofs) after about 4s and ends with `design finish`; the Generating order's turn never ends |
| Marigold worker | The seller's installed worker | `tests.support.marigold.PreparationRuntime` |
| Codex, Claude, Grok (AI Mode, briefs) | The signed-in CLIs, with the seller's home (spends AI plans, not money) | `tests.support.ai_runs.ChainProvider` |
| restic | The seller's installed binary, only run; the repository and backup state stay in the run | `tests.support.restic.InMemoryRestic` |
| etsy.com pages in the browser | Chromium host rules and journey routes: a placeholder page or a synthetic fixture. Nothing is sent | The same |

## Driving conventions

- Start every recipe from a fresh launch unless its preconditions say otherwise. A mutation (delete, rename, deploy, status change) changes the seed for later recipes, so prefer one run per mutating recipe, or order recipes so the mutation comes last. Three orders matter across features:
  - run a batch deploy ([deploy](./deploy.md), [listings](./listings.md)) before any single deploy, since a deployed `take-a-hike-classic` leaves the batch nothing to apply;
  - run the currency change ([admin-shop](./admin-shop.md)) last or in its own run, since it makes every listing's prices invalid;
  - run `setup` ([cli](./cli.md)) last, since it copies the seven default buyer messages and the four default follow-up messages into `common-copy/` and adds the Polaroid graphic component.
- Prefer ARIA roles and accessible names over CSS selectors. Where the app offers no role, the feature file names the class `tests/browser/` uses.
- Treat every command as literal: keep quoted names, punctuation (`…`, `→`, `—`, typographic apostrophes) and flags unchanged.
- Single actions go through `verify.py browser`. Phone layouts, the extension and paths with five or more steps go through a journey file (`verify.py journey`). Terminal actions go through `verify.py cli NAME -- ...`.
- Orders, order events, conversations, batches and AI proposals are rows in `.state/state.db`, not files. Read an order back with `j.order(receipt)` (its custom part: `status`, `versions`, `current_version`, `mockup`, `blocked_reason`, …) and a conversation with `j.conversation(receipt)`, both read-only. Still on disk: `.state/orders/<receipt>/runs/thread.json`, `runs/<run>/run.json` and `versions/`; `.state/batches/<id>/` holds only the frozen template.
- Autosaving fields save about 800ms after the last edit, and the "Saved" chip can read settled before the write lands. Assert the file (`j.listing(...)`, `j.order(...)`) with `j.wait_until`, never the caption.
- The order page holds an event stream open, so the network never goes idle. Wait for an element, never for `networkidle`.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof is an ARIA snapshot plus a screenshot with the app's sidebar or page heading visible.
- CLI proof is the transcript `verify.py cli` writes: command, environment, stdout, stderr and exit code.
- Mutation proof includes a read-only second view of the stored value: the file the app wrote.
- Record the feature file and entry point with every artifact; a journey's `journey.log` does this.
- Report an unreachable path as `verified-unreachable`, with the attempted route and the unmet prerequisite (real Etsy sign-in, real T3, a GPU, a service only the seller can approve).
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behaviour. It then has exactly four H2 sections in this order:

1. `Sub-features` lists short IDs, one line per behaviour.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify.py` starts with `Preconditions:`, then labelled bullets that pair each user action with an exact command or journey step and the observable result.
4. `Gotchas` lists traps that can waste or invalidate a run, and the boundary where a real service would take over.

Keep implementation details out of the map: name only user paths, stable handles, required state, commands and observable proof.

## Features

Shell, listings and the listing editor:

- [Shell and Dashboard](./shell-dashboard.md): sidebar nav, the needs-you badge, Dashboard stat cards and the backup banner.
- [Listings page](./listings.md): search, status and type filters, the Custom tag, the orders link, delete and deploy changes.
- [Listing editor head](./editor-head.md): tabs, rename, the actions menu, create-mode drafts and Deploy changes.
- [Design source](./editor-design.md): One design file / Designed per order, the design picker and the custom summary card.
- [Variants](./editor-variants.md): garment profile, colours, per-colour designs and the preview, including the newest-sample stage.
- [Pricing](./editor-pricing.md): pricing plan and per-size prices.
- [Listing Images](./editor-images.md): mockup templates, files, gallery order, positions, videos, the lightbox, the per-image sample picker and the image editor (layers, components, canvas images).
- [Listing Details and AI Mode](./editor-details-ai.md): title, tags, description, section, AI Mode and similar listings.
- [Customisation and Samples](./editor-customisation.md): buyer questions, style reference and brief, proofs, proof mockup, and samples (add, generate in the listing's samples thread, lightbox).
- [Buyer messages](./editor-buyer-messages.md): a custom listing's seven buyer messages, their preview, the read-only shop default, text for this listing, common-copy files and placeholder chips.

Deploy, batches and templates:

- [Plan and deploy](./deploy.md): single-listing and batch deploy, the issues banner and the deleted-on-Etsy remedies.
- [Batches](./batches.md): new batch, staging, the batch summary, and the review from listing to listing on a laptop and a phone.
- [Listing Templates](./listing-templates.md): the library, the editor, clone, delete and start batch.
- [Mockup Templates](./mockup-templates.md): the calibrator, kind picker, labels, rename and the Marigold editor and Prepare.
- [Graphic components](./graphic-components.md): the components library, the component editor, using a component on an image, and delete.

Admin:

- [Admin: shop](./admin-shop.md): connected shops, currency and listing defaults.
- [Admin: settings](./admin-settings.md): Notifications, AI providers, template rendering limits, Custom designs settings and T3 project setup.
- [Admin: backup](./admin-backup.md): set up, status and history, and restore.

Orders:

- [Orders page](./custom-orders.md): every order (custom and regular), search, filters, groups, ship-by dates, the Follow-up messages tab and Sync.
- [Order page statuses](./order-statuses.md): the order page in each of the 16 seeded orders.
- [Order tools](./order-tools.md): design editor, Adjust mockup, Not right?, timeline filters, the order's one agent thread, blocked print-file actions and reviewing and approving the message to send.

Other surfaces:

- [Phone layouts](./phone.md): where phones differ: the bottom bar and More menu, cards and swipes, filters, pull-to-refresh, portrait and sideways.
- [The CLI](./cli.md): `auth`, `setup`, `new`, `plan`, `apply`, `unlock`, `ui`, `backup`, `marigold`, `design`, `simulator` and `perf-dashboard`.
- [Listings extension](./extension.md): the popup, the chip and tray on a conversation, sending the messages the seller approves, and the Open on Etsy fallback.

## Proven live

Driven end to end on 2026-12-03 against `refactor/custom-designs-34-etsy-settings` at 6a2a5f22:

- [deploy](./deploy.md) in a real run: `journeys/real_deploy_draft.py` titled `take-a-hike-classic`, planned and applied it. It made a real Printify product and Etsy draft 4631701097, and cleanup deleted both and removed the run's T3 project.

Real run `real-6` on 2026-12-03, on the stack top with PRs 39-41 merged (evidence in `C:\cygwin64\tmp\verify-etsy-listings\real-6\evidence\`):

- [admin-settings](./admin-settings.md) T3 project setup: Needs setup, Set up, Ready (`real_t3_setup.py`).
- [order-tools](./order-tools.md) design editor: one real Refine run on Hannah's order through T3 Code; the live agent session link appeared and version v3 landed from Kittl, one generation, $0.05 (`real_design_run.py`).
- [order-tools](./order-tools.md) print-file actions: Supply and Print anyway uploaded the print files to Printify and stopped at the order guard; Fix with an agent started a real session (`real_print_file.py`).
- [mockup-templates](./mockup-templates.md) Marigold: real preparation of `marigold-shirt` in 70s, maps ready (`real_marigold.py`).
- [admin-backup](./admin-backup.md): a real restic backup and restore inside the run (`real_backup.py`).
- [editor-details-ai](./editor-details-ai.md): AI Mode with the real providers (`real_ai_mode.py`).

Real run `real-7` on 2026-12-03, after the live app refreshed the Etsy sign-in (evidence in `C:\cygwin64\tmp\verify-etsy-listings\real-7\evidence\`):

- [deploy](./deploy.md) and [listings](./listings.md): `take-a-hike-classic` deployed as Printify product `6b11e343…` and Etsy draft 4631738107; then `real_lock_and_mark.py` found Designed per order locked, marked it for deletion (`lifecycle: deleted`) and undid it.
- [deploy](./deploy.md) deleted on Etsy: `real_deleted_on_etsy.py` deployed `take-a-hike` as draft 4631739479, deleted it through the API, saw the callout, drove Create it again (draft 4631739645), deleted that and drove Unlink (lockfile gone).
- Cleanup deleted the product and the stock draft, found the custom drafts already gone, archived the run's upload and removed the T3 project. `real-6`'s two print-file uploads were archived afterwards with `verify.py archive-uploads`.

Maintenance pass on 2026-12-04, on one-thread-per-order (cfc5ba11) merged with main at 6606d188 (evidence in `<runs>\maint-fake2\`, `maint-ext2\` and `maint-real\` under `%TEMP%\verify-etsy-listings`):

- `--fake`: every feature file driven at least once, with `order_statuses.py`, `order_pick_a_proof.py`, `extension_panel.py` and scratch journeys following each file's recipe. This covered one thread per order (two refine passes in one `thread.json`) and per listing's samples (a second Generate moved v1 and v2 to `proofs/history/` under the same ids).
- Real run `maint-real`: `real_t3_setup.py` passed. `real_design_run.py` started the order's real thread in the run's T3 project, and its brief named the run's app (`--server http://127.0.0.1:<port>`), but the run did not finish: the app failed it once the agent's turn went idle while Kittl rendered, so no version landed ($0.05 spent). The cleanup removed the T3 project. The app was then changed so an idle turn leaves the run open; see the next line.
- After that fix (an idle turn leaves the run open), real runs `maint-real2` and `maint-real3`: `real_design_run.py` passed. The agent ended its turn while Kittl rendered, the run noted it stayed open, and the agent came back, saved v3 and finished ($0.05). A samples Generate on the seeded sample Biscuit ran in the listing's one thread: s1's seeded v1 moved to `proofs/history/`, and new v1 (Nano Banana) and v2 (GPT Image 2) landed under the same ids ($0.08). Both runs' cleanup removed their T3 projects.

Maintenance pass on 2026-12-20, on origin/main at 71fdae032 (evidence in `<runs>\m20f\`, `m20c\`, `m20g\`): `--fake` runs drove every feature file at least once with `order_statuses.py`, `order_pick_a_proof.py`, `extension_panel.py` and scratch journeys following each file's recipe; `j.order` and `j.conversation` now read `.state/state.db`. No real run this pass: the real journeys' changed tab locator was driven only in `--fake` scratch journeys.

Maintenance pass on 2026-12-22, on t3/extension-message-review-design at ca8f78ae, on a Mac (evidence in `<runs>/m22f/` to `m22n/` and `m22x/` under `$TMPDIR/verify-etsy-listings`): `--fake` runs drove every feature file at least once with `order_statuses.py`, `order_pick_a_proof.py`, `extension_panel.py` and scratch journeys following each file's recipe. `m22x` (`--extension`) approved Hannah's proof and watched the run's extension claim it, fail on the unreachable Etsy page and retry. Chromium now launches without display-paced frames, `verify.py cli` honours `--run` and `--stdin` before NAME, and `j.outbox` reads the approved message. No real run this pass.

Remote send on 2026-12-22, after the fixes for the Orders badge, streams held by the back/forward cache and repeated asks (evidence in `<runs>/rs1/`, `rs2/`, `rs4/` and `rs5/`):

- `rs1` (`--fake --extension`): `order_pick_a_proof.py` and `extension_panel.py` passed. Hannah's proof was left to fail for its 30 minutes on an untouched Orders page: the row and the badge followed each state, and the badge rose again when the app gave up. Ten order pages in a row held one event stream, and Back restored a page that heard a change made on the phone.
- `rs2`, `rs4` and `rs5`: the same seed served as a buyer simulator by scratch scripts, so the run's extension sent for real to the simulator's pages. A proof with edited words and both images, a shipped note, a ship-by date with its note (after two refusals), a price from the phone's swipe and a photo request each arrived exactly once; a cancelled reminder never went. Chromium now also launches without the GPU, or a phone's screenshot after a swipe hangs on a Mac whose display is asleep.

Earlier runs:

- [order-tools](./order-tools.md) (`--fake` run): the design editor, mockup position and approving then cancelling the proof message on Pick a proof, through `journeys/order_pick_a_proof.py`.
- [order-statuses](./order-statuses.md) (all 16 orders) and the groups on [custom-orders](./custom-orders.md), through `journeys/order_statuses.py`.
- [extension](./extension.md): the popup and panel, through `journeys/extension_panel.py`.
- [cli](./cli.md): the offline commands, through `verify.py cli` transcripts.

Since the 2026-12-22 pass every feature file has been driven at least once; a recipe step not yet driven says so in its own Gotchas. `/maintain-verification-skill` drives every feature.
