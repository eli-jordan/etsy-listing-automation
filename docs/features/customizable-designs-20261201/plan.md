# Customizable designs implementation plan

Written 2026-12-02 from the [design](design.md), the
[technical design](technical-design.md) and the
[interactions document](interactions.md). Status: ready to implement as a
stacked PR series with the implement-stack skill (revised 2026-12-02: phone in
PR 21, high effort, fakes from the spikes, 24 and 48 hours). This plan owns the delivery
sequence:

- **design.md** owns what the feature does;
- **technical-design.md** owns how it is built (models, modules, jobs, the
  agent boundary), with ADRs 0063 to 0068;
- **interactions.md** owns UI behaviour.

Cite their sections rather than restating them. Where design.md and
technical-design.md disagree on a field name, the technical design wins (P6).

The clickable source is the **Customizable Designs** board
([`src/ui/design/scenes/custom-orders/`](../../../src/ui/design/scenes/custom-orders/)
and [`src/ui/design/scenes/etsy-extension/`](../../../src/ui/design/scenes/etsy-extension/)).
Run `npx marver dev` from `src/ui` and select the board. These frames are the
approved design:

| Frame | Shows |
|---|---|
| **Custom designs · desktop** | The app flow |
| **Etsy extension** | The extension |
| **Custom designs · phone**, **phone landscape** | The phone layouts, built after desktop in PR 21 (P2) |

