# Customizable designs: technical design

Status: agreed in a design session on 2026-12-02. It covers how the feature is
built in this codebase: the new models, where state lives, the background
work, the design agent's boundary with the app, the Chrome extension and the
libraries and tools it adds. What the feature does is in [design.md](design.md),
the UI contract is in [interactions.md](interactions.md), and the evidence is in
the [spike report](spike-report.md). The decisions that are hard to reverse
have ADRs (0063 to 0068, listed at the end).

## Scope

The first release is the full loop: custom listing setup, order intake, the
design agent, proofs sent through the Chrome extension, reply capture,
fulfilment through Printify and shipping updates to Etsy. Desktop screens come
first, then the phone layouts (upright and sideways, as the prototype shows)
in the same release, so desktop components keep the phone structure in mind.
The feature is always on: no setting hides it, and nothing happens until a
listing has `kind: custom`.

## Overview

```mermaid
flowchart LR
  subgraph Etsy
    R[Receipts API]
    M[Messages pages]
  end
  subgraph App["App (port 8000)"]
    S[Scheduler]
    I[Intake]
    O[(orders/&lt;receipt&gt;)]
    D[Design runs]
    F[Fulfilment]
    UI[SPA: Custom orders, order page, Customisation tab]
  end
  subgraph T3["T3 Code"]
    A[Design agent: custom-order-design skill]
  end
  X[Chrome extension]
  P[Printify]

  S --> I --> R
  I --> O
  O --> D --> A
  A -- "etsy-listings design … (HTTP)" --> O
  A -- "Kie, Kittl MCP" --> A
  X <-- "/api/extension/*" --> O
  X <--> M
  F --> P
  S --> F
  UI <-- "REST + SSE" --> O
```

The app owns state and every status change. The design agent only produces
versions and log lines. The extension only moves messages and attachments
between Etsy's pages and the app. Sending a message, approving a Printify
order and choosing a design stay seller clicks.

## Custom listings

### Model

`listing.yaml` gains an explicit `kind` and a `custom:` block. `Listing`
(`core/config/listing.py`) is `extra="forbid"`, so both are new fields:

```yaml
kind: custom            # absent or "stock" for today's listings
custom:
  brief: |              # the style brief: how the style looks, nothing else
    A vintage western woodcut badge of the {subject}, ...
  style_reference: custom/western-badge.webp
  questions:            # written to Etsy with updateListingPersonalization
    - id: subject_photo
      type: photo       # photo | text | choice
      label: Upload a clear photo of your pet's face
      required: true
      fills: subject
    - id: name
      type: text
      label: Name on the shirt (optional, up to 12 letters)
      max_length: 12
      required: false
      fills: name
  proofs:               # one entry per proof each order gets
    - model: nano-banana-2.1
    - model: gpt-image-2
  proof_mockup:
    template: cc1717-folded
    position: { scale: 1.05, dx: 0, dy: -0.04, rotation: 0 }
  messages:             # optional; a kind it doesn't name uses the shop default
    proof: { text: "Hi {buyer_first_name}, ... The banner reads {name}." }
    reminder: { ref: common-copy/buyer-message-reminder-friendly.md }
media:                  # the Listing Images gallery, as for any listing
  - { template: flat-lay-01, colour: black, sample: { id: s2, proof: v1 } }
  - ./front.jpg         # the listing's own photos print nothing
```

- **`kind: custom` is explicit**, not inferred from the block, so a listing's
  kind is readable at a glance and validation can say "a custom listing needs a
  `custom:` block" instead of silently treating it as stock.
- **The brief holds only the look.** The generic rules (key-colour
  background, keep the subject's markings, no shirt or scene, print area,
  lettering checks) live in the design skill, not on each listing.
- **`questions` replaces design.md's `personalization`.** The app maps them to
  Etsy's personalization payload: one photo question becomes
  `unlabeled_upload`, as the spike found. Etsy's question ids change on every
  write, so intake matches answers by the question text as it was at order
  time, which `generated.yaml` records on each deploy.
- **`proofs` replaces `candidates`**: one row per proof, each with its model,
  as the Customisation tab shows. The same model may appear twice.
- **`proof_mockup`** is the listing's default mockup template and position for
  proofs, picked with the shared mockup picker. An order can override it.
- **`messages`** chooses each buyer message's text: `{ref}` names a
  `common-copy/` file with the `buyer-message` target and the kind, `{text}` is written for
  this listing. Exactly one of the two. A kind it doesn't name uses the shop's
  default, `common-copy/buyer_messages/default-<kind>.md`, so a new custom
  listing names none and follows the shop's defaults (*Buyer message templates*).
