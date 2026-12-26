# Weekly Pinterest pins

Status: agreed with the seller 2026-12-20 and 2026-12-21, not built. Every week the app prepares
the next week's Pinterest pins for the shop's listings, the seller approves them on their phone
or desktop, and the app posts them with direct links to the listings.

- The [interactions document](interactions.md) owns the screens.
- The [technical design](technical-design.md) owns how it is built, with
  [ADR-0079](../../adr/0079-build-pinterest-pin-weeks-with-an-agent-and-post-by-bulk-csv.md).
- The [plan](plan.md) owns the delivery order.
- The [spikes](spikes.md) hold what was tested before this was written.

## Why

Etsy search brings almost all of the shop's traffic. In 2026 Pinterest sent the shop no visits
at all. Pins that link straight to a listing are the cheapest way to add a second source.
Pinterest search behaves more like a search engine than a feed, so a pin keeps getting found for
months, and a regular stream of fresh pins is what Pinterest rewards. Doing that by hand every
week doesn't happen, so the app does the work and the seller only approves.

**Success measure:** after 8 weeks of posting, at least 20 outbound clicks to Etsy a week. Pin
stats show it.

## The week, end to end

1. **Saturday 9 am** (configurable), the app builds a shortlist of listings worth pinning next
   week, and an agent picks the pins from it, chooses an image for each, writes the wording and
   picks a board.
2. The app renders each pin's image or video as soon as the agent adds it.
3. When the agent is done, a **push notification** says next week's pins are ready.
4. The seller **reviews**: approves or skips each pin, and can change its image, wording, board
   or day, remove it, or fill an empty day.
5. The app **posts** approved pins, each at its day's posting time (8 pm US Eastern by default).
6. Every Monday the app **reads back** each posted pin's link and stats, and next week's mix
   leans toward what got clicks.

**Nothing posts without the seller's approval.** Pinterest's developer rules require that the
person chooses each pin, and the seller wants it that way.

## Pins per week and posting time

- **Pins per week**, 1 to 14, default 7. The app spreads them over the week; the seller can pick
  the posting days. Above 7 a week, some days get a second pin at noon.
- **Posting time**, default 8 pm US Eastern (when US pinners browse). Options: 8 pm, noon, 9 am.
- **When next week is prepared**, default Saturday 9 am local time. Options: Saturday 9 am,
  Sunday 9 am, Friday 6 pm.

## Which listings get pinned

A listing is **eligible** when it is active on Etsy and hasn't had a pin scheduled or posted in
the last 4 weeks. Custom listings are eligible. A listing can be pinned again after 4 weeks,
with a new image and new wording each time.

Each eligible listing can qualify for one or more **reasons**:

| Reason | Qualifies when |
|---|---|
| **Seasonal** | It matches an occasion that is in its lead window next week (see *This Year*) |
| **New** | It was created on Etsy in the last 60 days |
| **Best seller** | It sold at least one unit in the last 90 days; ranked by units sold, with Etsy views and favourites breaking ties |

The week's pins are split between the three reasons by the **What to pin** balance in Settings
(default 60% seasonal, 20% new, 20% best sellers). When a reason has too few listings, its
slots go to the next reason. A listing that qualifies for two reasons counts once.

**Auto-adjust from clicks** (on by default): each Monday after the read-back, the balance shifts
toward the reasons whose pins earned more outbound clicks per pin over the last 8 weeks. It
waits until those 8 weeks hold at least 20 outbound clicks, moves no share by more than 10
points a week, and keeps every share between 10% and 70%. Turned off, the seller drags the
split bar by hand.

## This Year: occasions

The **This Year** tab lists the shop's occasions for the next 12 months, in date order, with
today marked. Each occasion has:

- a **name**;
- a **date**: a fixed date (February 14), a yearly rule (2nd Sunday in May, Easter Sunday), or a
  whole month (Black History Month: all of February);
- a **lead time** in days: the occasion is *active* from its lead-time start until its day (or,
  for a month, until the month ends);
- **how listings match**:
  - linked **shop sections** (all listings in them match);
  - **keywords**, matched as whole words against each listing's title and tags;
  - **Always** and **Never**, per listing, by hand.

An occasion's row shows how many listings match. Opening it shows the matching listings, where
Always and Never are set. **Suggest sections and keywords** asks AI for a first set.

