# One order record: implementation plan

Written 2026-12-08 from the [specification](spec.md).
[ADR-0070](../../adr/0070-keep-one-order-record-per-receipt.md) records the design choices.
This plan owns the delivery sequence; cite the spec and ADR rather than restating them.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate runs on `claudeAgent` `claude-opus-5-5`, medium effort. |
| P1 | One combined stack: the record merge first, then the classifier, so the classifier is written once against the merged record. Nothing reaches the live app until the whole stack merges. |
| P2 | The merged record is `core/orders/model.py` `Order`, schema 2: every receipt's fields at the top level, and `custom: CustomPart \| None` holding the design state (listing, variant, quantity, answers, status, versions, current_version, mockup, revisions_used, proofs_sent, photo_problem, deadlines, blocked_reason, buyer_data_deleted_at, printify_create_started, printify_cancel_needed). Follow-up state (`messages`, `replies`, `review`, `review_request_queued_at`, `handled_at`, the reading `thread`) moves under `follow_up: FollowUpPart` on the order. `transitions` acts on the custom part only. |
| P3 | Never touch the live workspace. Migration tests use fixture workspaces built in `tmp_path` from `tests/support/old_records.py`-style raw writers (add schema-1 order and schema-2 follow-up writers). The orchestrator dry-runs the migration on a scratch copy of the simulator workspace before the last PR. The seller runs it on the live workspace after merge. |
| P4 | HTTP paths stay: the installed extension calls `/api/extension/*`, and `/api/follow-ups/*` and `/api/orders/*` keep their routes and response shapes unless a PR says otherwise; OpenAPI and `src/ui/src/api/schema.ts` are regenerated when a schema changes. |
| P5 | The stack base is `fix/order-review-status` (PR 1, `4727cb5f`). PR 2 is this plan, the spec and ADR-0070. |
| P6 | Gates, every PR: `uv run poe lint`; targeted pytest for the touched areas with `-n 4`; `cd src/ui && npx vitest run --maxWorkers=2 <touched tests>` plus `npx tsc -b` and `npx eslint` when the UI changes. The full suite runs on GitHub CI. Before any full local suite, check no other `poe check`/`pytest -n auto` is running (memory rule) and cap `PYTEST_XDIST_AUTO_NUM_WORKERS=4`. e2e (`gh workflow run e2e --ref <branch>`) runs once, on the top branch. |
| P7 | Commit with Git for Windows (`/mingw64/bin/git`); cygwin git breaks the pre-commit hook. Python writes files with `write_bytes`, never `write_text` (CRLF on this box); grep changed files for `\r` before committing. Never end a turn while a command you started is still running. |

## Delivery sequence

| PR | Title | Difficulty | Branch |
|---|---|---|---|
| 1 | Review-request status and follow-up recognition (done) | — | `fix/order-review-status` |
| 2 | Docs: ADR-0070, spec, plan | — | `feat/one-order-2-docs` |
| 3 | One order record and its migration | hard | `feat/one-order-3-record` |
| 4 | One intake | hard | `feat/one-order-4-intake` |
| 4b | Shared fields | hard | `feat/one-order-4b-fields` |
| 5 | One event log and timeline | hard | `feat/one-order-5-log` |
| 6 | One way to read a buyer's reply | hard | `feat/one-order-6-readings` |
| 7 | One classifier for the seller's messages | hard | `feat/one-order-7-classifier` |
| 8 | AI fallback and the seller's say | hard | `feat/one-order-8-ai` |
| 9 | Remove the follow-up store; docs | standard | `feat/one-order-9-cleanup` |

Aim for under about 1,500 changed lines per PR, excluding regenerated OpenAPI/schema files.
A PR that cannot fit splits at a seam the orchestrator agrees.

### PR 3 — One order record and its migration

ADR-0070, decisions P2–P4.

