# Customizable designs: draft design

Status: draft, agreed in a design session on 2026-12-01 and revised on
2026-12-02 after the first spike run ([spike report](spike-report.md)). Also on
2026-12-02, generation moved to a design agent run through T3 Code (spike 10,
*Design agent* below). Spikes
1 and 2 ran the same day on a real test order: the receipt carries the photo
URLs and the full address, and posting tracking works. No ADRs have been written yet; the decisions that
reverse existing ADRs are listed at the end.

## Goal

The shop sells shirts whose design is made for each buyer. A custom listing
defines a style through a prompt and a style reference image. The buyer uploads
a photo of their subject at checkout and may add text. The app generates
candidate designs with an AI image model. The seller picks one and sends it to
the buyer as a proof in Etsy Messages. After the buyer approves, the app
upscales and cleans up the design and creates the Printify order, which the
seller approves in Printify.

The pilot is two pet listings: one in a western style and one in a metal style.
Each listing carries a single style. A shop that wants five styles has five
listings, because the listing photos can then show exactly what the buyer gets
and each listing's SEO can target its own style niche.

## Flow

| Step | What happens | Who acts |
|---|---|---|
| Intake | Hourly receipt poll finds a paid order on a custom listing, downloads the uploaded photo and matches personalization answers to the listing's questions as they were at order time. Each upload slot is its own receipt variation (property 54) with a public JPEG URL on `i.etsystatic.com` that downloads without auth (spike 1) | App |
| Photo check | Checks resolution, runs a vision check (one subject, clearly visible) and crops the photo to the subject. A failure skips generation and prepares a "please send a clearer photo" message | App, then seller sends |
| Generate | A design agent run, started through T3 Code, generates the listing's candidate list (default one Nano Banana, one GPT Image) from the prompt, style reference, cropped photo and buyer text. It inspects each output and regenerates failures within the run's budget. The output is the printed design alone on a key-colour background | App, design agent |
| Review | Seller picks a candidate on the order page, or starts another agent run with notes. Only failed checks show, as a warning on that version: misspelled buyer text, any text when the buyer gave none, any word from the style reference | Seller |
| Proof | The app builds the proof: the low-resolution design image and a mockup of it on the shirt colour the buyer ordered, made by the existing mockup pipeline. The Chrome extension attaches both and fills the message on the Etsy conversation; the seller presses Send | Seller with extension |
| Reply | The extension captures the buyer's reply; the app classifies it as approve, changes or question | Extension, app |
| Revise | On changes, a design agent run edits the sent proof with the buyer's notes and queues it for review. Regenerating from scratch is also offered, and text fixes always regenerate or use a masked edit. The free revisions (a shop setting, 2 by default) are included, and the first change request past them is still made: its proof says it comes at no additional cost, but further revisions will cost extra. A later change request waits on the seller, who replies with the price and makes it once the buyer has paid (see *Revision limits*) | App, design agent, seller |
| Silence | The proof asks for a reply within the stated time (default 24 hours). When it passes, the app drafts a reminder. At the print-anyway time (default 48 hours) the latest proof counts as approved and goes to print, and the app drafts a printing notice. Both times are shop settings, and the listing description states the policy (see *Buyer messages*) | App, seller sends reminder and notice |
| Post-approval | Upscale, cutout and print-area gate run automatically, then the app uploads the print file to Printify and creates an on-hold order | App |
| Production | The seller approves the order in Printify, as for every other order | Seller |
| Ship | When a Printify shipment reaches Ready to ship, the hourly poll pushes its tracking to Etsy with `createReceiptShipment`, once per distinct tracking number | App |
| Close | Etsy shows pre-transit, in transit and delivered from the carrier and completes the order | Etsy |

Cancellation at any step is detected by the receipt poll: queued generations
stop, pending inbox tasks are dropped, and an on-hold Printify order is
cancelled through the API. An order already in production is flagged to the
seller.

## Order states