The prototype's screens are `_screen-*.tsx` components. Interactions,
*Where the prototype implements each element*, says which parts to copy and
which are prototype plumbing. Screenshots for comparison are in
[`screenshots/`](screenshots/).

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5` at **high** effort (`effort: high`), whatever the PR's difficulty. Fall back down the implement-stack skill's table only when Claude has no headroom. |
| P1 | Split by layer, then by loop step: config and clients first, then the custom deploy, then the order core, scheduler and intake, then the design agent, then the order UI, then the extension, then fulfilment, then the listing UI, settings and retention. Each PR is mergeable on its own because nothing runs until a listing has `kind: custom` (technical design, *Scope*). No setting hides the feature. |
| P2 | Desktop first, then phone. PRs 12, 13, 18 and 19 build the desktop screens with components that can take the phone structure. PR 21 then makes the phone layouts (upright and sideways, as the **phone** and **phone landscape** frames show) work well, using the app's existing phone shell and stylesheets. |
| P3 | The stack base is this branch, `docs/customizable-design-flow`, holding the docs, ADRs, mockups, screenshots and this plan (PR 0). |
| P4 | No automated test places a real order, so validate as much as possible with fakes and the behaviour the spikes observed. Fakes and contract cassettes are built from the spikes' recorded responses with buyer data replaced: spike 1 and 2's real test order (receipt shape, one property-54 variation per photo slot with a public `i.etsystatic.com` JPEG URL, no `buyer_email`, HEIC refused and PNG re-encoded by Etsy, `createReceiptShipment` completing the order and emailing the buyer); spike 10's `t3` CLI behaviour (exit 0/1/2, "No running T3 Code server" within a second, the `--json` output shape); spike 7's designs for the checks, cutout and upscaler. PR 17 adds one scenario test that drives the whole loop through fakes. The GitHub e2e workflow runs only where a PR section asks for it: PRs that touch the existing deploy, editor or Images tab. A written checklist (PR 20) walks one real test order through the loop with the seller before launch. |
| P5 | Reply and print-anyway times are hours, from `settings.yaml` `custom_designs` (`reply_within_hours` 24, `print_anyway_after_hours` 48), per design.md *Silence* and *Buyer messages*. |
| P6 | Listing fields are the technical design's: `kind`, and `custom.brief`, `style_reference`, `questions`, `proofs`, `proof_mockup`. design.md's older `personalization` and `candidates` names are not used; PR 0 updates design.md's table. |
| P7 | The design agent's model calls (Kie, Kittl) live in the skill, not the app. The app's boundary is the `etsy-listings design …` CLI over `/api/design-runs/{run}/…`, and the app is the only writer (ADR-0065). Tests use a scripted `t3` host; no PR calls Kie, Kittl or T3 in CI. |
| P8 | Shared UI moves into shared components before new screens use it: the Images tab's template locator (with label search) and its preview pane with *Adjust position* (PR 11). It is a behaviour-preserving refactor with the Images tab's tests unchanged. |
| P9 | Open questions in the technical design do not block the stack. `design_runs.max_concurrent` ships at the technical design's default and is a setting. The T3 runtime mode is read from `design_runs.t3_project`'s project. The upscaler model is picked by the short spike at the start of PR 16. |

## Delivery sequence

Commit the docs, ADRs, screenshots, the `custom-orders` and `etsy-extension`
scenes, the board, the manifest and this plan as documentation before
implementation (PR 0). That commit is the stack base. Each PR is based on the
preceding tip.

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: docs, ADRs and mockups | — |
| 1 | Custom listing config and buyer message templates | standard |
| 2 | Etsy client: receipts, drafts, inventory, personalization, shipments | standard |
| 3 | Printify client: orders, shipments, product delete | standard |
| 4 | Deploy custom listings through their own stage set | hard |
| 5 | Orders core: model, store, transitions, presentation | hard |
| 6 | Scheduler | hard |
| 7 | Intake | standard |
| 8 | Design runs: T3 client and queue | hard |
| 8b | Design runs: agent API, design CLI and image checks | hard |
| 9 | The custom-order-design skill | standard |
| 10 | Orders API and live updates | standard |
| 11 | Shared mockup picker | hard |
| 12 | Custom orders page and order page | standard |
| 13 | Order page tools: design editor, mockup, reclassify | standard |
| 14 | Extension API, proofs, replies and deadlines | hard |
| 15 | The Chrome extension | standard |
| 16 | Print files: upscaler and imaging | standard |
| 17 | Fulfilment and shipping | hard |
| 18 | Customisation tab and Listings changes | standard |
| 19 | Samples | standard |
| 20 | Custom designs settings, retention and the launch checklist | hard |
| 21 | Phone layouts | standard |

Size: aim for under about 1,500 changed lines per PR, not counting the
regenerated OpenAPI and client files, lockfiles, cassettes and page fixtures.
A PR that cannot fit splits at a seam the orchestrator agrees, not
mid-feature.

As delivered (2026-12-03):

- PR 8 split at a seam into 8 (the `t3` client and the queue) and 8b (the
  agent's API, the `etsy-listings design` CLI, the image checks and the check
  against the real `t3`).
- PR 16 was built from PR 14's tip while PR 15 was in progress, and PR 20 from
  PR 17's tip while 18 and 19 were; each merged the PRs below it before its PR
  opened, so the stack order is unchanged.
- Several PRs ran over the size guide, mostly in tests (12, 13, 14, 15, 18, 19
  and 20); each PR body gives its breakdown and a seam if a split is wanted.
- PR 15's last two commits (from the real-page check, extension files only)
  reach the top of the stack through PR 21, which merged PR 15's tip.

### PR 0 — Stack base: docs, ADRs and mockups

Not implemented by a delegate; the orchestrator commits it.

Scope:

- `design.md`, `technical-design.md`, `interactions.md` and `screenshots/`,
  `spikes.md`, `spike-report.md`, `extension-updates.md`, this plan.
- ADRs 0063 to 0068, the status lines they change in 0001, 0026, 0028 and
  0029, and `docs/adr/README.md`.
- `docs/README.md`: the Customizable designs row links its plan.
- `src/ui/design/`: the `custom-orders`, `etsy-extension` and archived `-vN`
  scenes, `components/_MockupPicker.*`, `boards/`, `config.ts` (the
  `phone-landscape` viewport), `comments/`, `manifest.json`.

Exit when: the commit is pushed, `uv run poe check` passes on it, and the
board opens with its five frames.

### PR 1 — Custom listing config and buyer message templates

Technical design: *Custom listings › Model*, *Shop-wide settings*, *Buyer
message templates*, *Documentation to update on implementation*. Design:
*Custom listing*, *Buyer messages*. P5, P6.

Scope:

- First, as its own documentation commit before any code: `docs/architecture.md`
  (the orders store, the scheduler, the design-run boundary and the
  extension) and `CONTEXT.md` (custom listing, custom order, version, proof,
  design run, revision).
- `Listing` in `core/config/listing.py` gains `kind: Literal["stock",
  "custom"]` (default `stock`) and an optional `custom:` block: `brief`,
  `style_reference`, `questions` (id, type `photo | text | choice`, label,
  required, `max_length`, `options`, `fills`), `proofs` (one `model` each, one
  to four), `proof_mockup` (template and position, the same shape as listing
  template positions).
- Validation (`core/config/listing_validation.py`):
  - `kind: custom` without `custom:` is an issue, and so is `custom:` on a
    stock listing;
  - at most five questions and one photo question;
  - every `{placeholder}` in the brief is filled by a question;
  - the style reference file exists;
  - `proof_mockup.template` exists;
  - every `proofs[].model` is a known model id.
- Issues land on a new `customisation` tab: add it to the `IssueTab` Literal in
  `server/api/schemas.py` and `core/config/listing_validation.py`, and
  regenerate `docs/openapi.json` and `src/ui/src/api/schema.ts`.
- `settings.yaml` gains the `custom_designs:` section with the technical
  design's keys and defaults, validated (`print_anyway_after_hours` ≥
  `reply_within_hours`).
- Common copy gains the `buyer-message` target and a `message` front-matter
  field (`proof | revised-proof | photo-request | reminder |
  printing-notice`) in `core/workspace/common_copy.py`.
- `core/application/buyer_messages.py` fills placeholders with design.md's
  rule: a line whose placeholder is empty is dropped. Ship the shop's default
  message files in the workspace scaffold.

Exit when:

- tests prove a custom listing round-trips through load and save, stock
  listings load unchanged, and each validation rule raises its issue on the
  `customisation` tab;
- `custom_designs` defaults load from an empty section and a bad ordering of
  the two times is refused;
- `buyer_messages` fills each message kind, drops a line with an empty
  placeholder, and refuses an unknown placeholder;
- `tests/test_export_openapi.py` and `npm run check:api` pass;
- shared gates G1 and G3 pass.

### PR 2 — Etsy client: receipts, drafts, inventory, personalization, shipments

Technical design: *Intake* (last paragraph), *Deploying*. Spike report:
spikes 1 and 2 (receipt and photo shapes, `createReceiptShipment`). ADR-0010.

Scope:

- `core/clients/etsy/receipts.py`: `getShopReceipts` with
  `min_last_modified` and paging, transactions with their variations, photo
  answers as property 54 (one variation per upload slot) with their
  `i.etsystatic.com` URLs, and `createReceiptShipment`.
- `core/clients/etsy/personalization.py`: read and write a listing's
  personalization questions.
- Listing writes: `createDraftListing`, `updateListingInventory` with read-back,
  and processing profiles (find or create the 3 to 7 day profile).
- `oauth.SCOPES` gains `transactions_r` and `transactions_w`.
- Fakes in `core/clients/etsy/fakes.py` and cassette contract tests per
  endpoint, built from the spike's real responses with buyer data replaced.

Exit when:

- a contract test per new endpoint passes against its cassette, built from
  spike 1 and 2's recorded responses (P4): a receipt with two photo slots, one
  with an empty `buyer_email`, a PNG answer that arrives as JPEG, and
  `createReceiptShipment` completing the receipt;
- the fakes behave as the cassettes do (shared contract);
- the scope change keeps an existing token with the old scopes loading, as
  the live token did (no exact-scope check);
- shared gates G1 and G3 pass.

### PR 3 — Printify client: orders, shipments, product delete

Technical design: *Print files and fulfilment* (last paragraph). ADR-0010.

Scope:

- `core/clients/printify/orders.py`:
  - create an order on hold, with `external_id`, line items by blueprint,
    provider and variant, and the address;
  - get an order, list by `external_id`, cancel;
  - read shipments with their carrier codes and tracking.
- Product delete in `products.py`.
- Printify carrier code → Etsy carrier name mapping, with UPS Mail
  Innovations → UPS (design.md, *Etsy order lifecycle*).
- Fakes and cassette contract tests.

Exit when:

- a contract test per endpoint passes;
- the fake supports "create timed out, then list by `external_id` finds it";
- the carrier map covers every carrier code in the cassettes and maps unknown
  codes to `other` with a logged warning;
- shared gates G1 and G3 pass.

### PR 4 — Deploy custom listings through their own stage set

Technical design: *Deploying*. ADR-0064. Design: *Custom listing*, *Listing on
Etsy*.

Scope:

- Plan/apply picks the stage list by `kind` in `core/engine/plan.py`. Stock
  listings are unchanged.
- New stages in `core/engine/stages/`:
  - `etsy_draft.py`: `createDraftListing` on the first deploy, recording
    `etsy_listing_id` in the lockfile;
  - `etsy_inventory.py`: size × colour offerings priced from Printify catalog
    costs, written and read back;
  - `etsy_personalization.py`: writes the questions and records the question
    text per Etsy id in `generated.yaml`.
- `EtsyListing`, `EtsyMedia` and `EtsyVideos` run unchanged after them.
- Dirty detection covers the `custom:` block. Retire and delete call Etsy
  directly for a custom listing.

Exit when:

- tests through the engine prove:
  - a first deploy runs the custom stage list in order and records the
    listing id;
  - a second deploy with an unchanged `custom:` block plans nothing;
  - editing a question plans `EtsyPersonalization` only, and editing prices
    plans `EtsyInventory`;
  - a stock listing's plan and apply are byte-for-byte unchanged (golden plan
    tests pass untouched);
  - retire and delete of a custom listing never call Printify;
- `generated.yaml` records the question texts after a deploy;
- shared gates pass, including G4 (this PR touches the deploy engine).

### PR 5 — Orders core: model, store, transitions, presentation

Technical design: *Orders* (all subsections). Design: *Order states*.
Interactions: *Order statuses*, *Next card*. ADR-0063.

Scope:

- `Workspace.orders_dir()` and `order_dir(receipt)`; file names in
  `core/workspace/layout.py`.
- `core/orders/model.py`: `Order` and `Event` as the technical design lists
  them, with a schema version.
- `core/orders/store.py` on the batch record-store pattern: per-order lock,
  atomic snapshot, append-only events, a reader that tolerates a torn last
  line.
- `core/orders/transitions.py`: one function per trigger, each validating the
  source state, updating the snapshot and appending a `status` event. Nothing
  else writes `status`.
- `core/orders/presentation.py`: internal state → seller label, group (needs
  you, waiting, done), stage (the five stepper stages) and the Next card's
  title, body and actions, matching interactions *Order statuses* and *Next
  card*.

Exit when:

- the transition table has a test per trigger and source state, including
  every refused transition;
- a store test proves concurrent appends under the lock keep every event, and
  a torn last line loads;
- presentation tests pin the label, group, stage and Next card for each
  status in interactions, including Blocked with "Start T3 Code" and Proof
  sent with the reminder and print-anyway times from settings (P5);
- shared gates G1 and G3 pass.

### PR 6 — Scheduler

Technical design: *Timed work*. ADR-0067.

Scope:

- Add APScheduler 3.x. `core/application/scheduler.py`:
  - a `BackgroundScheduler` with an in-memory job store, started and stopped
    in the FastAPI lifespan beside the other services;
  - jobs re-register at start;
  - each job's last completed run persists in `.state/schedule.json`, and a
    job whose interval passed while the server was down runs once at start
    (catch-up);
  - every job runs through `JobGate`, so a backup or restore pauses it.
- Register the six jobs from the technical design's table with no-op bodies
  that later PRs fill. The backup coordinator keeps its own loop.

Exit when:

- tests with a fixed clock prove each job runs on its interval, a missed
  interval runs once at start (not once per missed interval), a job paused by
  `JobGate` runs after the pause, and a failing job logs and does not stop the
  others;
- the server starts and stops cleanly with the scheduler (lifespan test);
- shared gates G1 and G3 pass.

### PR 7 — Intake

Technical design: *Intake*. Design: *Flow* (Intake, Photo check), *Order
states*. Spike report: spikes 1 and 2.

Scope:

- `core/application/orders/intake.py`, run by the `etsy_receipts` job:
  - list receipts changed since the last run and keep those on `kind: custom`
    listings;
  - create `orders/<receipt>/` only if it does not exist;
  - download each photo answer into `photo/`;
  - match answers to questions by the question text recorded at deploy
    (PR 4);
  - append the order and buyer-answer events;
  - queue the photo-check run (PR 8 starts it).
- Cancellations: a cancelled receipt moves its order to `cancelled`, drops
  queued runs and records that an on-hold Printify order needs cancelling
  (PR 17 acts on it).

Exit when:

- tests with the Etsy fake prove:
  - a paid receipt on a custom listing creates one order folder with its
    photo and answers;
  - a second run creates nothing;
  - a receipt on a stock listing is ignored;
  - answers match after the listing's questions were reworded and redeployed,
    by the text at order time;
  - a cancellation moves the order to `cancelled`;
- shared gates G1 and G3 pass.

### PR 8 — Design runs: T3 client, queue and the agent API

Technical design: *The design agent* (*Jobs*, *Starting a run*, *What the
agent can call*, *Providers and budgets*). ADR-0065. P7.

Scope:

- `core/clients/t3.py` wraps `t3 thread start … --output-schema … --wait
  --json` through the injected `CliHost`. It maps exit 0, 1 and 2, and
  recognises "T3 not running".
- `core/application/orders/design_runs.py`:
  - runs wait in `queued` and start when fewer than `max_concurrent` are
    running; each run writes `runs/<run_id>/brief.txt` and `budget.json`;
  - a run past `timeout_minutes` is stopped, and the host kills the process
    tree;
  - the queue is rebuilt from the order folders at start;
  - exit 2 leaves the order waiting with *Open agent session*;
  - "T3 not running" moves the order to `blocked`;
  - the `design_runs` and `blocked_retry` jobs drive it.
- The run's T3 thread id is recorded on an `agent_run` event.
- `server/api/design_runs.py` and `cli/design.py`: `context`, `check`,
  `add-version`, `log` and `print-file` as a thin HTTP client to the server.
  `add-version` re-runs the checks, refuses a model the listing doesn't allow
  and refuses past the version cap. There is no command that changes status,
  sends a message or touches Printify.
- The mechanical checks (key colour left, print area, resolution) move into
  `core/imaging/` as a shared function the API and PR 16 use.

Exit when:

- tests with a `ScriptedCliHost` for `t3` prove:
  - a generate run adds versions and an `agent_run` event and moves the order
    to Pick a proof;
  - T3 not running blocks the order and `blocked_retry` succeeds once it
    runs;
  - a stuck run is timed out;
  - the concurrency limit holds;
  - a restart re-queues in-flight runs;
  - exit 2 records the stopped run;
- API tests prove `add-version` refuses a disallowed model and an image that
  fails the checks keeps its warning, and that no route changes status;
- `tests/test_export_openapi.py` and `npm run check:api` pass;
- shared gates G1 and G3 pass.

### PR 9 — The custom-order-design skill

Technical design: *Jobs*, *Providers and budgets*. Design: *Design agent*,
*Generation*. Interactions: *Design editor*.

Scope:

- `.claude/skills/custom-order-design/`: `SKILL.md` covering the jobs
  (`photo-check`, `generate`, `edit`, `classify`, `samples`), what the agent
  inspects (design.md, *What the agent inspects*), and that it works only
  through `etsy-listings design …`.
- `design-run.schema.json` (`{versions: [{id, model, verdict, warning?}],
  summary}`, and for `classify` the classification, summary and change notes).
- The Kie helper moved from `.claude/skills/etsy-research-design/generate_designs.py`
  into the skill, with the budget ledger (`runs/<run_id>/ledger.jsonl`)
  refusing past the cap. `generate_designs.py` imports the moved helper rather
  than keeping a copy.
- The generic rules from the listing brief's old prompt (key colour, markings,
  no shirt or scene, print area, lettering checks) live in the skill.

Exit when:

- unit tests for the helper prove the ledger refuses past `max_generations`
  and `max_spend`, and the existing `generate_designs.py` tests still pass;
- the schema validates the output examples in the skill;
- a dry run against a fake order folder with a stubbed Kie call produces a
  schema-valid output (recorded in the PR);
- shared gates G1 and G3 pass.

### PR 10 — Orders API and live updates

Technical design: *UI* (Routes, API, Live updates). Interactions: *Custom
orders page*, *The order page*.

Scope:

- `server/api/orders.py`:
  - list orders with presentation fields and the needs-you count;
  - order detail with versions, the timeline and the Next card;
  - actions: pick the current version, set or reset the order's mockup,
    reclassify a message ("Not right?" re-runs the transition, not the agent),
    start an `edit` or `generate` run with notes and budget, retry a blocked
    order.
- `GET /api/orders/{receipt}/events` as an SSE stream on `server/api/sse.py`.
- `src/ui/src/api/orders.ts` over the generated client.
- Regenerate the OpenAPI document and client.

Exit when:

- API tests cover each route and each refused action (picking a version while
  approved, reclassifying a seller message);
- an SSE test receives a status event when a transition happens;
- `tests/test_export_openapi.py` and `npm run check:api` pass;
- shared gates G1 and G3 pass.

### PR 11 — Shared mockup picker

Technical design: *UI* (Shared components), *Proof mockup*. Interactions:
*Mockup*, *Proof mockup*. P8. Prototype: `design/components/_MockupPicker.tsx`.

Scope:

- Extract the Images tab's template locator (with `LabelSearch` and the label
  pills) and the preview pane with *Adjust position* from `ImagesTab.tsx`,
  `MediaLocator.tsx`, `LocatorTemplate.tsx` and
  `src/pages/editor/positions/` into shared components. The Images tab uses
  them unchanged in behaviour.
- A `MockupPicker` composed from them, with the prototype's two modes:
  - listing: the colours the listing sells, **Proof default**,
    **Reset to template**;
  - order: only the ordered colour, **Listing default** / **This order**,
    **Reset to listing**.
- Proof mockup renders use `scene_previews.saved_scene` with the chosen
  template, position and colour.

Exit when:

- the Images tab's existing vitest and browser tests pass unchanged;
- vitest covers the picker in both modes: colour chips, a template with no
  photo in the colour, Use as proof mockup / Use for this order, Reset;
- screenshots of the Images tab at 1280×800 before and after are identical,
  differences listed in the PR if any;
- shared gates pass, including G4 (this PR touches the Images tab).

### PR 12 — Custom orders page and order page

Interactions: *Custom orders page*, *The order page* (layout, *Next card*,
*Design and versions*, *Timeline*, *Blocked*). Frame **Custom designs ·
desktop**. Prototype: `_screen-orders.tsx`, `_screen-order.tsx`, `_tools.tsx`
(`OrderHead`, `Stepper`, `NextStep`, `DesignStage`, `BuyerPanel`,
`TimelinePanel`, `Timeline`), `_order.css`.

Scope:

- Routes `/orders` and `/orders/:receipt` in `main.tsx`.
- A **Custom orders** nav item with the needs-you count in `AppShell`.
- The Custom orders page: groups, columns, search, the Listing filter and
  **Sync orders** (runs `etsy_receipts` now).
- The order page:
  - head and stepper;
  - left column: design beside mockup, the version strip with failed-check
    warnings, the buyer panel, no-design states;
  - right column: the Next card on top, then the timeline in its own scroll
    area opened at the newest, with the All / Messages / App filter and
    **Open agent session** links.
- The Next card's main button for Approve in Printify, Track and Retry now.
  Send buttons open the Etsy conversation URL; the extension hand-off is PR 15.
- Live updates from the order's SSE stream; the list refetches on focus.

Exit when:

- vitest covers:
  - the list's groups and filters, and a row opening its order;
  - the Next card for every status;
  - picking a version;
  - the timeline opening at the newest, its filter, and an agent run's link;
  - an SSE status event updating the page;
- a browser test opens an order from the list and picks a candidate;
- screenshots at 1280×800 match `custom-orders.png`, `order-pick-a-proof.png`,
  `order-review-revision.png`, `order-blocked.png` and
  `order-approve-in-printify.png`, differences listed in the PR;
- shared gates G1, G2 and G3 pass.

### PR 13 — Order page tools: design editor, mockup, reclassify

Interactions: *Design editor*, *Mockup*, *Timeline* (Not right?). Prototype:
`DesignTool`, `MockupTool`, `ToolDialog`, `TimelineItem` in `_tools.tsx`.

Scope:

- The **Edit** pills on the design and mockup.
- The Design editor dialog:
  - context: photo, style reference, what the buyer said;
  - job: Edit or Generate new;
  - notes for the agent, the listing's models and the budget;
  - **Run design agent** with the working state;
  - **Work on this with an agent**, which opens the skill interactively in T3
    (`t3 thread start` without `--wait`, returning the thread link);
  - the revision count line;
  - locked states.
- The Mockup dialog: the shared picker (PR 11) in order mode.
- **Not right?** on buyer messages, calling the reclassify action.

Exit when:

- vitest covers each dialog's states, the run's working state through SSE, the
  revision line, locked states, and reclassification updating the timeline;
- a browser test runs an edit against the scripted T3 host and sees the new
  version current;
- screenshots match `order-design-editor.png` and `order-mockup.png`,
  differences listed;
- shared gates G1, G2 and G3 pass.

### PR 14 — Extension API, proofs, replies and deadlines

Technical design: *Proofs*, *Chrome extension* (Endpoints), *Timed work*
(`deadlines`). Design: *Proofs and the Chrome extension*, *Reply*, *Revise*,
*Silence*, *Buyer messages*. [extension-updates.md](extension-updates.md). P5.

Scope:

- `server/api/extension.py`:
  - `GET /api/extension/version`, read from the built extension's manifest;
  - `GET /api/extension/orders/{receipt}`: panel state, the filled message,
    attachment URLs for the design and the proof mockup;
  - `POST /api/extension/messages`: captured messages, deduplicated by Etsy
    message id; a buyer message queues a `classify` run;
  - `POST /api/extension/sent`: a proof or message was sent, moving the order
    to `proof_sent`, recording `proofs/<n>/` and starting the reply clock;
  - `POST /api/extension/health`;
  - the version header on every request, with 409 on a mismatch.
- A classified reply applies its transition: approval → `approved`; changes →
  an `edit` run, counting revisions against `free_revisions`; question →
  `question`; note → logged.
- The `deadlines` job: at the stated reply time, a reminder is drafted for the
  seller to send; at the print-anyway time, the latest proof counts as approved
  and a printing notice is drafted.
- The Next card's send buttons carry the message kind for the extension.

Exit when:

- API tests cover each endpoint, deduplication, the version mismatch 409, and
  each classification's transition. design.md doesn't yet say what a third
  change request does after the two free revisions (an open status question),
  so it goes to the seller as Buyer asked a question, and a test pins that;
- deadline tests with a fixed clock prove a reminder is drafted at 24 hours
  and the proof prints at 48, from settings, and that a reply before either
  cancels it;
- `tests/test_export_openapi.py` and `npm run check:api` pass;
- shared gates G1 and G3 pass.

### PR 15 — The Chrome extension

Technical design: *Chrome extension*. ADR-0066.
[extension-updates.md](extension-updates.md). Interactions: *Etsy extension*.
Frame **Etsy extension**. Prototype: `etsy-extension/_parts.tsx`,
`_screen-*.tsx`, `_ext.css`.

Scope:

- `src/browser-extension/chrome/`: Manifest V3 with a pinned `key`; a Vite
  multi-entry build (service worker, content script, popup) in TypeScript and
  React, importing `src/ui/src/api/schema.ts`.
- The panel renders in a shadow root on Etsy's conversation page. It shows
  proof ready, proof inserted and reply captured as interactions describes.
  **Insert proof** attaches both images and fills the reply box; nothing is
  sent until the seller presses Etsy's Send.
- The service worker reaches `http://localhost:8000` by default (editable in
  the popup), captures sent and received messages, and reports them.
