# Customizable designs: draft design

Status: draft, agreed in a design session on 2026-12-01. The spikes in
[spikes.md](spikes.md) can change any part of this document. No ADRs have been
written yet; the decisions that reverse existing ADRs are listed at the end.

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
| Intake | Hourly receipt poll finds a paid order on a custom listing, downloads the uploaded photo and personalization answers | App |
| Photo check | Converts HEIC and PDF, checks resolution, runs a vision check (one subject, clearly visible). A failure skips generation and prepares a "please send a clearer photo" message | App, then seller sends |
| Generate | Runs the listing's candidate list (default two) with the prompt, style reference, buyer photo, buyer text and ordered shirt colour | App |
| Review | Seller picks a candidate or regenerates on the Orders page; an OCR check flags misspelled buyer text | Seller |
| Proof | The Chrome extension attaches the proof mockup and fills the message on the Etsy conversation; the seller presses Send | Seller with extension |
| Reply | The extension captures the buyer's reply; the app classifies it as approve, changes or question | Extension, app |
| Revise | On changes, the app edits the sent proof with the buyer's notes and queues it for review. Regenerating from scratch is also offered. Two revisions are included | App, seller |
| Silence | A shop-wide schedule sends a reminder, then prints the latest proof. The listing description states the policy | App, seller sends reminder |
| Post-approval | Upscale, cutout and print-area gate run automatically, then the app creates an on-hold Printify order | App |
| Production | The seller approves the order in Printify, as for every other order | Seller |
| Ship | The hourly Printify poll finds each shipment and pushes it to Etsy with `createReceiptShipment` | App |
| Close | Etsy shows carrier states (pre-transit, in transit, delivered) and completes the order | Etsy |

Cancellation at any step is detected by the receipt poll: queued generations
stop, pending inbox tasks are dropped, and an on-hold Printify order is
cancelled through the API. An order already in production is flagged to the
seller.

## Order states

```
paid → photo_check ─┬→ needs_photo → (new photo captured) → generating
                    └→ generating → awaiting_review → proof_ready → proof_sent
proof_sent ─┬→ approved → finishing → on_hold_in_printify → in_production → shipped → closed
            ├→ changes_requested → generating (edit) → awaiting_review
            ├→ question → awaiting_seller
            └→ silent → reminder_sent → approved (auto-print)
any state before in_production → cancelled
blocked (no provider has tokens) can follow any generating step
```

The order is durable app state, not in-memory: unlike today's jobs, an order
lives for days and must survive restarts of the port-8000 service.

## Custom listing

A new listing kind extends `listing.yaml` with a `custom` block. Everything
about the style lives on the listing so a new style is a new listing, not new
code.

| Field | Purpose |
|---|---|
| `prompt` | Generation prompt; may reference buyer answers and the shirt colour |
| `style_reference` | Path to the reference image that fixes the format and look |
| `personalization` | Etsy personalization questions (up to five, one upload), written with `updateListingPersonalization` |
| `candidates` | List of model slots, e.g. one Nano Banana 2.1, one GPT Image 2; the count is the list length |
| `pod` | Printify blueprint and print provider used for the order |

Price, colours and sizes stay as they are for stock listings. The buyer picks
the shirt colour as a normal variation, and that colour goes into the prompt
and the proof mockup.

**No Printify sync.** The engine creates the Etsy listing directly with
`createDraftListing`, sets size × colour inventory priced from Printify catalog
costs with `updateListingInventory`, writes the personalization questions, and
names Printify as production partner. It reuses the SEO, mockup and media
stages. A synced listing was rejected because Printify's API cannot change the
art on an imported order: per-order art would need a manual swap in Printify's
dashboard every time. Customily uses the same non-synced pattern on Etsy.

Listing photos come from running the listing's own template on three to five
sample pet photos, mocked up with the existing templates. This doubles as the
template's quality test. The seller supplies info cards such as "how it works".

Processing time is 3 to 7 business days, which fits a 24-hour proof, two
revisions and Printify production.

## Generation providers

Kie.ai and Kittl both run the same models (Nano Banana 2.1, GPT Image 2,
Seedream and others). Each candidate slot names a model; the app routes it to
whichever provider offers that model and has balance, cheapest first, checking
credits before starting. When neither can run it, the order shows *blocked*
rather than silently swapping to a different model, because a different model
changes the style the buyer saw on the listing.

