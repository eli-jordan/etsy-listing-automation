# ADR-0070: Keep one order record per receipt

Status: accepted. First recorded 2026-12-08. Amends ADR-0063 and ADR-0069. Amended
2026-12-08: orders and conversations move under `.state/` in the same migration (see
*Where the records live*). Amended 2026-12-17 by
[ADR-0078](0078-store-workspace-state-and-caches-in-sqlite.md): structured order and
conversation records move into `.state/state.db`, keeping binary attachments on disk under
`.state/orders/<receipt>/`.

Its migration command was retired by [ADR-0073](0073-retire-the-one-off-workspace-migrations.md).

ADR-0063 gave each custom order an `orders/<receipt>/` folder. Follow-ups came later, for
every paid receipt, as `follow-ups/<receipt>.json`, because a regular order had no folder and
a custom order had no follow-up before it shipped (ADR-0069, *Why a third record*). A shipped
custom order therefore had two records describing one Etsy order: two copies of the buyer,
the items, the ship-by date, the parcel and the delivery; two state machines; two intakes of
the same Etsy receipts; two ways to recognise a message the seller sent (the custom proof
match on capture, the follow-up match added in PR 1 of this stack); and two ways to read a
buyer's reply (the custom order's `classify` design run, the follow-up's reading turns). Each
bug in this area came from a rule living in one record and not the other: a review request
prepared on the follow-up showed as a choice the seller never made, and a proof sent from the
phone was matched on one capture path and not the other.

Every paid receipt now has one order record, `orders/<receipt>/order.json` with its
`events.jsonl`, whatever it sold. The record holds what every order has (the buyer, the items,
the ship-by date, the parcel, delivery and cancellation, Printify's order, the follow-up
messages sent or skipped, the replies being read and the review) and, for an order with a
custom listing on it, a `custom` part with the design state ADR-0063 described: answers,
versions, proofs, revisions, deadlines and the custom status. The custom status and its
transition table stay as they were; they govern the custom part only. Follow-up progress stays
derived from the record, as it was from the follow-up file. The conversation stays its own
record (ADR-0069): it exists for receipts the app has not taken in, and its dedupe rules are
independent of what an order is.

**One intake.** One receipts job takes in every paid receipt as an order and adds the custom
part, with its photo check, when a transaction is on a custom listing. The follow-ups sync
keeps Printify and reviews.

**One way to know what the seller sent.** A seller message gets its kind from one classifier,
on both paths that report it (the extension's send report and a conversation capture): the
kind the extension's panel inserted when the words still read alike its draft, else the draft
of any message the order could send now that the words read alike, else a T3 turn in the
order's thread that names the kind or says it is the seller's own words. The kind is then
applied by one function, which moves the custom part or marks the follow-up as the kind says.

**One way to read a buyer's reply.** Both vocabularies (ADR-0069) are read by turns in the
order's one T3 thread, with the same retries and the same fallback to the seller; the phase
picks the vocabulary.

**The migration rewrites each follow-up into its order once.** `etsy-listings migrate orders`
moves each `follow-ups/<receipt>.json` into `orders/<receipt>/order.json` (creating the folder
for a regular order, merging into a custom order's), after copying every file it changes to
`.state/migrations/orders-<UTC time>/`. It is idempotent and keeps a file it cannot convert in
place with the reason printed. The app refuses to start on a workspace that still has
follow-up files, as it does for ADR-0069's migration, for the same reasons.

**Where the records live (amendment, 2026-12-08).** Orders are `.state/orders/<receipt>/` and
conversations `.state/conversations/<receipt>.jsonl`. The app writes them, the seller doesn't
edit them, and the workspace's top level is for the files the seller does edit (`listings/`,
the templates, pricing plans). `.state/` is backed up and gitignored, so a repository around
the workspace no longer picks up buyers' photos and messages. `migrate orders` renames the two
old folders under `.state/` before it folds the follow-ups in, so the seller still runs one
command. It renames instead of copying: a proof image's bytes don't change, and the run's
`moves.json` lists every rename. A file on both sides with the same bytes is kept once; one
that differs stops the run before anything moves. Backup rewrites and migration copies name
these files from `.state/` (`orders/<receipt>/photo`), and restic matches a relative pattern at
any depth, so one pattern covers snapshots taken before and after the move.

**Considered options.** Keeping two records with a shared core module (rejected: the duplicate
fields and the two intakes stay, and each new rule still has to be written twice). Making the
follow-up the record and the custom part its extension (rejected: the order folder already
holds the custom order's files, log and T3 thread, and moving them is a larger migration for
no gain). SQLite stays rejected for ADR-0063's reasons.

**Consequences.** Every sweep that read `orders/` as "every custom order" (deadlines, design
runs, fulfilment, shipping, retention, provider balances) filters on the custom part. Retention
still deletes only a custom order's buyer data; a regular order's conversation is still kept.
Regular orders gain an `events.jsonl`, so the order page builds every timeline the same way.
The buyer simulator's copy leaves out `.state/`, and so the real orders and conversations, as it
left out `orders/`, `follow-ups/` and `conversations/` before.