- The popup: connection, the hourly check, **Check now**, **Open app**, App
  URL and **Test connection**.
- Build and updates:
  - `scripts/frontend_gate.py build` builds the extension into the fixed
    folder (temporary folder, then swap);
  - the service worker checks the version and calls `chrome.runtime.reload()`;
  - per extension-updates.md.
- Setup notes in `docs/` for *Load unpacked*.

Exit when:

- Vitest covers the service worker's logic and the DOM parsing against saved
  Etsy page fixtures (inbox, conversation with attachments, a sent proof);
- the extension type-checks against the generated schema, so a changed
  endpoint fails its check;
- a manual check on the real Etsy page, recorded in the PR with screenshots,
  matches the `extension-*.png` screenshots;
- shared gates G1 and G3 pass, plus G5.

### PR 16 — Print files: upscaler and imaging

Technical design: *Print files and fulfilment* (steps 1 to 3). ADR-0068.

Scope:

- First, the short upscaler spike over the spike-7 designs (`realesrgan-x4plus`,
  `x4plus-anime`, Upscayl's `digital-art-4x`). Record the result in the PR and
  set `upscaler.model`.
- Provision a pinned realesrgan-ncnn-vulkan like restic (`core/backup/binary.py`,
  `installation.py`): a release with a SHA-256 per platform, installed into the
  user directory, overridable with an environment variable, run through
  `CliHost`.
- Move the key-colour cutout and despill from `generate_designs.py` into
  `core/imaging/`, and make the script import them.
- `core/application/orders/fulfilment.py` steps 1 to 3: upscale, cut out, then
  check with the print gates plus the semi-transparency share. A failed step
  blocks the order with its reason. A print file supplied with `design
  print-file` skips upscale and cutout.

Exit when:

- tests with a fake upscaler prove the pipeline produces an RGBA print file
  that passes the gates, a failed gate blocks with its reason, and a supplied
  print file skips steps 1 and 2;
- the provisioning tests mirror restic's: checksum mismatch refused, override
  honoured;
- the cutout and despill produce the same output as the old script on its test
  fixtures;
- shared gates G1 and G3 pass.

### PR 17 — Fulfilment and shipping

Technical design: *Print files and fulfilment* (step 4 and the
`printify_orders` job), *Idempotency*. Design: *Fulfilment*, *Etsy order
lifecycle*.

Scope:

- Step 4: upload the print file and create the Printify order on hold, with
  `external_id` = receipt id, the garment profile's blueprint and provider, and
  the receipt's address. Never `send_to_production`. A create that times out is
  resolved by listing by `external_id` before retrying.
- The `printify_orders` job follows the order to `in_production` and
  `shipped`, and pushes each distinct tracking number to Etsy once with
  `createReceiptShipment` and the carrier map.
- Cancellations from PR 7 cancel an on-hold Printify order.
- The Next card's **Approve in Printify** opens the order in Printify.

Exit when:

- tests with the Printify and Etsy fakes prove:
  - an approved order reaches on hold exactly once, including after a timed-out
    create;
  - the provider is the garment profile's, not a default;
  - tracking is pushed once per distinct number when Printify repeats it per
    line item;
  - a cancellation cancels the on-hold order;
- one scenario test drives the whole loop through fakes only (P4): a receipt
  shaped like spike 1's test order is taken in, the photo checked, a design
  run (scripted `t3`) adds versions, the proof is reported sent, a change
  request is classified and revised, the revision is approved, the print file
  is made (fake upscaler), the Printify order is created on hold, Printify
  reports it shipped and the tracking reaches Etsy once. Every status and
  timeline event along the way is asserted;
- shared gates G1 and G3 pass.

### PR 18 — Customisation tab and Listings changes

Interactions: *Customisation tab* (*Inputs*, *Outputs*, *Proof mockup*),
*Listings page*. Frame **Custom designs · desktop** (Listings → Western Pet
Portrait Tee). Prototype: `_screen-custom-listing.tsx`, `listing/_parts.tsx`,
`listing/_setup.tsx`, `listing/_le.css`, `_listings.tsx`.

Scope:

- `src/ui/src/pages/editor/CustomisationTab.tsx` for `kind: custom` listings:
  - Inputs: buyer questions with the add and edit editor and its limits;
    Style with the reference upload (Replace, Remove, drop zone) and the brief;
  - Outputs: proofs per order (rows, Add proof, delete, the limits, cost per
    order) and the proof mockup with the shared picker (PR 11) in listing mode.
- `src/ui/src/api/customListings.ts` over the existing listing document API,
  plus a style-reference upload route if the existing media routes don't fit.
- Listings page:
  - the Kind filter and the Custom tag;
  - the orders link ("4 orders · 2 need you");
  - **+ New listing ▾** with Stock listing / Custom design listing; the custom
    option scaffolds a `kind: custom` listing.
- The `customisation` issue tab shows its badge.

Exit when:

- vitest covers the question editor (each type, the five and one-photo
  limits), the reference states, proofs per order (add, delete, the last
  proof, four at most), the proof mockup saving `proof_mockup`, and the
  Listings filter, tag, link and menu;
- a browser test creates a custom listing from the menu, adds a question and a
  proof, and sees them saved to `listing.yaml`;
- screenshots match `customisation-tab.png` and `listings.png`, differences
  listed;
- shared gates pass, including G4 (this PR touches the listing editor).

### PR 19 — Samples

Interactions: *Samples*. Technical design: *Jobs* (`samples`). Prototype:
`RunBar`, `SampleStrip`, `SampleDetail`, `SampleForm`, `lightboxItems` in
`listing/_setup.tsx`, `listing/_data.ts`.

Scope:

- Samples stored with the listing (a `samples/` folder beside `listing.yaml`,
  each sample's answers and its latest proofs). Add the folder to the listing
  document's known files.
- A `samples` design run over every sample with the current proofs per order,
  through PR 8's queue, with the max spend cap.
- The Samples panel:
  - **Generate**, **Agent session** and **max $**;
  - the selected sample's inputs first, then each proof as design beside
    mockup, with failed-check warnings;
  - the strip with Not run and warning marks;
  - Add sample and Edit inputs built from the current questions;
  - the app's `Lightbox` over every sample's proofs, design then mockup.

Exit when:

- API tests cover saving a sample's answers (refusing a missing required
  answer) and starting a samples run;
- vitest covers the form following the question list, Save disabled until
  required answers are given, the strip states, inputs before proofs, and the
  lightbox order;
- a browser test adds a sample and runs Generate against the scripted T3 host;
- screenshots match `customisation-add-sample.png` and
  `sample-lightbox.png`, differences listed;
- shared gates G1, G2 and G3 pass.

### PR 20 — Custom designs settings, retention and the launch checklist

Technical design: *Shop-wide settings*, *Retention and backups*, *Testing*
(last bullet). ADR-0063. Design: *Data retention*.

Scope:

- Admin page: a **Custom designs** panel for the `custom_designs` settings and
  the buyer message templates (through the existing common-copy writer).
  Processing time and provider order live here (interactions, *Open
  questions*).
- The `retention` job, 90 days after delivery:
  - delete the order's `photo/`, `versions/` and `proofs/`, and the one-off
    Printify product;
  - keep `order.json`, `events.jsonl` and the approved print file;
  - ask the backup coordinator to `restic rewrite --exclude` those paths
    before its next prune.
- [`launch-checklist.md`](launch-checklist.md): one real test order through the
  loop with the seller.
  - intake;
  - photo check;
  - a design run;
  - the proof through the extension;
  - a change request and a revision;
  - approval;
  - the print file made on the machine that runs the app: the upscaler needs a
    working Vulkan GPU and has no CPU mode, so without one every print file
    blocks (PR 16, upscaler-spike.md). The seller's RTX 3070 works (about 20 s
    per design);
  - the Printify order on hold, approve, ship (PR 17):
    - Order submission is still Manual in the Printify store's settings; no
      API reads it, and auto-approval sends API orders to production;
    - Printify accepts the order with no `email` or `phone` in `address_to`
      (Etsy gives no buyer email);
    - the upload's `preview_url` works as the print area's URL, and the plain
      URL form prints the 4500x5400 file at the size and place expected;
    - the order names the garment profile's provider and Printify Choice
      doesn't reroute it;
    - **Approve in Printify** opens the store's order list showing this order
      (the `searchKey=<app_order_id>` link was never tried on the dashboard);
    - the statuses pending → on-hold → in-production → fulfilled arrive as the
      job reads them, and `delivered_at` fills so the order closes;
  - tracking on Etsy, with the carrier Etsy shows: the carrier map's names
    (`UPS`, `DHL eCommerce`, `USPS`, `FedEx`, `DHL`) are unverified, since
    Etsy's docs list none; compare them with one read-only
    `getShippingCarriers?origin_country_iso=US` call or the first real
    shipment (PR 17);
  - cancelling and refunding the test order.

