# ADR-0073: Retire the one-off workspace migrations

Status: accepted. First recorded 2026-12-09. Amends ADR-0069, ADR-0070 and ADR-0071, each of
which shipped a one-off `etsy-listings migrate` command and a start-up refusal until it ran.

The three migrations (`migrate conversations`, `migrate orders`, `migrate cache-records`) moved a
workspace kept before 2026-12-08 to the layout the app reads now: conversations in their own
records, one order record per receipt under `.state/orders/`, and batches and proposals under
`.state/`. The seller's only workspace ran all three on 2026-12-08. From then on they were about
1,000 lines of source and 1,300 of tests that no workspace needed, and their start-up refusals
read every order's event log on each start.

So the migrations are removed. They stay runnable from the last release that has them, the git
tag `workspace-migrations-final` (41a4a499):

```
uvx --from git+https://github.com/eli-jordan/etsy-listing-automation@workspace-migrations-final etsy-listings migrate conversations --root <workspace>
```

then `migrate orders`, then `migrate cache-records`, the same way. `create_app` keeps one cheap
refusal (`core/application/retired_layout.py`): a workspace that still has a top-level
`orders/`, `conversations/` or `follow-ups/`, or `.cache/batches/` or `.cache/proposals/`, is
refused with those commands. Every workspace kept before 2026-12-08 has at least one of them, and
checking costs five `exists()` calls instead of reading every log. A run of `migrate orders` cut
short between its move and its rewrite could leave a schema-1 `order.json` under `.state/` with
none of them; `OrderStore` already refuses that order by name, pointing at the same release.

Two things the migrations left stay. The retention job still clears a cleared receipt's files
from the migrations' copies in `.state/migrations/` and names backup rewrites so they match
either side of the 2026-12-08 move, because the live workspace holds those copies and its older
snapshots. A design-run owner from before 2026-12-04 still adopts its newest run's thread,
because that is read on demand from the run records rather than migrated.

**Amended 2026-12-09.** The start-up refusal and the thread adoption are gone too, along with
the fallbacks for runs saved before their caps moved into `run.json`. The live workspace was
migrated and every run since 2026-12-04 carries caps and a saved thread, so these only cost
code. A restored pre-2026-12-08 snapshot now needs the final release's migrations run by hand
before the app opens it.

**Considered.** Keeping the migrations for a restore of a snapshot taken before 2026-12-08.
Restoring goes to a new folder, so the refusal names the command that makes it usable; the
release that has the migrations is one `uvx` away, and nothing else in the app needs them.