Active occasions feed the Seasonal reason automatically. There is no per-week steering: the
seller changes occasions here and nowhere else. Twelve common occasions are seeded on first use
(New Year's Eve, Valentine's Day, Black History Month, St Patrick's Day, Easter, Mother's Day,
Pride, Father's Day, Halloween, Thanksgiving, Black Friday, Christmas), each with suggested
sections and keywords the seller can change or delete.

## What a pin looks like

An AI scene or artwork-alone pin is a 2:3 portrait (1000 × 1500); a plain mockup or slideshow
is square (1000 × 1000), because the shop's square mockups are already cropped tight for Etsy
and a 2:3 crop of them cut into the shirt. No pin has **a headline, call to action or price on
it**: 42 of 48 top Etsy shirt pins in the research carry no text. A small shop logo sits in the
top left. There are five patterns, from the layout research (spikes, S4):

| Pattern | Made by | What it is |
|---|---|---|
| **Model shot** | AI scene | A person wearing the shirt in a setting |
| **Flat lay** | AI scene | The shirt laid flat with one prop |
| **Plain mockup** | The app | One of the listing's own mockup photos, square, above its colour label |
| **Artwork alone** | The app | The print file on a flat colour |
| **Slideshow** | The app | A short video of the listing's images |

**The weekly mix** at 7 pins: 4 app-made (plain mockup or artwork alone), 2 AI scenes and 1
slideshow, scaled for other counts. With *Auto-adjust from clicks* on, the mix shifts toward
the types that earn more clicks, under the same rules as the balance. Off, the seller sets AI
scenes and videos a week with steppers and the rest are app-made.

**AI scenes** use Kittl, with a monthly budget in Settings (default 15 a month). Each new or
remade scene uses one. When the month's budget is used up, the week's AI-scene slots get
app-made pins until the budget renews on the 1st. (A Kie fallback was dropped for now.)

## Wording

Each pin has a **title** (up to 100 characters) and a **description** (up to 500), written for
Pinterest search: the phrases people type, not the shop's voice.

The app keeps 3–5 **title and description variants** per listing. A Pinterest SEO step writes
them from the listing's Etsy title and tags plus Pinterest's own search suggestions, the first
time a listing is pinned or when its variants are used up. A repeat pin of a listing uses a
variant it hasn't used before. In review the seller can pick another variant or edit the text.

## Boards

Each pin goes on one board. While building the batch the agent matches each pin to one of the
account's existing boards by occasion, section and keywords, or proposes a new board named the
way people search ("Valentines Day Shirts"). It prefers existing boards and proposes a new one
only when several listings fit the theme, so boards don't multiply. A proposed board shows a
**New board** tag, and is created only when its first pin posts. The seller can change any
pin's board in review, including naming a new one.

## Links

Each pin links to its listing through the shop's **Share & Save** address
(`https://naturallyinkedstudio.etsy.com/listing/<id>`), so sales from it earn the Share & Save
fee discount. The seller joined Share & Save on 2026-12-20. Pinterest turns these into Rich
Pins with the listing's price (spikes, S2).

## Review

The push opens the week. For each pin the seller can:

- **Approve** or **Skip** it, one pin at a time (Pinterest's developer guidelines say the seller
  must choose each pin to be published, so there is no Approve all);
- **Change image**: another of the listing's mockups, another background colour, artwork alone,
  or an AI model shot or flat lay (with an **Edit prompt** step); app-made changes appear at
  once, an AI scene within a few minutes;
- **Edit text**, or pick another title and description variant;
- change its **board**;
- **move** it to another day (drag on desktop, drag by the handle on a phone);
- **Remove** it, which empties the day; an empty day can be **filled** with any listing, which
  gets an app-made pin.

Each pin shows why it was picked ("Seasonal · New Years Eve in 3 days") and its type.

**Deadline:** if pins are still waiting on Sunday at 6 pm, a reminder push goes out. A pin
still not approved when its posting time arrives is dropped. Nothing posts by default.

## Posting

Approved pins are posted to Pinterest each at its day and time. Until Pinterest grants API
access, posting works like this (proven in spikes, S3):

1. The pins' images and videos are published to a public GitHub Pages site the shop owns
   (`naturallyinkedstudio-pins`), because Pinterest fetches the media from a URL.
2. An agent uploads a CSV of the pins in the seller's Chrome, on Pinterest's **Bulk create
   Pins** page, with each pin's publish time. Pinterest schedules them.
3. An agent checks that every pin was scheduled: first within a minute or so, then with longer
   waits (up to about 3 h 40 min) while any is still missing. A pin that failed, or never
   appeared, sends a push and goes back to approved, so it is posted on the next try.

This needs the PC on, with Chrome open and signed in to Pinterest. If an upload fails, the app
says so and tries again on its next run. Media older than 4 weeks is deleted from the Pages site
(Pinterest keeps its own copy once the pin is made).

When API access arrives (applied 2026-12-20, denied 2026-12-23; the seller will ask for a re-review), posting moves to the API and
this part is rewritten under the rules in the technical design's "When the API arrives". That is not part of this feature.

## After posting

A pin's status goes **To review → Approved → Scheduled → Posted** (or **Skipped**, **Failed**).
Each Monday the app reads, from Pinterest in the seller's Chrome:

- each posted pin's Pinterest link;
- impressions, saves and outbound clicks per pin;
- the account's current boards.

**Pin stats** shows pins, impressions, outbound clicks and saves (in that order) for a chosen
range (last week, last month, last 3 months, last year, custom dates), a bar chart of clicks,
and an inset with clicks per pin. Until the API arrives the numbers are weekly, not daily.

## Notifications

On the existing iPhone push (Admin → Notifications gets a **Pinterest** switch):

| Push | When | Opens |
|---|---|---|
| "Next week's 7 pins are ready" | The agent finishes, or its 60 minutes run out ("5 of 7 ready, 2 days to fill") | The week |
| "3 Pinterest pins still to review" | Sunday 6 pm, if any wait | The week |
| "A Pinterest pin didn't post" | The check after an upload finds a failure, or an upload fails | That pin |

## Where it works

- **Desktop** (direction A from the mockups): the week as a list on the left and the selected
  pin in a panel on the right.
- **Phone** (direction B): the week as a list like the listing editor's images list, and a
  full-screen pin page that swipes between pins. Swiping only moves between pins; Approve and
  Skip are buttons.
- The page is **Pinterest** in the sidebar, and under **More** on a phone, with four tabs: **Pins** (every
  week under way: this week's pins still to post, over next week's once it is built), **This
  Year**, **Pin stats**, **Settings**.

## Out of scope

- Posting through the Pinterest API (after access is granted, a follow-up).
- Instagram.
- Idea pins, carousels with several listings, and text overlays.
- Promoted (paid) pins.
- A Kie fallback for AI scenes.
- Personalised designs (the shop doesn't sell them).
