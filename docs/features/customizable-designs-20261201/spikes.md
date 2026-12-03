# Customizable designs: spikes

These spikes test the unknowns in the [draft design](design.md), smallest
first. Results from the first run are in the [spike report](spike-report.md). Each one is a throwaway test that settles one question; write the result
under its heading and update the design where it changes.

| # | Question | Blocks |
|---|---|---|
| 1 | What does a receipt return for a photo upload and the shipping address? | Intake, fulfilment |
| 2 | Does `createReceiptShipment` work for our personal app? | Ship |
| 3 | Can API orders live in the Etsy-connected Printify shop? | Fulfilment shop choice |
| 4 | Does a Printify order stay on hold with manual approval? | Fulfilment |
| 5 | Can the server use Kittl as an MCP client unattended? | Provider fallback |
| 6 | Can a Chrome extension attach a proof and read Etsy conversations? | Proof loop |
| 7 | Do the western and metal templates produce good pet likenesses? | Pilot listings |
| 8 | Can the app build a full custom listing through the Etsy API? | Listing build |
| 9 | Which lifecycle states does Printify set on synced Etsy orders? | Etsy order lifecycle |

## 1. Photo upload on a receipt

Create a draft listing with a `labeled_upload` personalization question and a
text question, publish it at a minimal price, and buy it from a second account
with two photos (one JPEG, one HEIC). Read the receipt with `getShopReceipt`.

Record whether `formatted_value` holds a URL for each file, whether it downloads
with and without OAuth, whether it expires, how two files from one question
appear, and whether the address fields (`first_line`, `city`, `zip`) come back
to a personal app. Without the address the Printify order cannot be created.
Needs the `transactions_r` scope on a test token. Refund and cancel afterwards.

**Result (2026-12-02, receipt 4259189703):** each upload slot comes back as its
own variation (property 54, slot label as the name) with a public `image/jpeg`
URL that downloads without OAuth. Etsy rejects HEIC at upload and re-encodes
PNG as JPEG. The full address comes back; buyer email does not. The live token
took the extra scopes with one new sign-in. URL lifetime is rechecked on
2026-12-03. Details in the [spike report](spike-report.md#spikes-1-and-2-receipt-data-and-tracking).

## 2. `createReceiptShipment` access

On the receipt from spike 1, call `createReceiptShipment` with a dummy tracking
code and carrier `other`. Record whether it returns 200 or the partner-program
403, and what the buyer receives. The docs exempt personal apps owned by the
seller; this confirms our app counts.

**Result (2026-12-02):** 200. The receipt moved to *Completed* with carrier
`other` and the tracking code, and Etsy emailed the buyer. Our app counts as
exempt.

## 3. API order in the Etsy-connected Printify shop

Set order approval to Manual, then create one order through
`POST /v1/shops/{shop_id}/orders.json` in the existing Etsy-connected shop with
a public image URL in `print_areas`. Watch for a day whether Printify shows sync
errors or tries to attach it to an Etsy order, then cancel it. Repeat in a new
API shop for comparison. Also call Printify's webhook simulation or read a past
shipment to record the carrier codes, which map to Etsy carrier names.

## 4. On-hold behaviour

With manual approval on, leave the spike 3 order for 48 hours. Confirm it stays
on hold and that only the seller's approval in Printify sends it to production.
Record where the approval setting lives and whether it applies per shop.

## 5. Kittl as an MCP client

Register a client at `mcp.kittl.com` through dynamic registration, approve it
once in the browser, and store the refresh token. From a script, call
`kittl-get-token-balance`, `kittl-generate-media` (Nano Banana 2.1, one
reference image) and `kittl-upscale-image`. Repeat after one, three and seven
days without a person present. Record token lifetime, whether refresh tokens
rotate, and what Kittl's terms say about unattended use.

## 6. Chrome extension on Etsy Messages

Build a minimal unpacked extension. On a conversation page, set a test image on
the compose box's file input through `DataTransfer` and fill the text; confirm
Etsy shows the attachment ready to send. Read the visible messages of the
thread and post them to a local endpoint. Add a `chrome.alarms` job that opens
the inbox in a background tab hourly and lists unread conversations with their
order numbers. Record which selectors it depends on and whether the background
tab loads normally while Chrome sits idle.

## 7. Generation quality

Write the western and metal prompts and pick a style reference for each. Run
them on five sample pet photos (dogs and cats, light and dark coats, one with a
name as buyer text) with Nano Banana 2.1 and GPT Image 2. Judge likeness, how
well the text renders, and the cutout on a light and a dark shirt. Record cost
and time per candidate. The best results become the pilot listing photos.

## 8. Custom listing through the Etsy API

Create a draft with `createDraftListing`, set 5 sizes × 3 colours with
`updateListingInventory`, write a photo upload and a text question with
`updateListingPersonalization` and
`supports_multiple_personalization_questions=true`, upload mockup images, and
set Printify as production partner. Record every required field and error, and
whether the draft can be published without Printify sync.

## 9. Etsy order lifecycle on synced orders

Take a recent synced order and put its Etsy order timeline beside its Printify
history: which states appear on Etsy ("In production", pre-transit, in transit,
delivered), and when, relative to Printify events. Check whether any public
endpoint sets "In production". If it is partner-only, custom orders skip that
state on Etsy and the design says so.

## 10. T3 Code as the agent integration

Instead of driving each harness CLI (`claude -p`, `codex`, `grok`) directly,
start agent runs through T3 Code's local server. Check that the port-8000 server
can start a thread with a chosen provider and model, get a structured result,
learn when it finishes, and that the agent can call the app. Record what
happens when T3 isn't running.