```
paid → photo_check ─┬→ needs_photo → (new photo captured) → photo_check → generating
                    └→ generating → awaiting_review → proof_ready → proof_sent
proof_sent ─┬→ approved → finishing → on_hold_in_printify → in_production → shipped → closed
            ├→ changes_requested → generating (edit) → awaiting_review
            ├→ extra_revision_requested (past the free revisions and the free extra one)
            │    → generating (edit), when the seller makes it
            ├→ question → awaiting_seller
            └→ silent (stated reply time) → reminder_sent → approved (print-anyway time, printing notice)
shipped → closed: delivered, or 60 days after the last shipment with no delivery reported
any state before in_production → cancelled
blocked (no provider can run the model, T3 Code is not running, a run failed or its
  question went unanswered for 4 hours) can follow any generating step
approved → blocked (print file) → approved (a supplied or agent-made file) or finishing (print anyway)
```

The new photo is captured by the Chrome extension from the buyer's messages: an order in
`needs_photo` takes it as its photo (the old one stays on its timeline) and checks it again.
A photo sent on any other order is only recorded on the timeline. A design run that stops to
ask and gets no answer in the order's T3 thread for 4 hours is stopped, and the order is blocked with
Retry; `t3` has no command to stop the thread itself. An approved order whose print file fails
its checks offers three ways on: supply a print file, have an agent make one from the approved
design, or print the failing file anyway after a confirm that names the failed checks. The
design the buyer approved never changes.

The order is durable app state, not in-memory: unlike today's jobs, an order
lives for days and must survive restarts of the port-8000 service.

### Revision limits

Agreed with the seller on 2026-12-03. `revisions_used` counts the revised proofs
sent, and a change request starts an edit on its own while that count is at most
the free revisions. So every free revision is made, and so is the first past
them, whose *Revised proof, first extra revision* message says it comes at no
additional cost, but further revisions will cost extra. With the default of 2,
revisions 1 to 3 are made on their own. From the next change request on
(revision 4 with the default), no edit starts: the order goes to
`extra_revision_requested`, shown as Extra revision requested in Needs you. Its
Next card offers **Reply with price**, which drafts the *Extra revision price*
message through the usual Etsy hand-off, and **Make it anyway**, which runs the
edit on the change notes the classify run kept for the request, the same notes an
automatic revision works from. Only an order classified before the notes were
kept falls back to the buyer's own words.