Exit when:

- vitest covers the panel's fields and validation, and editing a message
  template;
- retention tests with a fixed clock and the backup fake prove the right files
  go, the kept files stay, the Printify product is deleted once, and the
  rewrite is requested before the prune;
- shared gates G1, G2 and G3 pass.

### PR 21 — Phone layouts

P2. Interactions: *Phone*. Frames **Custom designs · phone** (390 × 844) and
**Custom designs · phone landscape** (844 × 390). Prototype:
`_screen-order-phone.tsx`, `_screen-orders-phone.tsx`,
`_screen-custom-listing-phone.tsx`, `_phone.css`, and the `phone` props on
`NextStep` and `TimelinePanel` in `_tools.tsx`.

Scope:

- Custom orders list on a phone: stacked rows, the filter chips, Sync orders,
  any row opening its order.
- Order page upright:
  - one column: head, compact progress line, design and mockup with Edit
    pills, versions;
  - the Next card, then the timeline in a fixed-height area opened at the
    newest, then the buyer;
  - the Design editor and Mockup as full-screen sheets.
- Order page sideways: two columns as on desktop.
- Sending on a phone: **Send from your computer**, with the line explaining the
  extension sends from Chrome. The Next card body says the send happens on the
  computer, and the timeline's Etsy link opens Etsy, not the extension.