- **A mockup's `sample`** names the sample proof it prints
  (`samples/<id>/proofs/<proof>.png`), since a custom listing has no design file
  (seller, 2026-12-03). The render stage, the editor's scene previews and so the
  deploy's uploaded gallery images all print it at the mockup's saved position. It is optional:
  a stock listing ignores it, and a listing switched back to one design file
  keeps it unused. A sample's new proof from a model replaces its proof from the
  same model under the same id (`s1/v1`), so a mockup that prints it follows
  the new proof; the editor's preview URL also carries the proof's `made_at`, so
  it loads again (*Samples' proofs*).

The editor's tab type comes from the backend `IssueTab` Literal
(`server/api/schemas.py`, mirrored in `core/config/listing_validation.py`), so
the Customisation tab adds `customisation` to both and regenerates the client.

### Deploying

Plan/apply chooses its stage list by listing kind. Stock listings keep
`Render → PrintifyProduct → Publish → EtsyListing → EtsyMedia → EtsyVideos`.
Custom listings get a second list:

`Render → EtsyDraft → EtsyInventory → EtsyProperties → EtsyPersonalization → EtsyListing → EtsyMedia → EtsyVideos`

- `EtsyDraft` calls `createDraftListing` on the first deploy and records
  `etsy_listing_id` in the lockfile, which Printify publish records today.
- `EtsyInventory` writes size × colour offerings priced from Printify catalog
  costs with `updateListingInventory`, then reads them back. Size is Etsy's custom
  property 513 named "Clothing sizes" with no scale, and colour the custom property
  514, as on the listings Printify creates in this shop, so buyers see "S" rather
  than the standard size property's "S US letter". Decided 2026-12-03 from the
  real-draft comparison (PR #304): the seller chose matching the rest of the shop
  over the standard property's search filters. Price, quantity (999) and SKU vary
  by both.
- `EtsyProperties` sets the listing attributes Printify's sync sets (Material,
  Sleeve length, Neckline) with `updateListingProperty`, one call per attribute,
  from the garment profile's `etsy_attributes`. A profile that names none gets
  its blank's known ones (the garment shape's, in `core/garment_shape/facts.py`; Comfort Colors 1717 today:
  Cotton, Short sleeve, Crew, as on listing 4626428931); `etsy_attributes: []`
  sets none. An attribute the profile stops naming stays on Etsy.
- `EtsyPersonalization` writes the questions and records the question text per
  id in `generated.yaml`.
- `EtsyListing`, `EtsyMedia` and `EtsyVideos` are today's stages, unchanged.

The lockfile, the Deploy button, dirty detection, retire and delete work as
for stock listings. Retire and delete call Etsy directly for custom listings,
since there is no Printify product to retract through.

This reverses or amends four ADRs, recorded in
[ADR-0064](../../adr/0064-deploy-custom-listings-through-their-own-stage-set.md):
ADR-0029 (never call `updateListingInventory`) no longer holds for custom
listings; ADR-0001 (Printify creates the listing) and ADR-0028 (production
partner) are amended; ADR-0026's Shop Manager stance is amended for the one
processing profile the app creates.

### Shop-wide settings

`settings.yaml` gains a `custom_designs:` section, edited on Admin → Settings → Custom
designs (tabs **Orders** and **Design agent**):

| Key | Default | Purpose |
|---|---|---|
| `reply_within_hours` | 24 | Stated in proofs; the reminder fires after it |
| `print_anyway_after_hours` | 48 | Auto-approve and print after it; must be ≥ the stated time |
| `free_revisions` | 2 | Revised proofs included. The first change request past them is still made, at no additional cost; later ones wait on the seller |
| `extra_revision_price` | 5.50 | US dollars, quoted to the buyer as "$5.50" whatever the shop's currency; cleared, the message says "a small fee". Paid by an Etsy custom order ([pricing research](../../research/extra-revision-pricing-2026-12.md)) |
| `processing_profile_id` | none | The 3 to 7 day profile, created once by the app |
| `design_runs.max_concurrent` | 10 | Design agent runs at once |
| `design_runs.timeout_minutes` | 20 | Wall-clock limit the app enforces |
| (constant) `UNANSWERED_QUESTION_LIMIT` | 4 hours | A run that stopped to ask is stopped after it with no answer; `config/custom_designs.py`, beside the setting above |
| `design_runs.t3_project` | none | The T3 project design runs start in. Unset, the workspace root names it: `t3` takes any path inside a project. An override with no field on the page |
| `design_runs.provider`, `model`, `options` | none | Passed to `t3 thread start` |
| `budget.max_generations`, `budget.max_spend` | 8, 0.60 | Default per-run budget |
| (constant) `UPSCALER_MODEL` | `realesrgan-x4plus` (upscaler spike) | Real-ESRGAN model for print files; was `upscaler.model` |
| (constant) `SEMI_TRANSPARENT_LIMIT` | 0.025 | Semi-transparency share a print file may have; engraving hatching reads 1.2–1.8%; was `print_files.semi_transparent_limit` |
| `providers` | `[kittl, kie]` | The order the design skill tries providers in, the next when one is out of credits |
| `kittl_reserve_per_day` | 10 | Kittl credits a day the seller keeps for using Kittl by hand. While Kittl comes before Kie and its monthly credits left per day until they renew are fewer, the skill tries Kie first; 0 turns it off |

A `settings.yaml` that still has `upscaler:`, `print_files:` or `messages:` loads, and the keys are
dropped; a save that names them is refused.

`KIE_API_KEY` stays out of the app: the skill reads it from the workspace
`.env`, as the skill scripts do today. The app only checks that it is there.

**The T3 project on the page.** `t3` has no `project list`, so the card shows the workspace
root and the shop's name, and asks `t3 thread list --project <root> --json`, which exits 1
with "No T3 Code project matches" when no project holds the root. That is a gap **Set up**
fixes with `t3 project add <root> --title <shop name>`, beside the skill link, the design
runs note and `.claude/settings.json`'s env (`GET /api/admin/settings/t3-project`, `POST …/set-up`).
A `design_runs.t3_project` that `t3` doesn't know is a gap for the seller.

**Provider balances.** The app can't read Kittl. `kie_designs.py order` records what it saw
in the run folder's `providers.json`: Kittl's monthly credits left and their renewal as the
skill passed them, Kie's credits read with the run's key (`/api/v1/chat/credit`), the order
and its reason, and `seen_at`. `GET /api/admin/settings/provider-balances` answers the newest
record across order and samples runs, plus whether the Kie key is set; the Design agent tab
shows it as "seen in the last run", or "not seen yet" before any run.

### Buyer message templates

Message text lives in `common-copy/buyer_messages/`. Common copy gains a second
target, `buyer-message`. A buyer message file also names, among its targets, the
message kinds it serves, one or more of proof, revised-proof, extra-revised-proof,
extra-revision-price, photo-request, reminder and printing-notice:

