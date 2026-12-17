# ADR-0063: Keep custom orders as workspace records

Status: accepted. First recorded 2026-12-02. Amended by ADR-0069: the buyer's messages and
their readings moved out of `events.jsonl` into the receipt's conversation record.
Amended 2026-12-08 by ADR-0070: the order folder is `.state/orders/<receipt_id>/`, under the
app's own records, not at the workspace's top level.
Amended 2026-12-17 by [ADR-0078](0078-store-workspace-state-and-caches-in-sqlite.md): order
snapshots and event logs move into `.state/state.db` while binary order files (`photo/`,
`versions/`, `proofs/`, `print/`, `runs/`) stay under `.state/orders/<receipt_id>/`; 90-day
retention keeps live cleanup and drops `restic rewrite` history scrubbing.

A custom order lives for days, across server restarts, and its history (each
buyer message, how it was read, each design run) is what the order page shows.
Each order is a folder, `orders/<receipt_id>/`, holding `order.json` (the
current state, written atomically under a per-order lock like batch records)
and `events.jsonl` (an append-only history the timeline reads), beside the
buyer's photo, the design versions, the proofs and the print file. Every status
change goes through one transition table in `core/orders`.

**Why not `.cache/`.** Every durable record the app has today sits under
`.cache/`, which the code treats as disposable. Orders are the seller's real
state, so they get their own top-level folder, which the design agent's T3
project (rooted at the workspace) can also read.

**Why a snapshot plus a log.** A single document rewritten on every change
would make the timeline the riskiest part of the file. Pure event sourcing
would need a replay to answer "what state is this order in". The snapshot
answers that directly, and the log only ever grows.

**Considered options.** SQLite would make queries easy, but it adds a database
to an app whose state is files the seller can read and back up (`runs.db` in
`layout.py` was never used).

**Consequences.** The workspace backup covers orders, buyer photos included.
Deleting buyer data after 90 days therefore also rewrites the older restic
snapshots without those paths (`restic rewrite --exclude`) before the next
prune, so the data leaves the backups within one retention cycle. Approved print
files stay for reprints.