**Price and payment** (the seller's choice, 2026-12-03). The extra revision price
is USD 5.50 by default, set in US dollars and always quoted to the buyer in US
dollars ("$5.50"), whatever the shop's currency; cleared, the message says "a
small fee". The [pricing research](../../research/extra-revision-pricing-2026-12.md)
suggested NOK 79; the seller chose a lower, dollar price that reads the same to
every buyer. Each extra revision is paid by an Etsy custom order: the seller
creates one in the conversation (Etsy prices it in the shop's currency, about NOK
55, with free shipping), waits until the buyer has paid, then presses Make it
anyway. The Next card reminds the seller of these steps. A buyer who approves or
asks a question instead moves the order as from any proof.

Sent and captured messages are never modified: every step here, like every other,
appends to the order's log.

This replaced sending a third change request to Buyer asked a question
(`awaiting_seller`), which now holds only real questions. Making the first
extra revision for free keeps a buyer who is nearly happy from meeting a price
at the last step, and asking for payment after that stops a design being
revised without end. The rule is relative to the free-revisions setting, so a
shop that changes it keeps the same shape.

## Custom listing

Custom listings are T-shirts only for now: the draft goes into Etsy's T-shirts
category with its letter size scale, so a listing on any other garment profile is
a deploy-blocking issue and plan refuses it. Other products Printify prints are
tracked in issue #303.

A new listing kind extends `listing.yaml` with a `custom` block. Everything
about the style lives on the listing so a new style is a new listing, not new
code.

| Field | Purpose |
|---|---|
| `brief` | The style brief: how the style looks, using `{subject}` and the other question variables. It also sets the style's colour policy, such as whether the metal style keeps the pet's real coat colours. Rules every design needs live in the design skill |
| `style_reference` | Path to the reference image that fixes the format and look. It must contain no lettering: the models copy reference text onto designs, so lettering style is described in the brief instead |
| `questions` | Etsy personalization questions (up to five, one upload), each with the variable it fills, written with `updateListingPersonalization`. A single photo uses `unlabeled_upload`, because `labeled_upload` needs at least two slots |
| `proofs` | One entry per proof each order gets, each with its model; default one Nano Banana 2.1 and one GPT Image 2. The same model may appear twice |
| `proof_mockup` | The default mockup template and position for proofs; an order can override it |
Blueprint, print provider, print area, sizes and colours come from the
listing's garment profile, exactly as for stock listings: a new profile takes
the shop's `printify.preferred_print_provider` (Monster Digital today), and a
listing can point at another profile. Nothing about the provider is specific to
custom listings. Price stays as it is for stock listings. The buyer picks
the shirt colour as a normal variation. The colour never enters the generation
prompt: in the spike, "printed on a black shirt" made GPT return a solid black
canvas. One print works on every shirt colour when the style has its own
outline or ground, and the colour is used only for the proof mockup.

**No Printify sync.** The engine creates the Etsy listing directly with
`createDraftListing`, sets size × colour inventory priced from Printify catalog
costs with `updateListingInventory`, writes the personalization questions, and
sets the production partner. It reuses the SEO, mockup and media stages. A
synced listing was rejected because Printify's API cannot change the art on an
imported order. Customily uses the same non-synced pattern on Etsy, and a draft
built this way matches an active synced listing field for field apart from
state and personalization.

The listing build depends on details the spike found:

- **Production partner** is the garment profile's print provider, not
  Printify. The engine looks up the shop's production partner with that
  provider's name. The API can read partners but not create them, so a provider
  with no partner yet makes the stage refuse until the seller adds one in Shop
  Manager. An unknown partner id is accepted
  silently and leaves none, so every write is read back.
- **Processing profile.** Custom listings need their own 3 to 7 business day
  profile, created once with `shops_w` before the first custom listing.
- Physical listings require `shipping_profile_id` and `readiness_state_id`.
  Price is a float in shop currency. Inventory needs `property_name` on every
  value, `readiness_state_id` on every offering, and price declared on both
  properties or neither. Colour uses a custom property so it can hold garment
  names, and size the custom "Clothing sizes" property, as the shop's Printify
  listings do. The garment's attributes (material, sleeve length, neckline) are
  set as Printify sets them.
- Personalization question ids change on every write, which is why intake
  matches answers to the questions as they were at order time.
- Etsy's capital-letters filter rejects question instructions such as
  "JPG, PNG or HEIC".
- The shipping profile is USA-only with a US origin, and the print provider has
  to match it.

Listing photos come from running the listing's own template on three to five
sample pet photos, mocked up with the existing templates. This doubles as the
template's quality test. The seller supplies info cards such as "how it works".

Processing time is 3 to 7 business days, which fits a 24-hour reply time with 48 hours before printing anyway, two
revisions and Printify production.

## Generation

The model generates the printed design and nothing else: no shirt, model or
scene. The design sits on a flat magenta key colour (#FF00FF), stated at the
start and end of the prompt, because GPT ignores a key colour mentioned once.
Magenta beats green because the cutout works pixel by pixel and a green key
would cut holes in green eyes. GPT Image 2 can return a transparent background,
but only at 1K, so 2K generation keeps the key colour.

The two default candidates complement each other: GPT Image 2 keeps the pet's
likeness better (ear shape, brindle, merle, eye colour), and Nano Banana 2.1
follows the reference style more closely, especially for metal. A two-candidate
order costs about $0.08 and takes about 70 seconds. Both outputs are about 2K,
so the approved design is upscaled.

The print-area gate needs a tolerance for engraving styles, whose fine hatching
reads as 1 to 2 percent semi-transparent after resizing without being a bad
cutout.

## Design agent

Generation, inspection and retries run as one agent session, not a fixed
pipeline. An agent handles the odd cases a pipeline needs new code for (two
pets, an unusual request, a crop that needs judgement). It also catches by
looking the failures fixed checks missed: Nano Banana pasting a faded strip of
the reference along the bottom, and edits that stretch the image.

**Started through T3 Code.** Each order has one T3 thread for all its agent
work (photo check, generate, edit, print file, reading replies), and each
custom listing one for its samples (revised 2026-12-04; spike 10 started a
thread per run). The first job starts the thread with the `t3` CLI that ships
with T3 Code; every later job is sent into it as its next turn:

```
t3 thread start <project> - --title <owner> --provider <id> --model <slug> \
  --option <id=value> --json < brief.txt
t3 thread send <thread> - --json < brief.txt
```

A busy thread queues the job; nothing is interrupted. Each job is one turn,
which the agent ends with `etsy-listings design finish <run>`, carrying the
summary, the spend and, for the photo check and a reply, what the app applies.
It may instead finish with a question for the seller (`--asking`), and the
seller's answer in the thread continues the same run. A turn that goes idle
without `finish` leaves the run open, since the agent may be waiting on a render
and carry on when it is done; the run notes it, and its time limit still applies.
The server runs as the same Windows user as T3,
so it needs no extra auth. The run's provider and model come from workspace
settings, so a different model is a settings change. The brief is short: the
order id and the job (`generate`, `edit with notes`, `generate new`). The rest
comes from the `custom-order-design` skill and the order's folder, which the
skill reads again at the start of every turn.

**One skill, two modes.** The app runs the `custom-order-design` skill headless
for every job. The seller opens the order's thread from the order page and
talks to the same agent there: when they ask for a change, the agent opens a
seller session (`etsy-listings design session`), a run that lasts until the
app's next job, the buyer's approval or an hour without changes, with the shop's
per-run spend cap. That is the "work on this with an agent" route for anything
the UI doesn't cover; it needs no separate feature.

**What the agent can do.** It works only through the app's own commands, the
same ones the order page uses:

| Command | Does |
|---|---|
| Generate, edit | Calls the provider router below with a model the listing allows |
| Check | Runs the mechanical checks: magenta left, print-area fit, resolution |
| Add version | Saves an image to the order with the model, notes and the agent's verdict |
| Log step | Adds a line to the order timeline |

Limits live in those commands, not in the prompt. Each run has a cap on
generations and cost, and only the listing's models are allowed. No command
sends on Etsy or touches Printify. The agent's only output is new versions.
Sending, revision counting and every status change stay with the app and the
seller.

**What the agent inspects.** It checks each output for misspelled buyer text,
text when none was asked for, lettering copied from the style reference,
likeness to the photo (markings, eye colour), a reference strip pasted into the
canvas, and stretching. A failure is regenerated within the budget. If it still
fails, the version is saved with a warning.

**Output.** The run ends with `design finish` and its summary. The app trusts
the versions the add-version command saved, not the chat, and logs the summary
to the timeline. A sample's new proof replaces its proof from the same model
under the same id; an order's versions keep adding.

**When T3 isn't available.** If T3 isn't running, `t3` fails within a second
with exit 1. The order goes to *blocked* with "Start T3 Code" and retries on
the next hourly poll. The seller can install T3 as a background service
(`t3 service install`) so runs don't depend on the desktop app being open.

**Runtime mode.** A run inherits its T3 project's runtime mode, and `thread
start` has no flag to change it. Design runs therefore use a dedicated T3
project rooted at the workspace, so the run starts there and paths resolve,
with the most restricted default that still runs unattended. *Approval
required* would stop every run at exit 2.

**The CLI adapters stay for now.** The `claude`, `codex` and `grok` adapters in
`src/etsy_listings/core/ai/` keep serving AI SEO and other one-shot calls. If
design runs through T3 work well, a T3 provider behind `AiProvider` replaces
them, and the app has a single agent integration.

## Generation providers

Kie.ai and Kittl both run the same models (Nano Banana 2.1, GPT Image 2,
Seedream and others), and the spike got a near-identical Nano Banana image from
each. Each candidate slot names a model; the design skill sends it to the
providers in the seller's order (Admin → Custom designs → Design agent → Order),
moving to the next only when one is out of credits. When none can run it, the
order shows *blocked* rather than silently swapping to a different model,
because a different model changes the style the buyer saw on the listing. Cost
is recorded when a job completes, because failed jobs cost nothing on either
provider.

**Kittl is first by default** (the seller's decision, 2026-12-03). The seller
pays a fixed price for Kittl's AI credits, so they are used before Kie's
pay-as-you-go ones. Kittl is reached through the Kittl MCP connector the design
agent already has (ADR-0065). Kittl spends a daily 200-credit bucket before the
monthly pool, about 10 Nano Banana 2K images a day.

**The seller keeps a Kittl reserve.** They also use Kittl by hand, so before a
run's first generation the skill reads Kittl's balance and puts Kie first when
the monthly credits left, divided by the days until the pool renews (a part day
counts as a day), come to fewer than *Keep N a day for using Kittl yourself*: 10
by default, 0 to turn the check off. The reserve applies only while Kittl comes
before Kie. When the balance can't be read (an MCP error, or Kittl
disconnected), Kie goes first. When Kie is out of credits, Kittl still runs. The
app can't read Kittl itself, so each run records the balances it saw, and the
Design agent tab shows the newest as "seen in the last run".

**Buyer photos go to Kittl** (the seller's decision, 2026-12-03). With Kittl
first, every generation uploads the buyer's photo crop through Kittl's upload
tool, and Kittl keeps uploads and results on public, unlisted URLs that need no
login. The seller accepted this in exchange for spending the credits they
already pay for. Photos always go through the upload tool, because Kittl cannot
fetch some public URLs. Nothing is published to the Kittl community, which would
hand the image's rights to Kittl.

**Kie** is called over its REST API with an API key by the skill's helper,
which also keeps every run's budget ledger, Kittl generations included.

Upscaling uses the same routing (Kittl upscale, free, or Kie Topaz/Recraft).
Kittl's upscale returns a JPEG, so the cutout always runs after the upscale.

## Proofs and the Chrome extension

Etsy offers no sanctioned way to send or read messages automatically. The v3
API has no conversation endpoints or scopes (Etsy staff confirmed this in July
2026), no webhook carries messages, and the notification emails contain only
"X sent you a message" with a link, not the text. `buyer_email` is null unless
Etsy grants access case by case, and taking communication off Etsy is a grey
area under the off-platform policy, so proofs stay in Etsy Messages, which is
also the record Etsy uses in disputes.

The app ships its own Chrome extension that talks to the app through its
service worker; a content script calling `localhost` directly runs into CORS
and Local Network Access.

- **Assist mode.** On an Etsy conversation page, a chip and a tray in the reply
  box show the order's state, joined through the sidebar's link to the receipt
  id. *Insert proof* sets the proof images on the reply box's file input and
  fills the message text; the seller presses Send. The tray shows the filled
  message before *Insert*, so the seller reads it before it lands in the reply box. Etsy uploads an attachment as soon as it is
  attached, before Send. Opening the page captures the buyer's latest messages
  and posts them to the app, deduplicated by message id.
- **Hourly refresh.** If no Etsy tab has been opened in the last hour, the
  extension opens the Etsy inbox in a background tab. The inbox shows no order
  numbers, so it opens each unread conversation to find its order, captures new
  buyer messages from custom orders, and then marks the conversation unread
  again from the inbox (ticking each row and pressing Etsy's bulk *Mark Unread*
  button), so the seller's inbox looks untouched. When Chrome is closed, updates wait.

Sending always stays a seller click. Background capture reads pages the seller
is signed in to, which is closer to a seller tool than to an unattended bot;
fully automatic sending was rejected because a ban would be hard to undo. An
extension beat Claude in Chrome because it is deterministic and costs no agent
tokens. The cost is fragile selectors: message rows carry no `data-*`
attributes, and capture relies on English screen-reader labels and a CSS class.
The seller's Etsy stays in English, and the app raises an alert when a capture
returns zero messages or the inbox shows no conversations, so a markup change
cannot break capture silently.

## Buyer messages

Each custom listing chooses the text of every message the app drafts for its
orders, on its **Buyer messages** tab. A message takes its text from a
`common-copy/` file, which other listings may share, or from text written for
this listing alone. A message the listing doesn't choose uses the shop default:
`common-copy/buyer_messages/default-<kind>.md`. A new custom listing chooses
none, so it starts on the shop defaults.

The text belongs to the listing because a message may name what the design
needs: the pet, or the answer to one of the listing's buyer questions. Shop-wide
messages read too blunt for that (seller, 2026-12-03). The policy the messages
state (free revisions, reply time, the extra revision price) stays shop-wide.

| Message | Drafted when | The shop default says |
|---|---|---|
| Proof | The seller sends the first proof | Here is the design and how it looks on the shirt; reply "approved" or say what to change; free revisions left; please reply within the stated time |
| Revised proof | The seller sends a revision | What changed; revisions left; please reply within the stated time |
| Revised proof, first extra revision | The seller sends the first revision past the free ones | What changed; this one comes at no additional cost, but further revisions will cost extra; please reply within the stated time |
| Extra revision price | A later change request reaches the seller (Reply with price) | Another revision is $5.50; the seller will send a custom order on Etsy to pay for it and starts on the change as soon as it's paid |
| Photo request | The photo check fails | Why the photo didn't work and what a good photo looks like |
| Reminder | The stated reply time passes with no reply | A nudge; still time to ask for changes; the design prints as shown if there is no reply |
| Printing notice | The print-anyway time passes and the proof goes to print | No reply came, so the design is printing as shown |

A reply to a buyer's question has no template; the seller writes it on Etsy.

**Placeholders.** `{buyer_first_name}`, `{subject_name}` (the pet's name when
the buyer gave one), `{product}`, `{colour}`, `{size}`, `{revisions_left}`,
`{reply_within}`, `{shop_name}`, `{photo_problem}` for the photo request (a
sentence from the photo check, such as "half of Maple's face is in shadow"), and
`{extra_revision_price}`: the *Extra revision price* setting, always in US
dollars ("$5.50"), or "a small fee" when it is cleared. The
listing's text and choice questions are placeholders too, each named by what it
fills (`{name}`, `{badge_colour}`) and filled from the buyer's answer; a photo
question is not. A line whose placeholder is empty is dropped, the same rule as
`{name}` in the style brief, so a message never reads "Hi , here is the proof".
A placeholder the listing doesn't have is refused: the app drafts nothing
rather than send it.

**Reply time.** Two shop settings, with defaults:

| Setting | Default | Shown to the buyer |
|---|---|---|
| Ask buyers to reply within | 24 hours | Yes, in the proof and revised proof: "please reply within 24 hours" |
| Print anyway after | 48 hours | No. It is the real deadline, and it can't be shorter than the stated time |

The gap gives the buyer slack without saying so: the reminder at 24 hours can
honestly say there is still time, and a proof sent in the evening survives a
night. Each proof or revision starts the clock again. Messages state the time
in hours, not as a clock time, because Etsy doesn't give the buyer's time zone.

**Filling and editing.** The app fills the text; no AI rewrites buyer
messages. The extension panel shows the filled message before *Insert*, and the
seller can still edit it in Etsy's reply box before pressing Send. The order
page doesn't preview it. The listing's Buyer messages tab shows each message
with clickable placeholder chips, a preview filled from the listing's samples
as orders. The shop defaults are read-only there: advanced sellers edit them in
the workspace, and *Edit for this listing only* copies a default's text into the
listing. Editing another file other listings use says how many, with the same
*Edit for this listing only*.

## Fulfilment

On approval the app uploads the final print file to Printify (`/v1/uploads`)
and creates an order with the garment profile's blueprint and print provider,
the variant, the uploaded image in `print_areas`, `external_id` set to the Etsy
receipt id, and the shipping address from the receipt. Uploading first matters
because Printify downloads the image during the create call and fails the order
if it cannot. The app does not call `send_to_production`: the order waits on
hold, and the seller approves it in Printify, matching how stock orders work.
Order submission must stay Manual in the store's order settings, because
Printify's auto-approval also sends API orders to production and no API reads
the setting. Shipping cost comes from the order's `total_shipping`.

Orders go to the existing Etsy-connected Printify shop. The spike order there
showed no sync errors and stayed on hold, so a separate shop is not needed for
the orders themselves. Two things remain:

- **Auto-created products.** Each API order creates an unpublished product in
  the shop, one click from going onto Etsy. The app deletes it once the order's
  return window has passed. The scheduled recheck on 2026-12-03 tests whether
  deleting the product affects the order; if it does, custom orders move to a
  separate API shop instead.
- **Printify Choice.** The shop has the upgrade to Printify Choice switched on,
  and older orders went to a different provider than the product named. Custom
  orders must print with the garment profile's provider, so the order names it
  explicitly and the next test order checks that Printify Choice does not
  reroute an API order that names its provider.

## Etsy order lifecycle

Etsy has no production state. A synced Printify order stays open on Etsy until
Printify reaches Ready to ship and adds tracking, which completes the order,
emails the buyer and shows pre-transit; Etsy derives in transit and delivered
from the carrier. "In production" is a Printify dashboard status, and Etsy's
own progress steps have no API.

The app does the same with the only two receipt writes the public API offers:
it calls `createReceiptShipment` when a Printify shipment reaches Ready to ship,
so ship dates match synced orders. Printify reports one shipment per line item,
repeating the tracking number, so the app pushes each distinct tracking number
once; each call emails the buyer. Printify carrier codes map to carrier names
Etsy recognises (UPS Mail Innovations to UPS); sending `other` would lose the
carrier states. A "your design is printing" update, if wanted, is an Etsy
message.

## Polling

The server polls Etsy receipts and Printify orders every hour. Webhooks were
rejected because they need a public HTTPS endpoint on the seller's Windows
machine, and a minutes-level lag does not matter on a multi-day turnaround.
Today only the backup coordinator runs on a timer (its own 5-minute loop), so this adds a scheduler for the order jobs.

## Data retention

Buyer photos, candidates and proofs are deleted 90 days after delivery, which
covers the return and case window. An order whose delivery is never reported
closes 60 days after its last shipment, and its 90 days start there. A cancelled
order never delivers, so its 90 days start at cancellation (agreed 2026-12-03):
nothing is printed or shipped, but the buyer may still open a case about the
cancellation, and the same window covers it. Approved print files are kept for reprints.
Buyer photos are never used in listing images without asking the buyer.

## Policy notes

Etsy requires the description to say AI was used, and allows AI art the seller
prompted. Custom orders can be marked non-returnable; for EU buyers the
description must say why the right of withdrawal does not apply.

## Open questions

| Question | Settled by |
|---|---|
| How long do the uploaded photo URLs stay downloadable? | Recheck of test receipt 4259189703, 2026-12-03 |
| Does Etsy shrink a full-size phone photo, and does a required two-slot upload force both photos? | First real order |
| Can the auto-created Printify product be deleted without affecting its order? | Scheduled recheck, 2026-12-03 |
| Does Printify Choice leave an API order on the provider it names? | Next test order |
| Does the extension's *Mark unread* restore work, and does a hidden background tab render? | Loading the extension |
| How long does an unused Kittl refresh token last? | Rechecks on 2026-12-03, 12-05 and 12-09 |
| Which T3 runtime mode runs a design agent unattended without full access? | Follow-up to spike 10 |
| How long does a design run take, how much quota does a busy week use, and how often does the seller override the agent's pick? | Headless runs on the spike 7 photos |
| Do several design runs at once work, and does the `t3 thread start` output stay stable across nightly T3 updates? | Follow-up to spike 10 |
| Are 24 hours (stated) and 48 hours (print anyway) the right reply-time defaults? | First real orders |

## Changes to existing decisions

These need ADRs once the spikes land.

| Existing decision | Change |
|---|---|
| ADR-0001, Printify creates Etsy listings | Custom listings are created by the app directly and fulfilled by API orders |
| ADR-0026, minimal OAuth scopes | Add `transactions_r` and `transactions_w` to `oauth.SCOPES`. The app accepts a token with extra scopes, so this costs each seller one new sign-in; the live workspace was signed in with them on 2026-12-02 |
| ADR-0021, one writer per remote field | The app owns every field of a custom listing, including personalization |
| AGENTS.md scope, "from a file to a reviewable Etsy draft" | Order handling enters scope |
| AI calls go through per-provider CLI adapters (`core/ai/claude.py`, `codex.py`, `grok.py`) | Design generation runs as an agent session through T3 Code. The adapters stay until the T3 path is proven, then a T3 provider replaces them |

New decisions to record: the Chrome extension and its automation limits, the
durable order store and scheduler, Kittl access as an MCP client with rotating
tokens, and agent-orchestrated generation through T3 Code.
