# Customizable designs: spike report

Spikes ran on 2026-12-01 and 2026-12-02 against the real shop, under the
seller's approval. Each section says what was learned and how it changes the
[draft design](design.md). Raw notes, scripts and logs were kept in the
session scratch folder and are not part of the repo.

## Summary

| # | Spike | Result | Design impact |
|---|---|---|---|
| 1, 2 | Photo upload on a receipt; `createReceiptShipment` | Real test order on 2026-12-02: photo URLs and the full address come back; tracking posts with 200 | Intake downloads public JPEG URLs, no HEIC handling; Ship step confirmed |
| 3, 4 | Printify API order on hold | Works in the existing Etsy-connected shop; stays on hold | Each API order adds a Printify product; dedupe shipments |
| 5 | Kittl as an MCP client | Works: consent, token, tools and balance from a plain client | Rotating refresh tokens; daily token cap; public CDN URLs; JPEG upscale |
| 6 | Chrome extension on Etsy Messages | Attach and fill work; extension built, not loaded | Background capture marks threads read |
| 7 | Generation quality | Both styles work; NB and GPT complement each other | References without lettering; crop photos; no colour in prompt |
| 8 | Custom listing through the Etsy API | Full draft built on the real shop | Partner is the print provider; new processing profile |
| 9 | Etsy order lifecycle | Etsy has no production state; tracking drives everything | Push tracking at Ready to ship with real carrier names |

The core of the design holds: non-synced listings, API orders held for the
seller's approval in Printify, AI generation through Kie with Kittl as
fallback, and seller-sent proofs. What changes is mostly detail, plus three
decisions for the seller listed at the end.

## Spikes 1 and 2: receipt data and tracking

Run on 2026-12-02 with a real purchase. Draft listing 4630158848 was set to
5 NOK and quantity 1, published, and bought from a separate buyer account with
a JPEG in the *Main photo* slot, a PNG in *Extra angle* and a name in the text
question (receipt 4259189703).

**Scopes.** The live workspace was signed in again with the app's four scopes
plus `transactions_r` and `transactions_w`, and the app kept working. The
earlier belief that `credentials.py` demands an exact scope match was wrong: a
mismatch only prints a note after sign-in. No separate workspace is needed.

**Photo uploads.** Each upload slot is its own `transactions[].variations`
entry with `property_id` 54, the photo question's `question_id`, the slot label
as `formatted_name` ("Main photo", "Extra angle"), `mime_type` `image/jpeg`,
and a `formatted_value` URL on `i.etsystatic.com`
(`/ipf/…/ipf_fullxfull.<id>.jpg?version=0`). The text answer arrives the same
way, with its own `question_id` and the text as `formatted_value`.

- The URLs download with no OAuth and no API key; an authorised request returns
  the same bytes. Cache headers allow 300 seconds, which says nothing yet about
  how long the URL itself lives.
- Etsy re-encodes every upload as JPEG: the PNG came back as JPEG at the same
  640 × 480. The 640 px test photos kept their size; larger photos are untested.
- Etsy's upload control rejects HEIC, so the photo check never sees one.

**Address.** The receipt carries `name`, `first_line`, `second_line`, `city`,
`state`, `zip`, `country_iso` and `formatted_address`, on this order and on all
five earlier orders. `buyer_email` is always null.

**Tracking.** `createReceiptShipment` with carrier `other` returned 200. The
receipt moved from *Paid* to *Completed*, `is_shipped` became true and the
shipment shows carrier `other` with the tracking code. Etsy emailed the buyer.
Before the purchase, the same call on a receipt outside the shop returned 404
"Could not find a Shop Receipt", not the partner-program 403.

**Printify.** The order did not appear in Printify's order list, as expected for
a listing without a Printify product.

**Listing.** Etsy deactivated the listing itself once it sold (quantity 0). The seller refunded the order the same day.

## Spikes 3 and 4: Printify API orders

An API order (blueprint 706, provider 29, S / White) was created in the
existing Etsy-connected shop with no errors and moved from `pending` to
`on-hold` within 90 seconds. Order approval was already Manual and was left
unchanged. Printify's docs say auto-approval also sends API orders to
production, so Manual is a hard requirement, and no API reads the setting. The
order (`6b0f4ef6771a6333bd0cad52`) stays on hold for a 48-hour recheck across
an Etsy sync, then gets cancelled.

What changes:

- **Every API order creates a product** in the shop's product list, unpublished
  but one click from going onto Etsy. Custom orders need a cleanup step that
  deletes it after the order is created (untested whether that affects the
  order), or a separate API shop. This is now the main argument for the
  separate shop; order handling itself works in the existing one.
