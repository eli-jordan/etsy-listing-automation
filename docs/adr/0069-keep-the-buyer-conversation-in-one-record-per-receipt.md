# ADR-0069: Keep the buyer conversation in one record per receipt

Status: accepted. First recorded 2026-12-06. Amends ADR-0063. Amended 2026-12-08 by
ADR-0070: the conversation record is `.state/conversations/<receipt>.jsonl`.
Amended 2026-12-17 by [ADR-0076](0076-store-workspace-state-and-caches-in-sqlite.md):
conversations move into `.state/state.db`; live 90-day redaction stays in place while
`restic rewrite` history scrubbing is removed.

Its migration command was retired by [ADR-0073](0073-retire-the-one-off-workspace-migrations.md).

ADR-0063 made a custom order's `events.jsonl` everything that happened to it, buyer
messages and their readings included. Follow-ups (every paid receipt, stock or custom) then
kept their own copy of the same conversation: the replies to the check-in with their words
and readings, and each sent message's words. A shipped custom order held each Etsy message
twice, a reply in two reading vocabularies (`approval|changes|question|note` and
`happy|unhappy|question|unclear`) that met in an untyped string, and the order page merged
the two timelines in the browser by comparing normalised words, titles and stage positions.
A message the buyer edited on Etsy showed twice; two messages with the same words showed once.

The buyer's Etsy conversation is now its own module: one append-only
`conversations/<receipt>.jsonl` per receipt, one typed, schema-versioned entry a line. A
`message` is one Etsy message either way, kept once by Etsy's message id; a `sent` entry is a
send the app recorded (the kind it drafted, the message id when the extension saw it, the
drafted words when the seller marked it sent by hand, the proof it kept); a `reading` names
the messages it reads, in the `custom` or the `follow_up` vocabulary, by the AI or the seller.
The custom order's log keeps status changes, design runs and their versions, warnings and
notes; the follow-up keeps the parcel, the review, each message's sent or skipped state and,
for each reply, its message id and reading turns. Both point into the conversation by message
id and neither holds the buyer's words.

**Why a third record, not one of the two.** Moving the follow-up's copy into the order log
fails a regular order, which has no log; moving the log's messages into the follow-up fails a
custom order before it ships, which has no follow-up. The conversation exists for every
receipt the extension reads, so both records can point into it. Its interface is small
(`load`, `append`, `redact`) and deep: deduplication by message id, linking a send marked by
hand to the message read on Etsy later, the torn-tail rule and the lock live behind it, which
puts the dedupe rule in one place instead of three (two capture paths and the browser's merge).

**Why one timeline built in core.** The receipt module (`core/application/receipts/`) already
decided which record owns a receipt's phase; it now also composes the receipt's timeline and
stepper from the log, the follow-up and the conversation, deduplicated by id. That seam is
where the knowledge already was, and the order page and the follow-up endpoints serve the
result, so the SPA only renders. The order page's event stream tells the page when the
conversation grows rather than the log carrying a pointer line per message, which would have
put a copy of the conversation's shape back into the log.

**The migration rewrites the append-only logs once.** `etsy-listings migrate conversations`
moves an existing workspace's message and reading lines out of each `events.jsonl` and
rewrites each follow-up as schema 2, after copying every file it changes to
`.state/migrations/conversations-<UTC time>/`. It is idempotent, writes the conversation
before the files it empties, and keeps a line that doesn't convert. The app refuses to start
on a workspace that still needs it rather than migrating lazily: a lazy migration would run
inside request handlers under two records' locks, and a half-read workspace would show orders
without their messages. The app keeps no lock another process can see, so the seller stops
the server before running it.

**Considered options.** A pointer event in the order log for each message (rejected: it keeps
the log's shape coupled to the conversation, and the stream already reloads the page). Keeping
the follow-up's replies as they were and deduplicating only in core (rejected: two copies
still disagree once the buyer edits a message, and the follow-up file would keep the buyer's
words outside the retention job's reach). SQLite stays rejected for ADR-0063's reasons.

**Consequences.** The retention job empties every word of a custom order's conversation 90
days after delivery or cancellation, keeping who wrote when and how each reply read so a
message read again is still known, and asks the backup to rewrite
`conversations/<receipt>.jsonl` out of older snapshots as it does the deleted folders; the
newest snapshot then lacks that file until the next backup takes the emptied copy in. A
regular order's conversation is not cleared, as its follow-up's replies were not before. The
buyer simulator's workspace copy leaves `conversations/` out with the orders and follow-ups.