```markdown
---
title: Proof
targets: [buyer-message, proof]
---
Hi {buyer_first_name}, here is the proof for {product} ({colour}, size {size}). ...
```

A `buyer-message` file without a kind, or a kind without `buyer-message`, is
refused. The Buyer messages tab offers a message only the files whose targets
name its kind. `setup` copies one
file per kind, `common-copy/buyer_messages/default-<kind>.md`, from the package's
defaults (`resources/buyer_messages/`). These are the shop defaults; the paths
are fixed, not settings.

`core/application/buyer_messages.py` resolves a kind's text for a listing (its
`custom.messages` entry, else the shop default, else the packaged text while a
workspace lacks the default file) and fills it with design.md's rule: a line
whose placeholder is empty is dropped. The placeholders are the order's plus the
listing's text and choice questions' `fills`, filled from `order.answers` by
question id; anything else is refused. `core/application/orders/messages.py`
builds the values for an order, and for a sample as an order (its answers, the
listing's first colour, a medium, the free revisions, the shop's reply time and
extra revision price). Every draft (the extension panel, the timeline, the
deadlines job) goes through it, so an order always reads its own listing's
text.

The Buyer messages tab's routes (`server/api/listing_messages.py`) read the
listing's messages, every common-copy file usable as a source with how many
other custom listings use it, the placeholders with labels, and the samples;
fill a preview server-side from a sample, with the lines it left out; and edit
files through the revision-checked writer: save a file's text (front matter
kept; a stale revision overwrites nothing; a shop default is refused, since the
seller edits those in the workspace), and create
`common-copy/buyer_messages/<kind>-<n>.md` (targets `buyer-message` and the
kind) from the current text. Which source a message uses is part of the `custom:` block and
saves with the listing's autosave, so the Customisation and Buyer messages tabs
never race each other over it.

## Orders

### Where they live

Each order is a folder in the workspace, not under `.cache/`, because it is
real state that lasts days. Since [ADR-0070](../../adr/0070-keep-one-order-record-per-receipt.md)
every paid receipt has one, custom or not; only a custom order has the design files:

```
orders/<receipt_id>/
  order.json          # current state (the snapshot)
  events.jsonl        # append-only history; the timeline reads it
  photo/              # buyer uploads as downloaded, and the crop
  versions/<id>.png   # designs the agent added, cut out to print, with <id>.json metadata
  proofs/<n>/         # what each sent proof contained: its version and mockup
  print/              # the approved print file
  runs/<run_id>/      # brief, budget ledger and output of each design run
```

`Workspace` gains `orders_dir()` and `order_dir(receipt)`; `layout.py` names
the files. The design agent's T3 project is rooted at the workspace, so it can
read the order folder directly; it writes only through the app.

### The T3 project's setup