- **Shipments come one per line item**, repeating the tracking number. The ship
  step deduplicates by tracking number before `createReceiptShipment`, or the
  buyer gets duplicate emails.
- **Printify downloads the print file during the create call** and fails the
  order if it cannot. The app uploads the file to Printify's `/v1/uploads`
  first instead of relying on a public URL.
- **Printify Choice is on**, and older orders went to a different provider than
  the product named. The listing's `pod` block cannot assume its provider is the
  one that prints.
- Shipping cost: use the order's `total_shipping`, not the line item's.
- Carrier codes seen: `UPS_MAIL_INNOVATIONS` and `DHL_GLOBAL_MAIL`.
- The current Printify token already has order read and write scope.

## Spike 5: Kittl as a server-side MCP client

Dynamic registration, PKCE, the seller's one-time Approve and the token
exchange all work from a plain Python client, which then listed Kittl's tools
and read the token balance over the server's own connection. Access tokens last
30 minutes (`expires_in` 1800) with an empty scope, and **every refresh rotates
the refresh token**, so the server must persist each new one atomically, as it
already does for Etsy. How long an unused refresh token survives is measured by
rechecks at 1, 3 and 7 days. Generation and upscale calls ran through the
claude.ai Kittl connector, which hits the same server, and gave the costs and
shapes below.

What changes:

- **Daily cap.** A Nano Banana 2.1 2K image costs 20 tokens from a daily
  200-token bucket before the monthly 6000, so about 10 Kittl generations a day.
  The provider router checks the daily remainder, not just the total, and
  records cost when a job completes, because failed jobs cost nothing.
- **Upscale returns a JPEG** (4096×4096, free), so cutout happens after upscale.
- **Uploads and results live on a public CDN URL.** Buyer photos sent through
  Kittl are downloadable by anyone with the link. Keep buyer photos on Kie and
  use Kittl only when Kie is out, or say so in the privacy note.
- **A grant has no scopes**: one token can spend everything. Store it like a
  password.
- Publishing to the Kittl community hands rights to Kittl; the server never
  publishes.
- Kittl's terms ban bots and scrapers but invite custom MCP clients; unattended
  use is not addressed. Low risk, not zero.

## Spike 6: Chrome extension on Etsy Messages

On a live conversation, setting a PNG on the reply box's file input through
`DataTransfer` shows the pending attachment, and setting the textarea and
firing `input` puts the text into Etsy's Preact state. Reading the thread works.
Nothing was sent. The MV3 extension (content script, service worker with an
hourly alarm, popup, mock server) is built but not loaded; that is the seller's
step.

What changes:

- **Background capture marks conversations read.** The inbox page shows no
  order numbers, so the hourly job has to open each unread thread, which clears
  Etsy's unread marker. The alternatives are to let the app become the inbox for
  custom orders, click "Mark unread" after capture, read Etsy's internal inbox
  data (against the terms), or drop background capture and rely on the seller
  opening conversations. This is a seller decision.
- **Selectors are fragile.** Message rows have no `data-*` attributes; capture
  relies on English screen-reader labels and a CSS class. The app must alert
  when a capture finds zero messages, and the seller's Etsy stays in English.
- **Order link.** The conversation sidebar links to `#<receipt_id>`, which joins
  straight to the receipt.
- Etsy uploads an attachment the moment it is attached, before Send. Tiny
  images (32×32) are rejected.
- Long threads need scrolling to capture older messages; dedupe by message id.
- Calls to `localhost` go through the service worker because of CORS and Local
  Network Access.
- Unverified: whether a hidden background tab renders, the Local Network Access
  prompt, and messages with images. The load guide has the seller check each.

## Spike 7: generation quality

Forty generations across both styles, five Wikimedia pet photos and both models
cost $1.43 on Kie and 20 Kittl tokens.

| Model | Cost | Median time | Output | Strength |
|---|---|---|---|---|
| Nano Banana 2.1 (Kie) | $0.03 | 43 s | 1856×2304 | Follows the reference style; best for metal |
| GPT Image 2 (Kie) | $0.05 | 68 s | 1536×2048 | Likeness: keeps bat ears, brindle, merle, eye colour |

The default of one NB and one GPT candidate per order is confirmed: about $0.08
and 70 seconds per order. Kittl produced a near-identical NB image, so the
same-model fallback is sound. Both outputs are about 2K, so upscaling after
approval stays.

What changes:

- **Style references must contain no lettering.** NB copied the reference's name
  onto 8 of 9 no-name designs despite the prompt; a reference without lettering
  gave 0 leaks in 7 runs while NB still rendered buyer text in style. Buyer
  names were spelled right in all 9 runs.