Scope:
- `Order` schema 2 as P2. Shared fields on the order come from the follow-up's (`buyer_first_name`, `buyer_user_id`, `items`, `ship_by`, `conversation_id`, `shipped_at`, `printify_approval_url`, `parcels`, `delivered_at`, `cancelled_at`); the custom part keeps its own copies for now (PR 4 removes the duplicates).
- `OrderStore` holds every receipt. `FollowUpStore` becomes a thin view over `OrderStore` that reads and writes the order's shared fields and follow-up part, so its callers keep working unchanged in this PR. Both use the order's one lock.
- Every place that reads `orders/` as "every custom order" filters on `custom is not None`: `deadlines.py`, `design_runs.py` (tick, retry_blocked, tend), `design_sessions.py`, `fulfilment.py`, `retention.py`, `shipping.py`, `provider_balances.py`, `workspace.order_receipts()`, `receipts/receipt.py` (`Receipt.custom`, `is_custom`, `phase`, `load`, `load_all`), `reports.py` branches on `found.order is None`, simulator `order_controls.py`, `stand_in.py`.
- `etsy-listings migrate orders` (`core/application/order_migration.py`, `cli/migrate.py`), as ADR-0070 says: idempotent, copies every changed file to `.state/migrations/orders-<UTC>/` first, merges into a custom order's `order.json` or creates `orders/<receipt>/` for a regular one, removes the follow-up file only after the order is written, prints and keeps what it cannot convert. Startup refuses a workspace with follow-up files or schema-1 orders (`refuse_unmigrated` alongside the conversations check), naming the command. The conversations migration keeps working on an old workspace (run it first if both are pending).
- Simulator workspace copy and `workspace_settings` references to `follow-ups/` updated.

Success conditions:
- A fixture workspace with a regular order, a custom order before shipping, a shipped custom order with a follow-up, and a cancelled one migrates to the expected `order.json` files; running it twice changes nothing; the backup copies exist.
- Every existing test passes with stores seeded through the new record (update `tests/support/orders.py`, the inline `FollowUp(...)` builders and `_follow_up` helpers as needed).
- No sweep acts on a regular order: tests seed one regular order beside custom ones for deadlines, design runs, fulfilment, shipping and retention and assert it is untouched.
- The app refuses to start on an unmigrated fixture workspace with the command named.

### PR 4 — One intake

ADR-0070 *One intake*, decisions P2–P4. Split from PR 4b because the two together passed the
size target.

Scope:
- One receipts job takes in every paid receipt as an order (the follow-ups `_take_in` rules: items, ship_by, cancelled_at, parcels, shipped_at) and adds the custom part with its photo check and checkout note for a transaction on a custom listing (`orders/intake.py` rules). A paid custom receipt gets its custom part before the receipt's fields are written, so one whose part fails has no order until the retry makes it and never reads as a regular order. Cancellation goes through one path that also runs `transitions.cancelled` on a custom part. One watermark file (`.state/receipts-sync.json`); the old two are read once for the starting point (the earlier) and then removed.
- The follow-ups sync keeps Printify (`_sync_printify`) and reviews, on the order record.
- Every order has its follow-up part (`Order.follow_up` defaults empty); the "custom order without a follow-up" branches go. The migration writes the follow-up part on every order.

Success conditions:
- One Etsy receipt with a custom item and a stock item creates one order with both items and a custom part; a stock-only receipt creates an order with no custom part; re-running the job changes nothing.
- A custom receipt whose custom part fails is not an order (no follow-up, not listed) until the retry makes it.
- Existing intake and follow-ups sync tests pass against the one intake.

### PR 4b — Shared fields

Scope:
- Remove duplicated fields from the custom part: `ordered_at`, `buyer_first_name`, `ship_by`; `tracking` merges into `parcels` (keep `pushed_at` so a push happens once and the 60-day unreported close still works); delivery uses `delivered_at`. `printify_order_id`/`printify_order_label` move to the order top level, used by both regular and custom orders. `variant`/`quantity` stay on the custom part (deriving them from `Item.variant`'s formatted string would lose `receipt_cell`'s parsing).
- Migration from PR 3 writes the merged shape directly (no second migration): PR 4b updates the migration and its fixtures.

Success conditions:
- Shipping a custom order sets `shipped_at` and its parcel, pushes tracking to Etsy once, and the follow-up shipped note is due from the same fields.
- Existing intake, shipping, fulfilment, retention and follow-ups sync tests pass against the shared fields.

### PR 5 — One event log and timeline

Scope:
- Regular orders get `events.jsonl`. Facts the follow-up derived in `core/follow_ups/history.py` (ordered, shipped, delivered, review, cancelled, the early review choice once sent) are written as events when they happen; custom orders keep their existing events. The migration writes these events for existing orders from their fields, dated as the fields say.
- `core/application/receipts/timeline.py` builds every order's timeline from its log plus the conversation; remove the `_BESIDE_AN_ORDER` special case and `history.py`.
- The order page's event stream works for regular orders.

Success conditions:
- A regular and a custom order show the same entries as before (golden-style test over a seeded workspace, before/after), each message once.
- The SSE stream notifies a regular order's page on a new fact.

### PR 6 — One way to read a buyer's reply

Spec: unchanged reading behaviour; ADR-0070 *One way to read a buyer's reply*.