A run in the workspace's T3 project needs four things the workspace doesn't
have by itself (the local real-T3 run, PR #304): the skill, the etsy-listings
checkout (the skill's helper runs `uv run --project REPO`), `etsy-listings` and
`t3`, and the app's address for the design CLI, which otherwise calls
`localhost:8000`.

The checkout and the address belong to the run, not the workspace: a seller
working on a branch runs that branch's server, often on another port, against
the same workspace. So each run's thread gets, after its brief, the checkout of
the server that started it as REPO, `uv run --project "REPO" etsy-listings` as
the way to run the CLI, and `--server <that server>` for each `etsy-listings
design` command (`run_host_words`). `etsy-listings ui` sets
`ETSY_LISTINGS_SERVER` in its own process to its own address for this. A run
the main server starts uses the main checkout; one a worktree's server starts
uses the worktree's code.

The rest is the same from any checkout. Admin → Custom designs shows beside the
T3 project field whether the project is ready, lists what is missing, and
**Set up** writes it (`core/application/orders/t3_project.py`):

| What | Where |
|---|---|
| The skill | `.claude/skills/custom-order-design`, a directory junction to the repo's skill. Sessions read the skill from the workspace, whichever server started them |
| The design runs note | A marked block in the workspace's `AGENTS.md`, saying the brief names REPO and the server; `CLAUDE.md` gets an `@AGENTS.md` import |
| `PATH` | `.claude/settings.json` `env.PATH`: the folder holding `t3`, then the app's own `PATH` without its checkout's folders or any folder holding `etsy-listings` |

A `settings.json` that still pins one checkout's `etsy-listings` on `PATH`, or
`ETSY_LISTINGS_SERVER`, is a gap Set up removes. A session the seller opens
without a brief uses the checkout the skill link points to, and the CLI's
default address.

The note lives in `AGENTS.md`, which Codex reads, and `CLAUDE.md` only imports
it, because T3's Claude sessions read `CLAUDE.md` and never `AGENTS.md`.
Existing content in all three files is kept. What the app can't write is listed
without a Set up: the app running from an installed wheel (no skill to link),
`t3` not on the app's `PATH`, an unreadable `settings.json`, or a skill folder
that isn't the link.

Writing the project beat teaching the skill to find the repo and the commands
itself. The skill can't change its own session's `PATH` or the CLI's default
address, so every run would still need them from somewhere, and a check the
seller sees before the first order fails earlier than a run that fails at its
first command. The app knows all four facts (its checkout, its scripts folder,
where it found `t3`, its port), so it writes them rather than the seller.
`.claude/settings.json`'s `env` reaches Claude sessions only; a Codex-run
project needs its own environment until T3 passes one through.

### Model

`core/orders/model.py` (package `core/orders`), revised by ADR-0070 to one
record per receipt:

- `Order` (schema 2): the receipt's own fields (receipt id, buyer first name and
  user id, items, ship-by, `parcels` with each tracking number's push, the
  Printify order id and label, shipped, delivered and cancelled times), the
  follow-up part `follow_up`, and `custom`, the custom part, `None` for a regular
  order.
- `CustomPart`: listing name, variant (colour, size), quantity, answers
  (question id → value or photo path), `status`, `versions` (ids with model,
  made-at, verdict, warning, role: candidate / sent / approved),
  `current_version`, `mockup` (template and position, or null to use the
  listing's), `revisions_used`, `proofs_sent` (timestamps, version ids),
  `deadlines` (reminder, print anyway), `blocked_reason`.
- `Event`: id, at, kind (`order`, `status`, `agent_run`, `warning`, `app` and the
  order's facts: shipped, delivered, reviewed, cancelled), payload. Agent runs
  carry the T3 thread id and a summary. Messages and their readings are the
  receipt's conversation's (ADR-0069), not events.

`core/orders/store.py` reuses the batch record-store pattern
(`core/batches/records.py`): pydantic model, schema version, per-order lock,
`write_json_atomic` for the snapshot. Events append one JSON line under the
same lock and are never rewritten; a reader tolerates a torn last line. The
store's `load`, `require`, `all`, `save`, `update` and `upsert` act on the whole
order; `load_custom`, `update_custom`, `create_custom`, `commit_custom` and the
rest on the custom part, so no custom-order sweep reaches a regular order.

### Statuses

The internal states are design.md's (`paid`, `photo_check`, `needs_photo`,
`generating`, `awaiting_review`, `proof_ready`, `proof_sent`,
`changes_requested`, `question`, `awaiting_seller`, `extra_revision_requested`,
`silent`, `reminder_sent`, `approved`, `finishing`, `on_hold_in_printify`, `in_production`, `shipped`,
`closed`, `cancelled`, `blocked`). Every change goes through one transition
table in `core/orders/transitions.py`: a function per trigger (`intake`,
`photo_checked`, `run_finished`, `proof_sent`, `reply_classified`,
`deadline_passed`, `print_file_ready`, `printify_status`, `shipment`,
`cancelled`) that validates the source state, updates the snapshot and appends
a `status` event. Nothing else writes `status`.

The seller sees the shorter list in interactions.md, *Order statuses* (Pick a
proof, Proof sent, Review revision, Needs a clearer photo, Preparing print,
Approve in Printify, Blocked and so on; agreed 2026-12-03). `core/orders/presentation.py` maps internal states to those
labels, the group (needs you, waiting, done) and the Next card, so the UI and
the API agree.

### Idempotency

Every timed job can run twice or stop halfway, so each step checks before it
acts:

- Intake adds an order's custom part only if it has none.
- A captured message is ignored if its Etsy message id is already in the
  events.
- The Printify order is created only when `printify_order_id` is empty, with
  `external_id` = receipt id, and a create that times out is resolved by
  looking the order up by `external_id` before retrying.
- Each tracking number is pushed to Etsy once and recorded on its parcel.

## Timed work

The server gains one scheduler: **APScheduler** (3.x, `BackgroundScheduler`,
in-memory job store), started and stopped in the FastAPI lifespan beside the
other services. Jobs re-register at start. The app persists each job's last
completed run in `.state/schedule.json` in the workspace, so on start any job
whose interval passed while the server was down runs once (catch-up), which
the in-memory store alone cannot know. Every job runs through `JobGate`, so a
backup or restore pauses it. See
[ADR-0067](../../adr/0067-run-timed-jobs-with-apscheduler.md).

| Job | Every | Does |
|---|---|---|
| `etsy_receipts` | hour | Intake of new paid receipts on custom listings; cancellations |
| `printify_orders` | hour | Printify status (approved, in production, shipped); tracking push |
| `deadlines` | 10 min | Reminders and print-anyway at the stated hours |
| `design_runs` | 1 min | Starts queued runs up to the concurrency limit; times out stuck ones; closes seller sessions idle for an hour or whose buyer approved |
| `print_files` | 1 min | Steps 1 to 4 of *Print files and fulfilment* for approved and finishing orders, and cancelling the Printify orders of cancelled ones (plan PRs 16, 17) |
| `blocked_retry` | hour | Retries runs blocked because T3 wasn't running |
| `retention` | day | The 90-day sweep (below) |

The backup coordinator keeps its own 5-minute loop for now; moving it onto the
scheduler is a later cleanup, not part of this feature.

## Intake

`core/application/orders/intake.py`, run by `etsy_receipts`. A sync that
raises, or where any receipt failed, counts towards an alert kept in
`.state/intake-health.json`: after 3 in a row the Custom orders page and the
Dashboard show the last error with **Sync now**, and the next sync that works
clears it. An order's creation writes its first status event, Order placed
and its warnings in one append; a crash before they land is repaired from the
receipt on the next run.

1. List receipts changed since the last run (`getShopReceipts` with
   `min_last_modified`), keep those with a transaction on a `kind: custom`
   listing, and skip ones already in `orders/`.
2. Download each photo answer from its public `i.etsystatic.com` URL (property
   54, one variation per upload slot). Etsy already rejects HEIC and
   re-encodes PNG as JPEG, so nothing converts formats.
3. Match answers to the listing's questions by the question text recorded at
   deploy time.
4. Run the photo check (subject count, size, light) as the first job of the
   design agent, which crops to the subject, or ends in `needs_photo` with the
   sentence the photo request quotes.
5. Queue the first design run.

The Etsy client gains wrappers for receipts, transactions, createDraftListing,
updateListingInventory, personalization, processing profiles and
createReceiptShipment, with fakes and contract tests per ADR-0010.
`oauth.SCOPES` gains `transactions_r` and `transactions_w`; the live token was
re-authorised with them on 2026-12-02.

## The design agent

Design work runs as T3 Code agent sessions of one skill,
`custom-order-design`. See
[ADR-0065](../../adr/0065-run-design-work-as-t3-agent-sessions.md).

### Jobs

| Job | Started by | Output |
|---|---|---|
| `photo-check` | Intake | Crop or a `needs_photo` reason |
| `generate` | Intake, or *Generate new* in the design editor | One version per proof slot |
| `edit` | A classified change request, or *Edit* in the design editor | One version edited from the current one |
| `samples` | *Generate* on the Customisation tab | Versions for each sample on the listing |

A buyer's reply is not a job. Since ADR-0070 the one reading job sends it as a
reading turn into the order's thread, and the agent answers with `etsy-listings
design reading <receipt> <message> <value>`: approval, changes, question or note
before shipping (with the change notes in `--note`), the follow-up's four after.
A seller message the classifier couldn't place gets a turn the same way. The app
applies the reading through the transition table; a wrong one is fixed with
"Not right?", which re-runs the transition, not the agent. The old `classify` job
is gone; a classify run left on disk from before is never sent.

### Threads and turns

Revised 2026-12-04 (seller): one T3 thread per order and one per custom listing's
samples, in place of one thread per run.

- **One thread per order** holds all its agent work: the photo check, generate,
  edit and print-file jobs and the reading turns. **One thread per custom listing** holds
  all its samples work. An order or listing with no agent job has no thread.
- The owner's thread is `thread.json` in its runs folder
  (`orders/<receipt>/runs/thread.json`, `listings/<name>/samples/runs/thread.json`):
  the thread id, its link and when it started, written under the owner's lock.
  Each run keeps its own `thread_id` and `link`, so its timeline entry opens the
  thread it ran in.
- The order page and the samples panel show **Open agent session** (samples:
  **Agent session**) as a plain link to that thread once it exists. Neither
  starts anything.

`core/clients/t3.py` wraps the `t3` CLI through the injected `CliHost`, as
AGENTS.md requires for external commands. The owner's first job starts its
thread; every later job is sent into it:

```
t3 thread start <project> - --title "<owner>" --provider <id> --model <slug> \
  --option <k=v> --json < brief.txt
t3 thread send <thread> - --json < brief.txt
```

Neither waits: `start` prints the new `threadId`, and `send` queues the brief
as the thread's next turn when it is busy ("nothing is interrupted"), so a
reading turn can wait behind design work. `t3 thread show <thread> --json`
gives the link and the thread's state: `thread.activeRunId` is set while a turn
runs and `null` once the thread is idle. T3 not running fails within a second
with exit 1 and a known message, which puts the order in `blocked` with "Start
T3 Code"; the `blocked_retry` job tries again hourly.

**Runs are turns.** Each job the app sends is one turn, the app's brief and the
agent's answer, and keeps its `RunRecord` (`core/orders/runs.py`): its caps,
its timeline entry and its end handling. The brief is short: the order (or
listing), the job, the run id, the notes the seller typed, and the REPO and
server lines after it (`t3_project.run_host_words`), on every turn alike.
Everything else the skill reads from `etsy-listings design context`, which it
reads again at the start of every turn, the seller's included, so a brief or
sample edited in the app needs no message to the thread.

The agent ends each app turn with `etsy-listings design finish <run>
--summary …`, which carries what the run's output used to: `--spend`, and
`--photo-problem` for the photo check. The server ends the run there, under the
owner's lock: it records the end, appends the timeline entry and moves the
order on, as a finished process did before. While the run is `running`, the
queue's thread for it polls `thread show`. A thread idle for a short grace
period (a minute) with the run still `running` does not end the run: an agent
ends its turn while a render runs and comes back to it when the render is done
(a real run did exactly this on 2026-12-04), so the run only gets one line
saying it is still open. Past `timeout_minutes` it ends `timed_out`, which is
also what ends a turn whose agent never comes back; `t3` still cannot stop a
thread, so the turn is left to finish in T3 Code.

**Asking.** When the agent needs the seller, it ends the turn with
`etsy-listings design finish <run> --asking "<question>"`. The run goes to
`asking` and the order's timeline shows the question. The seller answers in the
thread, and the agent carries on in the same run, with the same budget and
version cap, until it calls `finish` again (or `--asking` again with the next
question). A question with no answer for 4 hours (no write since) is ended
`timed_out` by the `design_runs` job: the order is blocked with cause
`run_failed` and the timeline says "Stopped: the design agent's question went
unanswered for 4 hours".
The order page's **Finish** on a resumed run stays, for a run the agent never
finished.

**Seller sessions.** When the seller writes in the thread directly and the
agent needs to change something (add a version, a log line, a print file) with
no run open for it, the agent opens a session with `etsy-listings design session
<receipt|listing>`, which prints the new run's id. A session is a run in the
`interactive` state, job `session` (`samples` for a listing's), spanning as
many turns as it needs:

- It closes when the app sends its next job into that thread, when the buyer
  approves (orders), or after 1 hour with no writes; the `design_runs` job
  closes the last two. Each session gets one timeline entry when it closes,
  with the versions it added and its total cost (its `ledger.jsonl`).
- Its budget is the shop's per-run spend cap, `custom_designs.budget`. Once its
  ledger is past it, the server refuses its writes; the agent tells the
  seller, and opens a fresh session if they say to carry on. A session has no
  version cap (`max_versions` is unset); app turns keep theirs.
- `session` answers an open session's id when the owner already has one.

**First proof.** Any run's first version, a session's included, moves an order
waiting in `generating` to `awaiting_review` (Proof ready) at once, through
`run_finished`, with that version current, as a generate run's end did. The run
carries on; its own end then leaves the status as it is (`run_outcome.py` makes
both moves).

`core/application/orders/design_runs.py` owns the queue: runs wait in
`queued`, start when fewer than `max_concurrent` are running, and each running
run has a thread here that sends its turn and watches it. The queue is rebuilt
from the owner folders at startup: a run left `running` whose turn was sent
(`sent_at`) is watched again, not sent twice; one whose turn was never sent is
queued again. Every rewrite of a `run.json` reads and writes it under the
owner's lock (the order's, or the listing's for a samples run), so a version or
log line the agent added meanwhile is never lost.

Order runs and samples runs share one record, `RunRecord` in
`core/orders/runs.py`. The caps the server enforces (`max_versions`,
`allowed_models`, `max_spend` for sessions, and the budget a retry reuses) live
in its `run.json`; `budget.json` is the skill's copy, which the agent could
write, and the server never reads its caps from it.

### What the agent can call

The skill calls the app only through a CLI that is a thin HTTP client to the
running server, so the server stays the only writer (locks are per process):

| Command | Does |
|---|---|
| `etsy-listings design context <run>` | Prints the order or listing, answers, the buyer's messages (the checkout note first), notes, brief, style reference, allowed models, budget and the paths to read |
| `etsy-listings design check <run> <image>` | Runs the app's mechanical checks (key colour left, print area, resolution) so the app and the agent agree on them |
| `etsy-listings design add-version <run> <image> --model … --verdict … [--warning …]` | Re-runs the checks server-side, then upscales the design, cuts it out and saves only that (*One picture per proof*). Refuses past the version cap, a model the listing doesn't allow, or a design it can't cut out |
| `etsy-listings design log <run> <text>` | Adds a line to the run's timeline step |
| `etsy-listings design print-file <run> <image>` | Override: supplies a hand-made print file instead of the app's; from a seller session on an order blocked on its print file, for the approved version, checked at once |
| `etsy-listings design finish <run> --summary … [--spend …] [--photo-problem …]` | Ends the app's turn: the run's end, its timeline entry and the order's next step |
| `etsy-listings design finish <run> --asking "<question>"` | Ends the turn to ask the seller; the run waits in `asking` and the seller's answer continues it |
| `etsy-listings design session <receipt\|listing>` | Opens a seller session (or answers the open one) and prints its run id |
| `etsy-listings design generate <session run> [--notes …]` | From a seller session, queues a generate run as the order page's Generate anyway does (such as past a failed photo check); the transition table decides |
| `etsy-listings design edit <session run> [--notes …]` | From a seller session, queues an edit run on the current version; with no notes on an extra revision request, Make it anyway |
| `etsy-listings design pick <session run> <version>` | From a seller session, picks the version the next proof sends, as the version strip does |
| `etsy-listings design reclassify <session run> <message id> <classification>` | From a seller session, the order page's Not right? on a misread buyer message |
| `etsy-listings design reading <receipt> <message> <value> [--note …]` | Ends a reading turn: how a buyer's reply reads, or what a seller message was |
| `etsy-listings design photo-crop <session run> …` | From a seller session on an order that needs a photo: a crop accepts the photo and queues the generate run; `--problem` rewrites the photo request |

They map to `/api/design-runs/{run}/…` endpoints, and `session` to
`POST /api/design-runs/sessions`. There is no command to change status, send a
message or touch Printify.

### Samples' proofs

A sample keeps one proof per model, `samples/<id>/proofs/<proof>.png` with its
entry in `sample.json`. A new proof for a sample replaces that sample's proof
from the same model and keeps its id (`s1/v1`), so a listing mockup that prints
`samples/<id>/proofs/<proof>.png` follows it with no change. A proof from a
model the sample has none from gets the next id. The replaced image and its
entry move to `samples/<id>/proofs/history/<proof>-<when>.png` and `.json`,
with when it was replaced and by which run; nothing in the UI shows the
history. **Generate** also moves the proofs of models no longer on the
listing's proof rows to the history. A proof is refused when its sample was
saved after the run last read `design context`, since it would show the old
inputs. **Edit inputs** moves the sample's proofs to the history too, and the
sample shows Not run until its next proof.

`sample.json`'s `preferred` names the proof mockups print
(`PUT /api/listings/{name}/samples/{sample}/preferred`). Unset, or naming a
proof that has moved to the history, the sample's first proof is preferred
(`preferred_proof`). A gallery entry still saves `{id, proof}`; the gallery
check blocks one whose proof isn't the preferred one, `printed_proof` refuses
to print it, and the layer context lists only the preferred proof of each
sample. Preferring a proof moves every gallery entry of the sample to it under
the listing's lock, so no page's older copy of the gallery decides what an
image prints. The page saves its edits first and reads the listing again after,
and the Samples panel reads again when its tab comes back, so a second tab sees
the change. Order versions keep adding (`v1`, `v2`, …) and are never replaced.

### Providers and budgets

Kie (Nano Banana, GPT Image) and Kittl are called from the skill, not the
app: the skill's Kie helper (moved from today's `generate_designs.py`) and the
Kittl MCP connector the agent already has. Model availability and prompts then
change by editing the skill, not by deploying the app.

The app writes each run's budget (`max_generations`, `max_spend`), the
listing's allowed models, the provider order and the Kittl reserve into
`runs/<run_id>/budget.json`. Before the first generation the skill reads Kittl's
balance through its MCP tools and passes it to the helper's `order` command,
which prints the order to use (design.md, *Generation providers*). A Kittl
generation is reserved in the same ledger at the model's Kie price, so it counts
against `max_spend` like a Kie one. The skill's
helpers count generations and spend in `runs/<run_id>/ledger.jsonl` and refuse
past the cap. The app backstops what it can see: the wall-clock timeout, a cap
on versions added per run, and the spend total the run reports, which the
timeline shows.

## Proofs

### Proof mockup

The proof mockup reuses `core/application/scene_previews.saved_scene` with the
order's mockup (or the listing's `proof_mockup`) and the buyer's colour, the
same render the listing editor's position editor uses. The order page's Mockup
dialog and the Customisation tab share one picker component (below).

### Sending through the extension

The order page's *Send proof for approval* opens the order on Etsy, which
links to the buyer's conversation (the Etsy API gives no conversation link), and
hands the message kind to the extension. In the conversation the extension's panel shows the filled message, *Insert proof*
attaches the design and the mockup and fills the reply box, and the seller
presses Send. The extension then reports the sent message, and the app moves
the order to `proof_sent`, records the proof in `proofs/<n>/` and starts the
reply clock.

## Chrome extension

See [ADR-0066](../../adr/0066-ship-a-chrome-extension-as-a-local-client.md).

- **Package:** `src/browser-extension/chrome/`, leaving room for other
  browsers beside it. Manifest V3 with a `key` that pins the extension id.
- **Stack:** Vite (multi-entry: service worker, content script, popup),
  TypeScript and React, like the SPA. The panel renders React inside a shadow
  root so Etsy's CSS can't reach it. The extension imports the SPA's generated
  OpenAPI types (`src/ui/src/api/schema.ts`), so a changed endpoint breaks its
  type check.
- **Build and updates:** the Servy pre-launch step builds it into a fixed
  folder in the app's user directory, as [extension-updates.md](extension-updates.md)
  describes: temporary folder then swap, `GET /api/extension/version`, a
  version header on every request, and 409 on a mismatch.
- **Reaching the app:** the service worker talks to `http://localhost:8000` by
  default; the popup can change the address. Content scripts never call the
  app directly (CORS and Local Network Access).
- **No auth:** like the rest of the app, the endpoints are unauthenticated on
  the seller's network.
- **Endpoints:** `GET /api/extension/version`, `GET /api/extension/orders/{receipt}`
  (panel state, filled message, attachment URLs),
  `POST /api/extension/messages` (captured messages, deduplicated by Etsy
  message id, with the image URLs a buyer message carries; the answer lists the
  attachments the app hasn't saved), `POST /api/extension/attachments` (one
  photo, downloaded by the service worker from Etsy's image URL, posted as a
  form), `POST /api/extension/sent` (a proof or message was sent),
  `POST /api/extension/health` (zero messages captured, or an empty inbox, so
  the app can alert). All but `/version` carry the build header.
- **Tests:** Vitest for the service worker's logic and the DOM parsing,
  against saved Etsy page fixtures.

## Print files and fulfilment

### One picture per proof

A design arrives from the generator at about 2K on its key colour. Before the app
saves it, as an order's version or a sample's proof, `print_ready`
(`core/application/orders/design_files.py`) makes it the print file:

1. **Upscale** it with **realesrgan-ncnn-vulkan**, the Vulkan build of
   Real-ESRGAN that Upscayl wraps, run through `CliHost`. It is
   provisioned like restic: a pinned release with a SHA-256 per platform,
   installed into the user directory, overridable with an environment variable.
   The model comes from a short spike over the spike-7 designs
   (`realesrgan-x4plus`, `x4plus-anime`, Upscayl's `digital-art-4x`). See
   [ADR-0068](../../adr/0068-upscale-print-files-with-pinned-realesrgan-ncnn-vulkan.md).
2. **Cut out** the key colour into a canvas the size of the garment profile's
   `print_area` (`core/imaging/cutout.py`).

Only that file is kept. The mockups, the order page, the buyer's proof and the print
all read it, so what the buyer approves is what prints. The buyer gets a smaller copy
(2000 px), made when the proof is sent. An edit run puts the version back on
the key colour in its run folder, because the generators take no transparency.
A design that can't be upscaled or cut out isn't saved: `add-version` refuses it
with the reason.

Proofs saved before 2026-12-16 are on their key colour, and mockups refuse them.
`scripts/cut_out_proofs.py <workspace>` converts them in place.

### After approval

After approval (`approved` → `finishing`), app code takes the approved version and:

1. **Checks** it with the existing print gates (resolution against the garment
   profile's print area, as `check_design_resolution` measures it, and RGBA),
   plus the semi-transparency share from the skill script, with a tolerance for
   engraving styles.
2. **Uploads** it to Printify, then creates the order on hold with
   `external_id` = receipt id, the garment profile's blueprint and provider,
   and the receipt's address. Never `send_to_production`.

A failed step blocks the order with its reason. A print file supplied through
`design print-file` is checked instead of the approved version. When the file fails its checks, the
blocked order keeps the failed checks (`BlockedReason.problems`) and offers:

| Action | Route | Does |
|---|---|---|
| Supply a print file | `POST /api/orders/{receipt}/print-file` | Saves the PNG for the approved version and runs step 1 at once; step 2 follows when it passes |
| Fix with an agent | `POST /api/orders/{receipt}/print-file-run` | Queues a `print-file` job into the order's thread, allowed after the design is settled for this cause only. It can supply a print file and nothing else, and its file is checked at once |
| Print anyway | `POST /api/orders/{receipt}/print-anyway` | Sends the failing file to step 2 as it is; the timeline records the override with the checks it failed |

The upscaler has no CPU mode (upscaler-spike.md): on a machine without a working
Vulkan GPU no design can be saved, and `add-version` says so. **Launch checklist:** confirm
the seller's machine upscales one real design. Its RTX 3070 does, in about
20 s per design.

The `printify_orders` job follows the order to `in_production` and
`shipped`, and closes it once Printify reports every package delivered. A
shipped order with no delivery report closes 60 days after its last shipment
(`CLOSE_UNREPORTED_AFTER`, beside `KEEP_FOR` in `retention.py`); the
`retention` job does it before its sweep. The job also pushes each distinct
tracking number to Etsy with `createReceiptShipment`, mapping Printify carrier
codes to Etsy carrier names.
The Printify client gains orders (create, get, list by `external_id`,
cancel), shipments and product delete, with fakes and contract tests.

## Retention and backups

The workspace backup covers everything, buyer photos included. The `retention`
job runs daily: 90 days after delivery it deletes the order's `photo/`,
`versions/` and `proofs/`, and the one-off Printify product the order created.
It keeps `order.json`, `events.jsonl` and the approved print file for reprints.
Because older restic snapshots still hold the deleted files, the job also asks
the backup coordinator to rewrite those snapshots without the order's paths
(`restic rewrite --exclude`) before its next prune, so deleted buyer data
leaves the backups within one retention cycle. See
[ADR-0063](../../adr/0063-keep-custom-orders-as-workspace-records.md).

## UI

- **Routes:** `/orders` (Custom orders) and `/orders/:receipt` (the order
  page), added to `createBrowserRouter` in `main.tsx`; a *Custom orders* nav
  item with the needs-you count in `AppShell`.
- **API:** new routers `server/api/orders.py`, `design_runs.py` and
  `extension.py` in `API_ROUTERS`; wrappers `src/ui/src/api/orders.ts` and
  `customListings.ts` over the generated client.
- **Live updates:** one SSE stream per order, `GET /api/orders/{receipt}/events`,
  built on the existing `server/api/sse.py` and `src/ui/src/api/sse.ts`: new
  events and status changes push to the order page while the agent works. The
  Custom orders list refetches on focus and when a stream reports a status
  change.
- **Shared components:** the listing images tab's template locator (with its
  label search) and preview pane with *Adjust position* become shared
  components used by the Images tab, the Customisation tab's proof mockup and
  the order's Mockup dialog. The app's `Lightbox` shows sample proofs.
- **Customisation tab:** `src/ui/src/pages/editor/CustomisationTab.tsx`, the
  spec-sheet layout from the prototype (Inputs, Outputs, Samples).
- **Admin:** a *Custom designs* panel for the settings above and the buyer
  message templates.

## Testing

- **Behaviour tests** with fakes for Etsy receipts and listing writes,
  Printify orders and shipments, the `t3` CLI (`ScriptedCliHost`) and the
  upscaler. The transition table gets a test per trigger and state.
- **Contract tests** (cassettes through `httpx.MockTransport`) for each new
  Etsy and Printify endpoint, per ADR-0010.
- **Scheduler tests** drive jobs directly with a fixed clock; the
  catch-up-on-start rule gets its own test.
- **Extension tests** in Vitest against saved Etsy page fixtures.
- **No automated e2e places real orders.** Before launch, a written checklist
  walks one real test order through the loop with the seller.

## New modules

| Path | Holds |
|---|---|
| `core/orders/` | `model.py`, `store.py`, `transitions.py`, `presentation.py` |
| `core/application/orders/` | `intake.py`, `design_runs.py`, `fulfilment.py`, `shipping.py`, `deadlines.py`, `retention.py`, `t3_project.py` |
| `core/application/buyer_messages.py` | Template filling |
| `core/application/scheduler.py` | APScheduler setup, catch-up, JobGate wrapping |
| `core/clients/t3.py` | The `t3` CLI wrapper |
| `core/clients/etsy/receipts.py`, `personalization.py` | New Etsy wrappers |
| `core/clients/printify/orders.py` | Printify orders and shipments |
| `core/imaging/` | Key-colour cutout, despill, print checks, the upscaler wrapper |
| `core/engine/stages/etsy_draft.py`, `etsy_inventory.py`, `etsy_properties.py`, `etsy_personalization.py` | The custom stage set |
| `server/api/orders.py`, `design_runs.py`, `extension.py` | Routers |
| `cli/design.py` | The agent's `etsy-listings design` commands |
| `src/browser-extension/chrome/` | The extension |
| `.claude/skills/custom-order-design/` | The design skill and its Kie helper |

## ADRs

| ADR | Decision |
|---|---|
| [0063](../../adr/0063-keep-custom-orders-as-workspace-records.md) | Custom orders live in `orders/<receipt>/` as a snapshot plus an event log; full backups, with deleted buyer data rewritten out of snapshots |
| [0064](../../adr/0064-deploy-custom-listings-through-their-own-stage-set.md) | `kind: custom` listings deploy through their own stage set; supersedes ADR-0029 for them and amends 0001, 0026 and 0028 |
| [0065](../../adr/0065-run-design-work-as-t3-agent-sessions.md) | Generation, checks and classification run as T3 sessions of one skill; providers live in the skill; the app is the only writer |
| [0066](../../adr/0066-ship-a-chrome-extension-as-a-local-client.md) | The Chrome extension lives in the repo, ships with the app and talks to it unauthenticated on localhost |
| [0067](../../adr/0067-run-timed-jobs-with-apscheduler.md) | Timed jobs run on APScheduler with an in-memory store and persisted last runs |
| [0068](../../adr/0068-upscale-print-files-with-pinned-realesrgan-ncnn-vulkan.md) | Print files are upscaled by a pinned realesrgan-ncnn-vulkan |

## Open questions

| Question | Next step |
|---|---|
| Which T3 runtime mode runs a design agent unattended without full access? | Follow-up to spike 10 |
| Do 10 parallel T3 runs work, and does `t3 thread start`'s output stay stable across nightly T3 updates? | Follow-up to spike 10, before raising the default above a few |
| Which Real-ESRGAN model gives the best print files? | Upscaler spike on the spike-7 designs |
| Does deleting the auto-created Printify product affect the order? | The recheck scheduled for 2026-12-03 |

## Documentation to update on implementation

- `docs/architecture.md`: the orders store, the scheduler, the design-run
  boundary and the extension, in its own documentation commit before the code.
- `CONTEXT.md`: custom listing, custom order, version, proof, design run,
  revision.
