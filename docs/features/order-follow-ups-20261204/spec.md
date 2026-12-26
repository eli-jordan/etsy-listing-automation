# Order follow-ups

Status: built 2026-12-04. Every Etsy order, stock or custom, gets three messages after it
ships: a shipped note with its tracking, a check-in once it arrives, and a review request if
the buyer says they're happy. The text started from the seller's SOP templates (sections 1.1
to 1.3) and the drafts in the *Customer order message drafts* thread, with the emoji taken
out.

## What the seller sees

There is no Follow-ups page: every order lives on **Orders** (the nav entry that was *Custom
orders*), whose count is everything that needs the seller. Design: the marver board *Orders
with follow-ups* (`src/ui/design/scenes/orders-follow-ups/`).

**Orders tab.** One table for every order, in the groups it always had:

| Group | Holds |
|---|---|
| Needs you | An order awaiting Printify approval, a custom order's decision, a follow-up message due now, or a reply the app couldn't read |
| Waiting | A custom order on the buyer or Printify, or a regular order awaiting shipment, delivery, its check-in date or a reply |
| Done | Shipped and closed custom orders, reviewed, review requested, happy, closed (a reply that isn't happy), no reply, cancelled. The latest 8 show; the rest fold away |

A custom order shows its buyer's photo and a *Custom* tag. A regular order shows a mockup in
the first item's purchased colour when the listing has one, or the Etsy listing photo.
Status and Next say where each stands ("Send shipped
note", "Shipped 2 Dec with UPS"). A row with a message due has **Send** in its Next cell. It
opens Etsy with the message handed to Studio assist. **Show** filters to all, custom or
regular orders, or one custom listing (the Listings
page's orders link opens on it).
**Sync orders** runs the custom-order intake and the follow-ups sync at once.

**Progress.** Every order shows its stages as a chain of linked icons, the order page's
stepper and the list's alike (design: the marver board *Order list progress*, direction B,
`src/ui/design/scenes/order-list-progress/`). A custom order runs Photo, Proof, Buyer
approval, Printing and Shipped, then Delivered, Check-in and Review once it ships; a regular
order runs Ordered, Shipped, Delivered, Check-in and Review. Stages behind the order are sage,
the current one is solid clay when it is the seller's move and a clay ring while it waits on
the buyer, Printify or the parcel, and yellow when it needs a look; a skipped stage is dashed.
Hovering or focusing a stage opens a card: what the stage is, where the order stands with it,
and what happened, when the record knows (*Proof 2 sent · 27 Nov*, *USPS · 5 Dec*, *★★★★★*).
On the list the chain sits in the Status cell under the status tag and the current stage's
name, and the item moves under the buyer in the Order cell. The order page's chain drops the
names and says "Step 5 of 8 · Shipped" under it; tapping a stage there opens its card.

**Phone list.** On a phone each order is a card (design: the marver board *Order list refine*,
option L, `src/ui/design/scenes/order-list-refine/`). The status is its title, beside the
picture; an order whose ship-by date is at risk is titled by its step, *Extend ship-by date*.
Under it come the names, the item, the Next sentence and the ship dates, with the chain across
the foot. The Next sentence is left out when it only repeats the title. A badge on the picture
says custom or regular. The corner says how the ship date compares with Etsy's: *2 days early*,
*On time*, or a red *3 days late* that opens the order with the date ready to move. Late cards
are red and cards that need a look are yellow, and they come first under their heading, in that
order. Tapping a card opens its order, and swiping it left shows what its next step can do.

The cards sit under **Needs you**, **Waiting** and **Done** headings with their counts. The
list opens on Needs you when anything does. One round button by the title opens **Find
orders**, a sheet with the search and the status, type and listing filters; it is filled in
while they may be hiding orders. A search looks through every status unless the seller picked
one. A search, type or listing in use shows above the list with an × to drop it.

**Order page.** `/orders/<receipt>` for both kinds:

- A regular order: what was bought (each item's mockup or listing photo, title, colour and size,
  quantity), the parcel and its tracking, and the delivery on the left, with the follow-up
  Next card and timeline on the right. While Printify holds the order for approval, **Approve
  in Printify** opens the order there. The timeline is the custom order's: each message the
  seller sent in a bubble tagged with its name (*Shipped note*, *Check-in*, *Review request*),
  each reply in a bubble with a chip for how it reads and what that did (*→ Ask for a review*, *→ Order
  closed, no review request*). A message sent before the app kept its words shows as sent.
- A custom order keeps its proof steps and Next card until it ships; then the follow-up Next
  card takes the Next card's place, and its timeline gains the follow-ups: the shipped note
  and the other messages, the delivery, the replies' readings and the review. Each Etsy message
  shows once: the receipt keeps one record of its conversation (ADR-0069).

The follow-up Next card shows the message due, filled for the order, with **Send on Etsy**
and **Copy**, and *Mark as sent* and *Skip this message* below; a reply the app couldn't read,
with **They're happy** / **Not happy**; or where things stand, with **Track** or *Undo
skipping*. A closed order shows the reply and how it read, with *They're happy after all*.
The words that went out are kept with each message: the extension's report of the send, or the
message as drafted when the seller marks it sent.

**Etsy buyer and recipient.** Every order in the list and on the order page names both: the
*Etsy buyer* (the name on the buyer's account) by Etsy's favicon and the *Recipient* (the name on
the address) by Printify's, also when they are the same person. *Name not known* stands in for one
the app hasn't read. Searching Orders finds either name. Both full names are deleted with the rest
of the buyer's data 90 days after delivery.

**The top of the order page.** Under the number, status and item, a panel has Etsy's side (the
buyer and the ship-by date) beside Printify's (the recipient and when it will ship), each date as
days from today and as a date. At its end, *4 days late* on red or *3 days early* on green says
how Printify's date compares with Etsy's; an order at risk for another reason says *At risk* and
why. The dates go once the order ships. **Extend**, or how late it is, opens the dates
a ship-by date not yet at risk can move to; how late an order is in the list opens its page with
them open. On a phone the parts stack.

**An order's menu.** Right-clicking an order in the list offers **Open on Etsy** and **Open in
Printify**, in new tabs. On a phone, holding a finger on the card offers the same two, which open
the Sell on Etsy and Printify apps the way **Copy & open in Etsy** and **Approve in Printify** do
(below), as do the links in the order page's ⋯. On the desktop the order page's **Open in** menu
offers the same two. A custom order Printify doesn't have yet says so instead.

**Phone.** **Copy & open in Etsy** copies the message and opens the buyer's conversation:
`etsy.com/messages/<id>` once the extension has captured it, else the order. Both are paths the
Sell on Etsy app claims in Etsy's app-link file, so the app opens. The seller pastes and
sends; nothing more is needed. A phone has no extension to see the send, so the press asks the
extension to check every minute for the next ten: the order's conversation, or while none is
known, the inbox's three newest threads. The app learns of the send when the extension reads it: a seller message with no kind that reads
alike (85%) an unsent follow-up's draft is that follow-up, sent when Etsy shows. **Mark as
sent** stays for a message sent too differently to recognise. Copying falls back to a
selection copy because the app on the local network is plain http, where browsers withhold the
clipboard API.

**Approve in Printify** on Android asks the Printify app to open the order. If the app cannot
handle the link, Chrome opens Printify's website. On iPhone, **Approve in Printify** sends the
Etsy receipt number to a saved shortcut named `OpenPrintifyOrder`. Set the Printify **Open
Order** action's **Order** field to **Shortcut Input**. **Open in browser** opens the Printify
web order without the shortcut setup.

On an upright phone, swipe left across an order to open the timeline and swipe right within
the timeline to close it. The **Timeline** button also opens it.

**Follow-up messages tab.** Each message's text comes from a common-copy file, as the custom
orders' buyer messages do. A file serves a follow-up when its front matter targets
`follow-up-message` and the follow-up's kind (`ship-by-extended`, `shipped`, `delivered`, `review-request`); the
shop defaults are `common-copy/follow_up_messages/<kind>.md`, which `setup` copies in, and a
workspace without one drafts from the packaged default. **Text from** picks the file for each
message from every file that serves it (`settings.yaml`'s `follow_ups.<kind>.ref`; the shop
default when unset), and *New common-copy file from this text* makes
`follow_up_messages/<kind>-<n>.md` and picks it. The tab shows the chosen file's text beside a
preview filled for a sample order, with placeholder chips that insert at the cursor, and saves
edits to that file (refused if it changed on disk since it was read); *Reset to the default*
puts the packaged text back in the shop default, *Use the shop default* goes back to it from
another file. `settings.yaml`'s `follow_ups` section also keeps each message on or off, the
check-in's delay in days (0 to 7, default 1), and the name the messages are signed with.

## When each message is due

- **Shipped**: once Etsy reports the receipt shipped, until the parcel is delivered. A
  shipment the app first sees more than 3 days late is skipped as too late.
- **Delivered check-in**: the set number of days after Printify reports every package
  delivered, unless the buyer has already reviewed. A delivery first seen more than 10 days
  late is skipped as too late.
- **Review request**: after the check-in went out, when the buyer's latest reply reads
  *happy* and no review exists for any of the receipt's transactions. A reply that reads
  unhappy, a question or unclear closes the order ("Closed"): nobody is asked, and the seller
  answers the buyer on Etsy as with any message. A review found later cancels it; a later
  reply that reads happy, or the seller's *They're happy after all*, makes it due. While
  waiting for a reply, **Prepare review request** makes the draft available for the seller
  to send. A reply received before sending takes precedence over that choice. The order's Next
  line stays on the check-in until then; once the request is sent, the timeline shows *You
  chose to ask for a review before the buyer replied* at the moment the seller chose.

Only one message is due at a time. A check-in with no reply for 14 days is done ("No
reply"); a parcel never reported delivered stops waiting after 45 days. The first sync reads
30 days of receipts, so day one records history without messaging anyone about old orders.

Sending stays the seller's click (ADR-0066). *Send on Etsy* opens the buyer's conversation
when its link is known and hands the message to the extension. The extension offers to fill
the reply box, and the next capture after the seller presses Send reports it to
`/api/extension/sent`. On a phone, *Copy & open in Etsy* opens the known conversation or
opens All Messages so the seller can find it.

## Ship-by dates

Until an order ships, its page shows Etsy's ship-by date beside the date Printify expects to
ship it. The list shows both too, each by its site's favicon, as days from today
(*Tomorrow*, *In 2 days*) with the calendar date on hover. When Printify's is the later, it
turns red with how many days late it is, however far off the ship-by date. When Printify's is the
sooner, the list says in green how many days early it is, unless the order is at risk.

Once it ships, the list shows the day it shipped and how many days early or late that was
against the ship-by date. Etsy replaces a shipped order's date with the moment it shipped, so the
app keeps the one it read before. An order without it shows only the day.

**The warning.** From 36 hours before the ship-by date, an order needs the seller when Printify
expects to ship it after that date, gives no date, reports a problem or a cancelled order, or
has no order for it at all. The order joins *Needs you* as **Ship-by date at risk**, with the
reason unless it is only Printify's later date, already shown beside Etsy's, and pushes once ("Sarah's order may ship late"). On an order that already needs
something else, the warning sits above its Next card. **Dismiss** ends the warning for that
date.

**Moving the date.** Etsy has no API for it, so the Chrome extension fills in Etsy's own dialog
(ADR-0066):

1. The card offers the dates Etsy allows, up to 21 days after the original, and only those after
   Printify's estimate. It suggests two days after the estimate, or seven days after the ship-by
   date when Printify gives none.
2. **Extend on Etsy** opens the order there. Studio assist opens *Update ship by date*, picks the
   date and replaces Etsy's note with the *Ship-by date extended* message.
3. The seller checks it and presses Etsy's **Update and message buyer**, which moves the date and
   sends the note. The extension then tells the app, and the timeline records the move and the
   message.

Etsy allows one change per order, so the app doesn't offer a second. When the estimate is past
Etsy's 21 days, the card says so and offers no date. **I changed it on Etsy** records a change the
extension didn't see, such as one made on a phone, which has no extension. An order that isn't at
risk has **Extend** beside its ship-by date.

The message is edited on the Follow-up messages tab like the others, with the placeholder
`{new_ship_by}`. Switched off, Etsy's own note goes out instead.

## Replies

The extension's hourly inbox check, and opening a conversation, post its messages to
`/api/extension/messages` as before. Every message goes into the receipt's conversation once;
the follow-up points at each buyer message dated at or after the check-in's minute as a reply,
and records the conversation's id. The one reading job, `follow_up_replies` (every minute),
sends each open reply as a turn into the order's one T3 Code thread, the same thread a custom
order's design work runs in, started with the order's first turn when it has none. The turn
quotes the check-in and the buyer's words and asks for one of *happy*, *unhappy*, *question*
or *unclear*, leaning away from *happy*; the agent records it with `etsy-listings design
reading <receipt> <message> <reading> --note "<why>"`. A turn that records nothing in 20 minutes, or that T3 Code
doesn't take, is sent again, three times at most; then the reply waits on the seller. The
order page's timeline links the reply to the order's thread. The seller's reading always
wins.

A message the seller sent goes through one classifier, whether the extension reported the
send or the app found it in the conversation: the message the seller inserted, else the
draft its words match best. One it can't place gets a turn in the same thread, then the Next
card asks *What was this message?*.

## Testing in the simulator

`etsy-listings simulator` drives every order through these states without the real shop. A
purchase can be a stock listing (Printify imports the order on hold for manual approval)
or a custom one, whose design can be skipped: a stand-in proof is approved at once, so
the real print-file job and the fake Printify take it on with no design run or credits. The
conversation's *Printify and Etsy* card then offers what can happen next: **Approve in
Printify**, **Ship**, **Deliver**, **Leave a review**, **Cancel on Etsy**, and **Skip** the
follow-ups' running wait (the check-in delay, the 14 days for a reply, the 45 days for a
delivery). Each runs the jobs that notice it, so the Orders page shows the result at once. The
buyer's replies are written in the conversation and read by the shop's AI providers as on the
real shop. The simulator's copy of the workspace leaves out the live orders, with their
follow-ups, and the buyers' conversations.

The Orders page and its sync use the same code in both modes. The simulator supplies Etsy and
Printify responses through their test clients and runs the same jobs to read them.

## Sync

The `follow_ups` job (hourly, and **Sync orders**), `core/application/follow_ups/sync.py`:

1. The receipts job (`etsy_receipts`) reads Etsy receipts changed since an hour before the
   last full read first: each paid one becomes or updates its order, `.state/orders/
   <receipt>/order.json` (buyer's first name, items with their titles, colour and size, quantity and the
   workspace listing deployed as their Etsy listing, the ship-by date, parcels with a carrier
   tracking link, shipped time, cancellation; ADR-0070). The follow-up is part of that order.
2. Printify orders since the oldest receipt still awaiting shipment or delivery, matched by
   `metadata.shop_order_id`. A regular order keeps the first Printify order's id and number.
   An unshipped receipt with an order held for approval needs the seller. A receipt is delivered once every Printify order for it has every package delivered.
   Printify's tracking page fills a parcel with no carrier link.
   An order that hasn't shipped also keeps Printify's status and estimated ship date. The
   estimate is the latest `estimated_ship_at` of its items, which Printify gives only when one
   order is read at a time.
3. Etsy reviews since the oldest order that may still be reviewed (120 days), matched by
   transaction id. `getReviewsByShop` needs only the app key.

A step that fails is recorded in `.state/follow-ups-sync.json` and shown on the page; the
others still run.

## Custom orders

A receipt that is also a custom order is the same order with a custom part, followed up too,
and lists by its follow-ups once it ships. On its Etsy
conversation the extension shows the custom order's panel, unless a follow-up was handed off,
or one is due and the custom order has nothing to send or read. Buyer messages go to both.

## Placeholders

`{buyer_first_name}`, `{product}` (the first item's title before its keywords, "and N more"),
`{new_ship_by}`, `{tracking_url}`, `{tracking_number}`, `{carrier}`, `{review_url}` (the buyer's Purchases
page, where Etsy takes reviews), `{shop_name}`, `{signature}`. A line whose placeholder has
nothing to fill it is left out, as in custom orders' messages. A template naming anything
else is refused when saved.

## Moving an older workspace

A workspace from before 2026-12-08 keeps each follow-up in `follow-ups/<receipt>.json`, apart
from its order. The app refuses to start on it and names the command. Stop the app, then run
`etsy-listings migrate conversations` if it hasn't run, then `etsy-listings migrate orders`
(add `--dry-run` first to see what it would change). It moves `orders/` and `conversations/`
under `.state/`, then each follow-up into its order, `.state/orders/<receipt>/order.json`,
creating the folder for a regular order. It lists the renames in
`.state/migrations/orders-<time>/moves.json` and copies there every file it rewrites first. Running it twice changes nothing.

## Not done

- No automatic send: Etsy has no messaging API, and the extension never presses Send.
  *Superseded 2026-12-21 by ADR-0080: the extension sends a message the seller approved on
  the order's timeline.*
- The common-issue templates (delivered but not received, damaged, bad reviews, wrong size)
  stay manual.
- The buyer simulator runs the jobs, but its fake Printify never reports a delivery.