- **The photo check crops to the animal.** NB painted a sofa and bookshelf from
  an uncropped photo into the background, breaking the cutout.
- **The shirt colour leaves the prompt.** "Printed on a black shirt" made GPT
  return a solid black canvas. One print per order works on both shirt colours
  when each style has its own outline or ground; the ordered colour is used only
  for the proof mockup.
- **The key colour is magenta, stated twice** (start and end of the prompt);
  GPT ignores it otherwise. Green would cut holes in green eyes.
- **The text check widens.** It flags any text when the buyer gave none and any
  word from the reference, not just misspellings.
- **Typo fixes regenerate or use a masked edit**, because NB's edit left a ghost
  of the removed word. Buyer revisions were not tested.
- **The print-area gate needs tuning** for engraving styles, which read as
  1.2–1.8% semi-transparent from fine hatching, not from a bad cutout.

## Spike 8: custom listing through the Etsy API

A complete draft (5 sizes × 3 colours, photo and text questions, two images)
was built on the real shop. Compared field by field with an active synced
listing, it differs only in state and in being personalizable, so activation
without Printify sync is very likely possible; it was not tested.

What changes:

- **The production partner is the print provider** (Monster Digital), not
  Printify. The API can read partners but not create them, and an unknown
  partner id is accepted silently and leaves none, so every write is read back.
- **A new processing profile** for 3 to 7 business days must exist before any
  custom listing; `shops_w` can create it.
- **Personalization question ids change on every write**, so intake matches
  answers to the questions as they were at order time.
- **One photo means `unlabeled_upload`**; `labeled_upload` needs at least two
  slots. Etsy's capital-letters filter rejects instructions like "JPG, PNG or
  HEIC".
- Physical listings need `shipping_profile_id` and `readiness_state_id` despite
  the docs marking them optional. Price is a float in shop currency; an integer
  is read as whole units. Inventory needs `property_name` on every value,
  `readiness_state_id` on every offering, and price declared on both properties
  or neither. Colour uses a custom property so it can hold garment names.
- **Size: the custom "Clothing sizes" property, decided 2026-12-03.** The spike
  wrote size on Etsy's standard size property (62809790533, unisex letter scale
  51), which search filters read but which buyers see as "S US letter". The
  shop's Printify listings use the custom property 513 named "Clothing sizes",
  no scale, plain "S" (listing 4626428931, compared by PR #304's e2e). The
  seller chose to match the rest of the shop, so custom listings use 513 for size
  and 514 for colour.
- Printify's sync also sets listing attributes (Material multi Cotton, Sleeve
  length Short sleeve, Neckline Crew on the 1717). Custom listings set the same
  with `updateListingProperty`, from the garment profile.
- The shipping profile is USA-only with a US origin; the print provider has to
  match.

## Spike 9: Etsy order lifecycle

Etsy never shows "In production" on synced orders; it is a Printify dashboard
status. An Etsy order stays open until Printify reaches Ready to ship, when
Printify adds tracking. That completes the order, emails the buyer and shows
pre-transit; in transit and delivered come from the carrier. A personal app
reproduces all of it with `createReceiptShipment`. Etsy's own progress steps
have no API and the shop does not use them.

What changes:

- The "In production" sentence in the design is wrong and is replaced by the
  above.
- **Push tracking at Ready to ship**, when the label exists, so ship dates match
  synced orders.
