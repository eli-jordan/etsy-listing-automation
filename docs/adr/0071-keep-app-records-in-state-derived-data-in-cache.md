# ADR-0071: Keep app records in .state, derived data in .cache

Status: accepted. First recorded 2026-12-08. Amends the batch-creation spec's acceptance
criterion 10 and A37 of the implementation plan, which called batches disposable cache.

A workspace has two folders the app owns. `.state/` holds the app's records: watermarks, the
schedule, extension health, orders, conversations and the migrations' copies. `.cache/` holds
derived data. Anything in `.cache/` must be safe to wipe, meaning losing it costs only the time
or credits to make it again. Anything whose loss loses work, state the seller relies on, or an
id that other work refers to goes in `.state/`.

Confirmed batches failed that test. A batch keeps the frozen listing template its Retry
creates from, the upload of each row that failed, the rows' Reviewed flags, and an id that
notes and threads refer to (batch `f82f22ca`). So batches move to `.state/batches/`.
`etsy-listings migrate cache-records` renames an older workspace's `.cache/batches/` entries
there, and the app refuses to start until it has run.

Everything else in `.cache/` passes: renders, previews, scenes, cutouts, digests, Marigold
preparation jobs and predictions, position fits, the Printify catalog, the market caches and
snapshots, AI images, staging sessions (they expire after seven days, and confirming moves
what the batch needs out of them), and the `etsy-listing-create` skill's colour cache.

Proposals stay in `.cache/proposals/` for now. ADR-0049 accepts losing one on a cache clear,
and a new one costs credits, but a proposal also holds the seller's accept or dismiss choice
per section until it is applied. Whether that is a record is the seller's call.

**Considered.** Backing up `.cache/batches/` and leaving it where it was. The backup already
includes `.cache/`, so that changes nothing. The risk is a wipe, and a folder named "cache"
invites one. One root for records also lets the simulator copy and the docs name one place.