Scope:
- One reading job sends unread buyer replies as turns into the order's one T3 thread (`orders/runs.py` `order_thread`, created when an order has none), with the phase picking the vocabulary and brief: custom (approval/changes/question/note) before shipping, follow-up (happy/unhappy/question/unclear) after. Same retry rule for both: `READ_WAIT`, `MAX_READ_ATTEMPTS`, then the seller.
- One CLI command records a reading (`etsy-listings design reading <receipt> <message> <value> [--note]`); keep `reply-reading` as an alias for one release and have the custom design-thread skill and brief use the new command.
- Applying a custom reading still runs `buyer_replies.apply_reading` → `transitions.reply_classified` and may queue an edit run as today. The custom `classify` design-run job is removed; `unread()` and the reply clock consult the reading turns instead.
- The seller's *Not right?* / *They're happy* overrides go through one action.

Success conditions:
- Custom and follow-up readings both go through the turn path in tests with a fake T3 client; an unanswered turn retries then falls to the seller in both phases.
- The reply clock still doesn't run while a custom reply is unread.
- `custom-order-design` skill text and the reading brief match the new command (update `.claude/skills/custom-order-design/`).

### PR 7 — One classifier for the seller's messages

Spec: *How a message the seller sent gets its type*, steps 1–2.

Scope:
- `core/application/receipts/sent.py` (or similar, one module): `candidates(workspace, order, now)` gives each kind the order could send now with its draft (follow-up kinds not yet sent; custom kinds the custom part's status allows); `classify(text, candidates, inserted)` returns the kind per spec steps 1–2 (best ratio wins, ties by the order the buyer meets them) or `None` (undecided).
- `apply_sent(workspace, receipt, message, kind, how, at)`: the one place a kind moves an order: follow-up kinds mark the follow-up sent; custom kinds go through `orders/proofs.py` `_apply`; `None` is not applied yet (PR 8). Own words are a distinct value applied as today (question answered or only recorded).
- Both paths call it: `reports.record_sent` (the extension report, with `inserted` = the reported kind) and `record_captured` (new seller messages). Remove `follow_ups/messages.recognise`, `reports._recognised`/`_recognise_sends` and `buyer_replies._record_as_proof`.
- Until PR 8, an undecided message is recorded untagged, as today.

Success conditions:
- Table-driven tests over stages (custom before proof, proof ready, proof sent, question pending, extra revision requested, shipped, delivered, review due) × path (report, capture) × sender (panel kind kept, panel kind rewritten, pasted draft, phone draft edited, own words): the same kind on both paths.
- A proof sent from the phone and reported by `/sent` with no kind moves the order to Proof sent and keeps the proof; a reminder does the same for Reminder sent.

### PR 8 — AI fallback and the seller's say

Spec: step 3 and *Messages the app couldn't place*.

Scope:
- An undecided seller message queues a turn on PR 6's reading job (a third vocabulary: the candidate kinds plus `own_words`), with the words and each candidate's draft in the brief; the agent answers with `etsy-listings design reading <receipt> <message> <kind|own_words>`; the answer goes through `apply_sent`.
- After `MAX_READ_ATTEMPTS`, the Next card shows *What was this message?* with a button per candidate and *My own words* (desktop and phone), and the extension's needs-you list includes the order.
- *Not right?* on a tagged seller message in the timeline offers the same choice; applying a different kind after one was applied only re-tags it when nothing irreversible followed (a proof's reply clock already started stays; the timeline notes the correction), otherwise it says so.
- Mockups: add the Next card state to `src/ui/design/scenes/orders-follow-ups/` before the component.

Success conditions:
- A rewritten message gets a turn; the turn's answer moves the order; three silent turns put the question in the Next card; the seller's answer moves the order.
- Browser test for the Next card state at desktop and phone widths.

### PR 9 — Remove the follow-up store; docs

Scope:
- Remove `FollowUpStore`, `core/follow_ups/store.py`, `layout.FOLLOW_UPS_DIR` and `workspace.follow_ups_dir`/`follow_up_file`; callers use `OrderStore` and the order's follow-up part. `core/follow_ups/` keeps progress and the follow-up part's model or moves under `core/orders/`.
- Update `CONTEXT.md` (Order, Custom order, Follow-up, Phase), `docs/architecture.md` (custom designs, order follow-ups, one receipt), the order follow-ups spec and the custom designs technical design.
- A short migration note in the order follow-ups spec for the seller.

Success conditions:
- `rg -n "FollowUpStore|follow-ups/" src` finds only the migration.
- Full CI green; e2e passes on this branch.
