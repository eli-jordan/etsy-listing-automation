# ADR-0071: Keep app records in .state, derived data in .cache

Status: accepted. First recorded 2026-12-08. Amends the batch-creation spec's acceptance
criterion 10 and A37 of the implementation plan, which called batches and proposals disposable
cache, and ADR-0049, which accepted losing a proposal when the cache is cleared.
Amended 2026-12-17 by [ADR-0076](0076-store-workspace-state-and-caches-in-sqlite.md): the
`.state/` vs `.cache/` boundary remains intact, with structured records consolidated into
`.state/state.db` and derived metadata caches consolidated into `.cache/cache.db`.

Its migration command was retired by [ADR-0073](0073-retire-the-one-off-workspace-migrations.md).

A workspace has two folders the app owns. `.state/` holds the app's records: watermarks, the
schedule, extension health, orders, conversations and the migrations' copies. `.cache/` holds
derived data. Anything in `.cache/` must be safe to wipe, meaning losing it costs only the time
or credits to make it again. Anything whose loss loses work, state the seller relies on, or an
id that other work refers to goes in `.state/`.

Confirmed batches failed that test. A batch keeps the frozen listing template its Retry
creates from, the upload of each row that failed, the rows' Reviewed flags, and an id that
notes and threads refer to (batch `f82f22ca`). Proposals failed it too. A new one costs
credits, but the real loss is the seller's accept or dismiss choice on each section, which the
proposal holds until it is applied. So batches move to `.state/batches/` and proposals to
`.state/proposals/`. `etsy-listings migrate cache-records` renames an older workspace's
`.cache/batches/` and `.cache/proposals/` entries there, and the app refuses to start until it
has run.

Everything else in `.cache/` passes: renders, previews, scenes, cutouts, digests, Marigold
preparation jobs and predictions, position fits, the Printify catalog, the market caches and
snapshots, AI images, staging sessions (they expire after seven days, and confirming moves
what the batch needs out of them), and the `etsy-listing-create` skill's colour cache.

**Considered.** Backing up `.cache/batches/` and `.cache/proposals/` and leaving them where
they were. The backup already includes `.cache/`, so that changes nothing. The risk is a
wipe, and a folder named "cache" invites one. One root for records also lets the simulator copy and the docs name one place.