Kie is called over its REST API with an API key. Kittl has no REST API, so the
server acts as an MCP client against `mcp.kittl.com/mcp`: the seller approves
it once in the browser and the server stores the rotating refresh token. The
Kie code that exists today lives in skill scripts and moves into `src/` behind
a provider interface.

Upscaling uses the same routing (Kittl upscale or Kie Topaz/Recraft). The
cutout reuses the key-colour approach from design generation, and the print
file must pass the existing print-area gate.

## Proofs and the Chrome extension

Etsy offers no sanctioned way to send or read messages automatically. The v3
API has no conversation endpoints or scopes (Etsy staff confirmed this in July
2026), no webhook carries messages, and the notification emails contain only
"X sent you a message" with a link, not the text. `buyer_email` is null unless
Etsy grants access case by case, and taking communication off Etsy is a grey
area under the off-platform policy, so proofs stay in Etsy Messages, which is
also the record Etsy uses in disputes.

The app ships its own Chrome extension that talks to `localhost:8000`.

- **Assist mode.** On an Etsy conversation or order page, a side panel shows the
  order's state. *Insert proof* attaches the proof image and fills the message
  text; the seller presses Send. Opening the page captures the buyer's latest
  messages and posts them to the app.
- **Hourly refresh.** If no Etsy tab has been opened in the last hour, the
  extension opens the Etsy inbox in a background tab, finds unread
  conversations about custom orders by order number, captures new buyer
  messages and closes the tab. When Chrome is closed, updates wait.

Sending always stays a seller click. Background capture reads pages the seller
is signed in to, which is closer to a seller tool than to an unattended bot;
fully automatic sending was rejected because a ban would be hard to undo. An
extension beat Claude in Chrome because it is deterministic and costs no agent
tokens; the cost is maintaining DOM selectors when Etsy changes its markup.

## Fulfilment

On approval the app creates a Printify order with the blueprint, provider,
variant and the final print file in `print_areas`, `external_id` set to the
Etsy receipt id, and the shipping address from the receipt. It does not call
`send_to_production`: the order waits on hold, and the seller approves it in
Printify, matching how stock orders work. Printify order approval must be set
to Manual so the 24-hour auto-approval never fires.

Orders go to a separate Printify shop of type API by default. An API order
inside the Etsy-connected shop has no Etsy order behind it, and nobody has
documented whether Printify tries to sync it. A separate shop is free and
shares billing; the spike may show the existing shop works.

## Etsy order lifecycle

The public API can write only two things to a receipt: tracking through
`createReceiptShipment` (each call emails the buyer) and the `was_shipped` and
`was_paid` flags. The app pushes every Printify shipment, including split
packages, as its own tracking entry. Etsy derives pre-transit, in transit and
delivered from the carrier. "In production", which synced Printify orders
show, has no public endpoint; a spike checks whether it is partner-only.

## Polling

The server polls Etsy receipts and Printify orders every hour. Webhooks were
rejected because they need a public HTTPS endpoint on the seller's Windows
machine, and a minutes-level lag does not matter on a multi-day turnaround.
Today the server has no timer-driven work, so this adds a scheduler.

## Data retention

Buyer photos, candidates and proofs are deleted 90 days after delivery, which
covers the return and case window. Approved print files are kept for reprints.
Buyer photos are never used in listing images without asking the buyer.

## Policy notes

Etsy requires the description to say AI was used, and allows AI art the seller
prompted. Custom orders can be marked non-returnable; for EU buyers the
description must say why the right of withdrawal does not apply.

## Changes to existing decisions

These need ADRs once the spikes land.

| Existing decision | Change |
|---|---|
| ADR-0001, Printify creates Etsy listings | Custom listings are created by the app directly and fulfilled by API orders |
| ADR-0026, minimal OAuth scopes | Add `transactions_r` and `transactions_w`; every seller signs in again because `credentials.py` checks for an exact scope match |
| ADR-0021, one writer per remote field | The app owns every field of a custom listing, including personalization |
| AGENTS.md scope, "from a file to a reviewable Etsy draft" | Order handling enters scope |

New decisions to record: the Chrome extension and its automation limits, the
durable order store and scheduler, and Kittl access as an MCP client.