- **Map carriers to names Etsy recognises** (Printify's UPS Mail Innovations to
  Etsy's UPS). Sending `other` loses the carrier states.
- A "your design is printing" update, if wanted, has to be an Etsy message.
- Not yet seen: an open synced order before tracking; check on the next order.

## Spike 10: T3 Code as the agent integration

Run on 2026-12-02 against T3 Code 0.1.12-nightly. The bundled `t3` CLI already
does what the app needs:

```
t3 thread start <project> - --provider claudeAgent --model claude-haiku-5-5   --option effort=low --output-schema schema.json --wait --json < prompt.txt
```

| Check | Result |
|---|---|
| Start a thread with a chosen model | Works. Claude Haiku 5.5 (26 s) and Codex gpt-6-luna (35 s) ran the same task |
| Structured result | `--output-schema` plus `--wait --json` returns `output` matching the schema, with `status` and `error` |
| Know when it's done | `--wait` blocks until the run ends. Exit 0 on success, 1 on failure, 2 when the agent waits for an answer |
| Agent reads images | Both models described the buyer photo (from an absolute path) |
| Agent calls the app | Both ran `curl http://127.0.0.1:8000/api/health` and reported `ok` |
| App can reach T3 | The `etsy-listings-server` service runs as the same Windows user, so the CLI finds T3's server with no extra auth |
| T3 not running | Fails in 1 s, exit 1: "No running T3 Code server … Start T3 Code, then retry." |
| Thread visible to the seller | Every run is a T3 thread with a link (desktop and phone), and `t3 thread send` continues it |

Findings that shape the design:

- **Runs start in the project's folder**, not the caller's directory. The app
  needs its own T3 project rooted at the workspace, or absolute paths in every
  prompt.
- **Runs inherit the project's runtime mode**, here full access. `thread start`
  has no flag for it. A dedicated project with a restricted default is needed,
  and the limits (max generations, cost, no sending) must live in the app's
  tools, not the prompt. An approval-required mode would stop runs at exit 2.
- **Availability.** T3 runs inside the desktop app today; `t3 service install`
  makes it a background service like the port-8000 server. Without it, closing
  the desktop app blocks design runs.
- **Model range today** is the same three providers the app already wraps
  (Claude, Codex, Grok). Other providers are present but switched off.

What changes:

- Add a **T3 provider** behind `AiProvider` that shells out to `t3 thread start
  --wait --json --output-schema`; it replaces the per-CLI flag handling for
  agent runs.
- Decided 2026-12-02: design runs use T3. When T3 is down (exit 1) the order
  goes to *blocked* and retries; there is no CLI fallback for design runs. The
  CLI adapters keep serving one-shot calls until the T3 path has proven itself,
  then a T3 provider replaces them.
- The order timeline links each design run's thread, which is the "work on this
  with an agent" hand-off.
- Not tested: a restricted runtime mode, concurrent runs, and how the CLI's
  output changes across T3 updates (it's a nightly build).

## Changes to make in the design

| Section | Change |
|---|---|
| Custom listing | Production partner from the print provider; new processing profile; `unlabeled_upload` for one photo; references without lettering |
| Flow, photo check | Crop to the animal before generation |
| Generation | Shirt colour out of the prompt, used only for mockups; magenta key stated twice; default one NB and one GPT candidate |
| Generation providers | Router checks Kittl's daily bucket; buyer photos prefer Kie because Kittl URLs are public; cutout after upscale |
| Review | Text check flags unexpected text and reference words |
| Revise | Typo fixes regenerate or use a masked edit |
| Fulfilment | Upload print file to Printify first; delete the auto-created product or use a separate shop; Printify Choice may change provider |
| Etsy order lifecycle | Replace "In production"; push at Ready to ship; carrier mapping; dedupe tracking per shipment |
| Proofs and extension | Decide background capture versus unread markers; zero-capture alert; English-only |
| Intake | Match answers to question ids at order time; download each property-54 URL without auth; one entry per upload slot, named by its label |
| Flow, photo check | No HEIC or PNG conversion: Etsy rejects HEIC and re-encodes uploads as JPEG |
| Changes to existing decisions | ADR-0026: adding the transaction scopes needs one new sign-in, not an exact-match fix |

## Decisions for the seller

The seller settled these in comments on 2026-12-02; the design carries them.

1. **Background capture and unread markers.** The hourly job captures, then
   marks the conversation unread again with Etsy's *Mark unread* control
   (untested until the extension is loaded).
2. **Separate Printify shop.** Keep the existing shop and delete each
   auto-created product once the return window has passed, if the scheduled
   recheck on 2026-12-03 shows deletion leaves the order intact. Orders name
   the garment profile's provider, chosen the same way as for stock listings.
3. **Metal style colours.** Each listing's prompt sets its colour policy.
4. **Proofs.** Generation makes the printed design only; the proof is the
   low-resolution design plus a mockup in the ordered colour from the existing
   mockup pipeline.

## Still open

| Item | Next step |
|---|---|
| Photo URL lifetime and Printify import | Recheck receipt 4259189703, scheduled for 2026-12-03 13:30 UTC |
| Required two-slot upload | Untested: does `required: true` on a `labeled_upload` force both photos? Matters only if the pilot keeps two slots |
| Large photos | Untested: does Etsy shrink a full-size phone photo? Check on the first real order |
| Kittl token lifetime | Rerun the recheck script on 2026-12-03, 12-05 and 12-09 without refreshing in between |
| Printify order recheck | Run the recheck on 2026-12-03, then cancel order `6b0f4ef6771a6333bd0cad52` and test deleting its product |
| Extension | Seller loads it and runs the checks in its load guide |
| Open synced order view | Look at the next live order on Etsy before Ready to ship |
| Listing 4630158848 | Inactive after the sale; delete by hand (the token lacks `listings_d`) |