- Customisation tab upright: Inputs, Outputs, then Samples. Proof mockup is a
  summary that opens the picker in a sheet, and Add sample is a full-screen
  sheet. Sideways: setup left, Samples right.
- Everything through the app's phone shell and the existing phone query
  (`usePhone`, `src/phone/*.css`), including the coarse-pointer landscape rule.

Exit when:

- vitest covers the phone variants' structure (sheets, the send copy, the
  timeline area);
- browser tests at 390 × 844 and at 844 × 390 with a coarse pointer emulated
  open an order, run an edit from the sheet and add a sample;
- screenshots at both sizes match the `phone-*.png` screenshots, differences
  listed in the PR;
- shared gates G1, G2 and G3 pass.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui`. |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head, where the PR section asks for it. One run at a time. |
| G5 | In `src/browser-extension/chrome`, `npm run typecheck`, `npm run lint` and `npm test` pass (PR 15 adds them to CI). |

## Follow-ups

- **Statuses**: agreed 2026-12-03 and delivered in PR 28. The names stay; the
  print-file step is its own status, Preparing print; a change request past the
  free revisions and the free extra one goes to Extra revision requested, with
  Reply with price and Make it anyway; the price is USD 5.50, quoted in US dollars
  and paid by an Etsy custom order (design.md, *Revision limits*). Cancelled
  orders keep 90 days from cancellation (design.md, *Data retention*).
- **Raise `design_runs.max_concurrent`** only after the spike-10 follow-up
  shows parallel T3 runs work (technical design, *Open questions*).
- **The T3 runtime mode** for unattended runs (spike 10 follow-up).
- **The Printify product deletion recheck** (2026-12-03) may change PR 20's
  retention step.
- Move the backup coordinator's loop onto the scheduler (technical design,
  *Timed work*).
