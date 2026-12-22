# Etsy listing automation

This tool turns a print-on-demand design into a reviewable Etsy draft by way of
Printify. These are the terms the code and its reviews use for the seller's
workspace.

## Language

**Listing**:
One product for sale. Its identity is its directory name under `listings/`.
_Avoid_: product (Printify's word for the remote copy), item

**Listing document**:
A listing's `listing.yaml`, as written. It is edited only by reading it,
changing it and writing it back, all under the listing's lock.
_Avoid_: listing config, listing file

**Settled**:
What a save reports when the editor has stopped writing: no write is out, and
either the file holds every edit made before it was asked or an edit is still
held, with the reason. An edit is held until it is written, and is only ever
sent again by the next edit or flush.
_Avoid_: flushed, done (neither says whether the file holds the edit)

**Template position**:
A listing's own position for artwork on one mockup template, or one placement
within a template showing several garments. It changes the mockup only.
_Avoid_: print placement, template calibration, per-colour position

**Gallery entry**:
One image or video in a listing's ordered `media`. Each mockup entry has a stable
id, its own sample choice and its own layers; two entries may show the same template and colour.
A bare file entry keeps its path as its identity.
_Avoid_: scene (several entries can share one rendered scene)

**Canvas image**:
A gallery entry drawn only by its layers on a blank white 2048 square
(`{id: canvas, canvas: square}`). It has no template, colour or sample, so
unticking a colour never removes it; its layers name any proofs it shows.
_Avoid_: blank mockup, free image

**Template state**:
What a mockup template's saved files amount to: absent (no `template.yaml` yet),
unreadable (one that will not load), needs repair (a calibration transaction
stands in the way) or loaded.
_Avoid_: calibration status, which the rail derives from a loaded config

**Graphic component**:
A shared layer composition with declared variables and a canvas size. An image
holds a copy that follows the component and supplies its own variable values.
Detaching a copy replaces it with grouped elements showing the same values.
_Avoid_: preset, instance

**Listing field**:
A named, typed value that a listing's images can reference. A field can itself
refer to listing data or another field; cycles and missing values are issues.
_Avoid_: component variable (which belongs to a graphic component)

**Label**:
Free-form text a seller tags a mockup template with, for finding it, such as
`shot:flat lay`. The text before a colon is its group. A label exists only while
a template holds it, and it never changes a render.
_Avoid_: tag, category

**Listing artifacts**:
Everything in the workspace keyed by a listing's name: its directory, render
cache, previews, market snapshot and cached proposal. They are moved and
removed together.
_Avoid_: listing files, caches (which names only some of them)

**Free name**:
A listing name that no directory under `listings/` holds. A directory holding
only a lockfile is not a listing, but its name is not free.
_Avoid_: available name, unused name

**Backup storage folder**:
The local restic repository the app backs the workspace up into, named by
`backup.repository`. The app never creates one by itself: one that is missing
stops backups until the seller creates or connects one.
_Avoid_: backup folder, repository (restic's word, and the code's)

**Provisioning**:
Giving the backup storage folder its repository, new or copied from a
destination, then saving the `backup:` block that names it. Set-up, Create,
Connect and `backup init` all provision the same way, and a provisioning that
is refused or fails leaves the workspace as it was.
_Avoid_: initialising (restic's `init` is only one way), adopting

**Destination**:
A folder the backup storage folder is copied to one way after each backup, such
as a folder in iCloud Drive. Each is a complete restic repository by itself.
The app creates one only at set-up or when Setup adds it. A destination the app
cannot reach is skipped and caught up later.
_Avoid_: mirror, sync target, remote

**Configured backup**:
The `backup:` block resolved on this machine for one backup operation: the
workspace, the backup storage folder, the destinations, the password and the
restic binary. It is resolved once per operation, and it is refused if any two
of those folders overlap. It decides which folders may be a new backup storage
folder or a restore target. It runs nothing itself.
_Avoid_: backup config, backup settings (the `backup:` block as written)

**Workspace ID**:
A random UUID in `backup.workspace_id` that names one workspace across
machines, hosts and folders. Every snapshot is tagged with it, and the
retention keeps and groups this workspace's snapshots by it alone. Set-up
writes it once, taking the one its repository's snapshots already carry when
there is exactly one; it travels with `settings.yaml`, so a restored workspace
keeps it, and it is never changed. The seller never edits it.
_Avoid_: host, machine ID, repository ID (restic's id for the repository)

**Restore target**:
The new or empty folder a snapshot is restored into, never the live workspace,
the backup storage folder, a destination or a folder inside one. It is checked
when the restore is asked for and again just before restic writes, against the
settings as they read then. Files already in it are never overwritten.
_Avoid_: restore destination (a destination is where backups are copied)

**Set-aside folder**:
The new folder beside a destination that a repair moves its changed and
unexpected files into: `<destination>-set-aside-<date>`, then `-2`, `-3`... when
that name is taken. The server names it, before the repair as well as after.
_Avoid_: quarantine, backup of the backup

**Stale**:
A revision-checked write refused because the file changed since the page read
it. Nothing was written; the page reloads before trying again. Every other
refusal is **refused**, with the server's reason and the fields it names.
_Avoid_: conflict (the server's word for a folder that holds files)

**Custom listing**:
A listing with `kind: custom`: each buyer answers its questions, usually with a
photo, and gets a design made for them in the listing's style. Its `custom:`
block holds the style brief, the style reference, the questions, the proofs
each order gets and the proof mockup. Every other listing is a stock listing.
_Avoid_: personalised listing (Etsy's personalization is only the questions),
template listing

**Etsy settings**:
The shop resources a listing names rather than numbers: its shipping profile,
return policy, production partner, shop section and, for a custom listing, the
processing profile. Deploy resolves them to the shop's ids in one place, and a
name the shop lacks refuses the stage with the same reason whichever stage
asked.
_Avoid_: shop catalog (the cached lookups behind it), listing defaults (only
the `shop.yaml` half)

**Garment shape**:
What a garment is on Etsy when a custom listing sells it: its category, its
size and colour variation properties, its attributes, its SKU and its stock
per cell. Only garments with a shape can be custom listings; T-shirts are the
only one so far.
_Avoid_: product type, garment type, garment profile (which holds the Printify half)

**Listing cell**:
One colour × size a listing sells: its Printify variant, the colour's Printify
name, the size and the price. Etsy shows the cell under that Printify colour
name, and a receipt reads the same name back, so the cell a buyer chose is
found again by name.
_Avoid_: variant (Printify's word for the blank alone), offering (Etsy's word
for the priced row)

**App record**:
Something the app keeps about the shop that losing would lose work, a state the seller relies
on, or an id other work names: an order, a conversation, a confirmed batch, an AI proposal. Kept in the
workspace's `.state/` and backed up. Anything the app can make again for time or credits is
cache instead, kept in `.cache/` and safe to wipe.
_Avoid_: cache record, cached batch

**Order**:
One paid Etsy receipt, stock or custom, kept as `.state/orders/<receipt_id>/` in the workspace.
The receipt's own facts (buyer, items, ship-by, parcels, Printify order, shipped,
delivered and cancelled) belong to the order, which also holds its **follow-up** and, for
a custom listing, its **custom order**. One order per receipt, whatever it sells.
_Avoid_: receipt (Etsy's record, which the order is made from), sale, follow-up record

**Custom order**:
The design part of an order with an item from a custom listing: the buyer's answers,
the versions, proofs and revisions, and a status that changes only through the app's
transition table. A receipt with no custom item is a regular order and has none.
_Avoid_: job, request, ticket

**Order log**:
An order's `events.jsonl`: what happened to the order itself, oldest first, one typed
event a line (ordered, shipped, delivered, reviewed, cancelled, a status change, a design
run's step and the versions it saved, a warning, the app's note). It is only appended to;
a correction is a new event. What the buyer and the seller said, and how each message
read, is the receipt's **conversation**, not the log; the order page's timeline is the
two merged.
_Avoid_: history, activity, events (the code's word for the lines)

**Version**:
One design image a design run added to a custom order, with the model that made
it, the agent's verdict and any warning. A version is never changed; an edit
adds a new one.
_Avoid_: candidate (the old name), draft, option

**Proof**:
What the buyer is sent to approve: a version and a mockup of it on the colour
they ordered. A listing's `proofs` rows say how many versions, and from which
models, each order starts with.
_Avoid_: preview, mockup (only half of a proof)

**Preferred proof**:
The one of a custom listing sample's proofs the seller chose, else its first.
It is the only one the listing's mockups and the image editor print.
_Avoid_: selected proof, chosen proof (a gallery image chooses a sample)

**Design run**:
One piece of design-skill work on one order or listing, in that owner's agent
thread: checking the photo, generating, editing, making samples or a print file (one turn the app sends, which the agent ends with
`design finish`), or a seller session the agent opens when the seller asks for
changes in the thread. It adds versions and log lines through the app and reports what it
did. The app moves the order: its first version puts the order up for review, and its end,
its photo check or a photo the seller accepts in a session moves it on.
_Avoid_: generation (one model call within a run), job (a timed job), session
(only the seller-opened kind)

**Agent thread**:
The one T3 Code thread an order, or a custom listing's samples, has for all its
agent work: its design runs, the turns that read a buyer's reply and the turns that
place a seller message the classifier couldn't. Started by the first, which every later
turn is sent into. The order page and the samples panel link to it.
_Avoid_: session (a run), conversation (the buyer's Etsy messages)

**Conversation**:
One receipt's Etsy messages as the app knows them, custom or regular, kept as
`.state/conversations/<receipt>.jsonl`: each message once by Etsy's id, each send the app
recorded (the message it drafted, and whether the extension saw it go or the seller
marked it sent), and each **reading** of a reply. It is only appended to, except that
the retention job empties its words. The custom order and the follow-up point into it
by message id; neither keeps the words.
_Avoid_: thread (the agent's), inbox, messages (the code's word for one entry kind)

**Reading**:
How a buyer's reply reads, in the vocabulary of the order's **phase**. Before shipping,
the custom order's: approval, changes requested, question, or a note needing no reply;
applying it is what moves the order on. After, the follow-up's, for a reply to the
check-in: happy, unhappy, question or unclear; only happy asks for a review. A turn in the
order's **agent thread** gives the first in either phase; after three unanswered turns the
seller is asked, and the seller's *Not right?* gives a new one. Either is an entry in the
**conversation** naming the messages it reads, and the latest in a vocabulary is how the
reply reads now.
_Avoid_: classification (the custom vocabulary's field, not the concept), verdict (a
version's check)

**Message kind**:
What a message the seller sent was: one of the drafts the order could send then (a proof,
a reminder, the shipped note, the check-in, the review request and the others) or the
seller's own words. One classifier gives it, whether the extension reported the send or
the app found the message in the conversation: the draft the seller inserted, else the
draft the words match best. A message it can't place goes to a turn in the order's
**agent thread**, then to the seller as *What was this message?*. The kind is what moves
the order.
_Avoid_: type, recognised message, tag (the timeline's label for it)

**Follow-up**:
An order's after-shipping messages, stock or custom: the shipped note, the delivered
check-in and the review request. It is part of the **order**: whether each message was sent
or skipped, the review, and which messages of the **conversation** are replies to the
check-in, with the turns sent to read them. Their words and readings are the
conversation's. Only one message is due at a time. It goes when the seller sends it on Etsy,
or approves it in the app and the extension sends it (ADR-0079); nothing goes without one or
the other. A regular order is listed by its follow-up on the Orders page; a custom order is,
once it ships.
_Avoid_: aftercare, campaign, automation (nothing sends without the seller)

**Send run**:
The extension's one way of sending a message the seller approved, on whichever Etsy page it
goes from (the conversation, the order's ship-by dialog or the order drawer's *Message
buyer*): it checks the page names the order, notes the press against the claim, presses
Etsy's button once and waits for Etsy's answer. A claim pressed before is never pressed
again; a page that can't show whether it went reports it as *maybe sent*.
_Avoid_: send flow (the seller's own *Insert proof* in the panel), retry

**Shop** (in the extension):
An app and the Etsy pages the extension acts on for it, always together, with its own
running send: the seller's app with etsy.com, or a buyer simulator's app with its own
Etsy-shaped pages. The app says which it is; one that doesn't has no shop, and nothing is
sent for it. Everywhere else the shop is the seller's Etsy shop, which the first of these
stands for.
_Avoid_: simulator or null, Etsy URL (half of a shop)

**Phase**:
Which part of an order the app shows it by and reads the buyer's reply for: `custom`
while its custom order hasn't shipped, `follow_ups` once the custom order, if any, is
shipped or closed. A regular order is always in its follow-ups phase. The
conversation keeps every message in either phase.
_Avoid_: stage (the order page's stepper), mode

**Revision**:
A new proof made after the buyer asked for changes. The shop includes a set
number free (`custom_designs.free_revisions`); the seller decides about more.
_Avoid_: retry, redo (a retry within a run is not a revision)
