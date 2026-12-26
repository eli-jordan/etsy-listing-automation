# Weekly Pinterest pins technical design

Status: written 2026-12-21 against `main` at `0ca1e1afb`, from the grilling session of the same
day. The [spec](spec.md) owns what the feature does, the [interactions document](interactions.md)
owns the screens, and the [plan](plan.md) owns the delivery order. This document owns how it is
built. [ADR-0079](../../adr/0079-build-pinterest-pin-weeks-with-an-agent-and-post-by-bulk-csv.md)
records the main choice: an agent in one T3 thread per week does the judgement work (picking,
wording, boards, AI scenes, Chrome), and the app owns the rules, the records, the rendering and
the review.

## Words

**Listing batches** already exist in the app (`batches`, `batch_rows`, the Batches page). To
keep the two apart, code and records call a week of pins a **pin week**, never a batch:

| Term | Means |
|---|---|
| **Pin week** | The pins for one Monday–Sunday, with its T3 thread. Id: the Monday's ISO date, `2026-12-28`. |
| **Slot** | One posting time in a pin week: a date and a time. A slot holds at most one pin. |
| **Pin** | One Pinterest pin: a listing, a pattern, its media, wording and board. |
| **Shortlist** | The listings the app allows for a pin week, each with its reasons. |
| **Turn** | One message the app sends into the pin week's thread: build, remake, post, verify or read back. |
| **Occasion** | An entry on This Year. |

The UI still says "next week's pins"; only identifiers avoid "batch".

## What the spikes showed

From [spikes.md](spikes.md):

- **S1 (API):** developer app 1658836 is waiting for Trial access. The token generator gives
  read scopes only, and every production call with it returned 401 "consumer type is not
  supported". The sandbox also needs Trial. Nothing in this design calls the API.
- **S2 (links and Rich Pins):** any `https://naturallyinkedstudio.etsy.com/...` URL counts for
  Share & Save. The Rich Pin check is due on or after 2026-12-22.
- **S3 (CSV posting):** media pushed to the GitHub Pages repo `eli-jordan/naturallyinkedstudio-pins`
  is served with the right content types within about 2 minutes. Settings → Bulk create Pins
  (`/settings/bulk-create-pins`) takes a CSV with `Title, Media URL, Pinterest board, Thumbnail,
  Description, Link, Publish date, Keywords`; the publish date is ISO with no time zone, read as
  UTC (a `19:00:00` row published at 19:07 UTC); a board that doesn't exist is created; processing takes about 2 hours and
  errors arrive by email.
- **S4 (layouts):** patterns 1–4 (model shot, flat lay, plain mockup, artwork alone), no text,
  small logo top left. `LayerRenderer` drew 1000 × 1500 graphic components with no base.
- **S5–S9:** Kittl Nano Banana makes a 2:3 2K scene for 20 tokens; PyAV's bundled libx264
  encodes an H.264 MP4 that iPhone Safari plays; the other spikes passed (details in the file).

## Shape

```mermaid
flowchart LR
  subgraph App[etsy-listings server]
    J1[pinterest_build job] --> SL[shortlist]
    SL --> W[(state.db: pinterest_weeks, pinterest_pins, ...)]
    J2[pinterest_turns job] --> T[T3Client]
    API[/api/pinterest/*/] --> W
    API --> RQ[render queue]
    RQ --> M[.state/pinterest/WEEK/media]
    J3[pinterest_signals job] --> C[(cache.db: pinterest_signals)]
    SL --> C
    SL --> Y[pinterest.yaml]
    PUSH[core/push deliver]
  end
  T -->|t3 thread start / send| TH[T3 thread per pin week]
  TH -->|etsy-listings pinterest ...| API
  TH -->|Kittl MCP| K[Kittl]
  TH -->|Claude in Chrome| P[pinterest.com]
  TH -->|git push| GH[GitHub Pages: naturallyinkedstudio-pins]
  P -->|fetches media| GH
  UI[Pinterest page] --> API
```

## Modules

| Path | Holds |
|---|---|
| `core/config/pinterest.py` | The `pinterest.yaml` models: settings, occasions, rules |
| `core/pinterest/occasions.py` | Occasion dates for a year, the active window, listing matching |
| `core/pinterest/signals.py` | Units sold from orders; Etsy creation date, views and favourites from the cache |
| `core/pinterest/shortlist.py` | Eligibility, reasons, the balance and the shortlist |
| `core/pinterest/slots.py` | A pin week's slots from the schedule settings |
| `core/pinterest/model.py` | `PinWeek`, `Pin`, statuses and their transitions (Pydantic) |
| `core/pinterest/store.py` | `PinterestStore` over the state tables |
| `core/pinterest/render.py` | Plain mockup crop, artwork alone, the logo, AI scene intake |
| `core/pinterest/video.py` | The slideshow (PyAV) |
| `core/pinterest/csv.py` | The bulk-create CSV |
| `core/pinterest/adjust.py` | Auto-adjust of the balance and the mix |
| `core/application/pinterest/weeks.py` | Building a week, turns into its thread, the review actions |
| `core/application/pinterest/jobs.py` | The timed jobs |
| `server/api/pinterest.py` | Routes for the UI and for the CLI |
| `cli/pinterest.py` | The `etsy-listings pinterest` Typer group (a thin HTTP client, like `cli/design.py`) |
| `src/ui/src/pages/pinterest/` | The Pinterest page |
| `.claude/skills/pinterest-week/` | The agent's skill: one section per turn kind |
| `.claude/skills/pinterest-seo/` | The SEO variants skill |

`core/pinterest` depends on `core/config`, `core/workspace`, `core/layers` and `core/orders`
(read only); never on `server` or `application`. The pin-week application module is the only
user of `T3Client` and `core/push` here.

## Configuration: `pinterest.yaml`

Seller-edited YAML at the workspace root, beside `settings.yaml` (ADR-0078: seller-edited files
stay YAML). It is read and written through the workspace settings pattern with comment-preserving
edits (ADR-0055). A missing file means the defaults, and the seeded occasions (the prototype's twelve plus the
Creative Seller Yearly Niche Calendar's dated events and seasons) are written on the first save.

```yaml
schedule:
  pins_per_week: 7            # 1-14
  days: [mon, tue, wed, thu, fri, sat, sun]
  post_at: "20:00"            # US Eastern; "20:00" | "12:00" | "09:00"
  second_pin_at: "12:00"      # above 7 a week
  prepare: sat-09:00          # sat-09:00 | sun-09:00 | fri-18:00, local time
balance:
  auto: true
  shares: {seasonal: 60, new: 20, best: 20}   # used when auto is false
mix:
  auto: true
  scenes_per_week: 2          # used when auto is false
  videos_per_week: 1
scenes:
  monthly_budget: 15
agent:                         # defaults copied from custom_designs.design_runs on first save
  t3_project: null
  provider: null
  model: null
  options: {}
  timeout_minutes: 60
posting:
  pages_repo: eli-jordan/naturallyinkedstudio-pins
  pages_url: https://eli-jordan.github.io/naturallyinkedstudio-pins/
  pages_clone: null            # local clone the agent pushes from; asked once by the skill
  link_base: https://naturallyinkedstudio.etsy.com/listing/
  account_time_zone: America/New_York   # zone of the dates verify and readback compare
logo: common-media/pinterest-logo.png
occasions:
  - id: valentines
    name: Valentine's Day
    rule: {kind: fixed, month: 2, day: 14}
    lead_days: 45
    sections: [Valentine's Day]
    keywords: [valentine, valentines, galentine]
    always: []
    never: []
```

Rule kinds: `fixed` (month, day), `nth_weekday` (month, weekday `mon`–`sun`, n where -1 is
last, and `offset_days`, so Black Friday is the 4th Thursday in November plus one), `easter`
(Western Easter Sunday, computed), `month` (month; the occasion's day is the month's last day).

## Occasions and matching

- `occurrences(occasion, year)` gives the occasion's day (or month span). The **active window**
  is `[day - lead_days, day]`, or `[first of month - lead_days, last of month]` for `month`.
- An occasion is **in season for a pin week** when its active window overlaps the week.
- A listing **matches** an occasion when any holds, then `never` removes it:
  - its `etsy.section` (from `listing.yaml`) is in `sections`;
  - a keyword matches its title or one of its tags as whole words, case-insensitive;
  - it is in `always`.
- The occasion's match count (This Year rows) and list (its detail view) come from the same
  function over the listing index, so they can't drift from what the shortlist uses.
- **Suggest sections and keywords** is a synchronous T3 call (`T3Client.start_and_wait` with a
  schema), the way the SEO `T3Provider` already works: the shop's section names and a sample of
  titles in, `{sections, keywords}` out.

## Signals

**Units sold:** a query over the `orders` table: each order item's Etsy `listing_id`, quantity,
and the receipt's creation time, for the last 90 days. Workspace listings map to Etsy ids
through each listing's lockfile (`remote` holds the Etsy listing id after a deploy).

**Creation date, views, favourites:** a new `pinterest_signals` table in `cache.db`
(disposable, like the other caches in ADR-0078):

```
pinterest_signals(listing_id INTEGER PRIMARY KEY, created_at INTEGER, views INTEGER,
                  favourites INTEGER, fetched_at INTEGER)
```

Filled by the daily `pinterest_signals` job from `GET /v3/application/shops/{shop_id}/listings/active`
(paged, 100 a page), which returns `original_creation_timestamp`, `views` and `num_favorers` on
the shop's own listings. It reuses the Etsy client's paging and the `MarketCandidate` field
handling; a listing missing from the response is not active.

## The shortlist

`build_shortlist(week, settings, occasions, listings, signals, store) -> Shortlist`:

1. **Eligible:** deployed (has an Etsy listing id), active in `pinterest_signals`, and no pin of
   it `scheduled` or `posted` with a slot in the 28 days before the week's Monday.
2. **Reasons:** `seasonal` (with the matching in-season occasions and days until each), `new`
   (created in the last 60 days), `best` (units sold in 90 days ≥ 1).
3. **Rank** within each reason: seasonal by nearest occasion day, then units sold; new by
   creation date, newest first; best by units sold, then views, then favourites.
4. **Quotas:** slots × the balance shares, rounded with the largest remainder; a reason short of
   listings passes its spare quota to the next reason in the order seasonal → best → new.
5. **Size:** 3 × slots, taken by quota from each reason's ranking; a listing in two reasons is
   taken once, under its first reason in that order, with both reasons recorded.

It is written to the run folder as `shortlist.json` (listing name, Etsy id, title, section,
tags, reasons with their detail, units, the listing's mockup images and design file, and its
unused SEO variants) and kept on the `pinterest_weeks` row. `pin add` rejects a listing that
isn't on it. A seller **fill** may use any eligible listing.

## Data model

Four tables in `state.db`, added by `_migrate_state_v5` (they follow ADR-0078: key columns plus
a Pydantic `payload_json`):

```
pinterest_weeks(id TEXT PRIMARY KEY,           -- Monday, ISO date
                status TEXT NOT NULL,           -- building | ready | running | done
                thread_id TEXT, created_at TEXT NOT NULL, payload_json TEXT NOT NULL)
pinterest_pins(id TEXT PRIMARY KEY,             -- <week>-<n>
               week_id TEXT NOT NULL, slot_at TEXT,   -- ISO local datetime, NULL when removed
               listing_name TEXT NOT NULL, status TEXT NOT NULL, payload_json TEXT NOT NULL)
pinterest_boards(name TEXT PRIMARY KEY, payload_json TEXT NOT NULL)
pinterest_seo(listing_name TEXT PRIMARY KEY, payload_json TEXT NOT NULL)
```

Indexes: `pinterest_pins(week_id)`, `pinterest_pins(listing_name, status)`.

**`PinWeek` payload:** slots (date-times), the shortlist, the current turn (`kind`, `sent_at`,
`deadline`), the build's `ready_at` and whether it timed out, uploads (CSV path, sent time,
pin ids, verify due time), and the reminder's sent time.

**`Pin` payload:**

| Field | Notes |
|---|---|
| `pattern` | `model`, `flatlay`, `mockup`, `artwork`, `video`; the type follows from it |
| `source` | What the media is made from: `{mockup: <image path>}`, `{artwork: <design path>, colour: <hex>}`, `{scene: <file>, prompt: <text>}`, `{slides: [<image paths>]}` |
| `media` | Rendered file under `.state/pinterest/<week>/media/`, its cover for a video, `render: pending / done / failed`, `render_error` |
| `reasons` | As on the shortlist, shown as "Why this pin" |
| `title`, `description`, `variant_id` | `variant_id` is null after a hand edit |
| `board`, `new_board` | `new_board` until the board appears in `pinterest_boards` |
| `link` | The Share & Save URL, from `posting.link_base` and the Etsy id |
| `pinterest_id`, `url` | From the verify turn or the read-back |
| `error` | Why it failed |
| `stats` | Read-back snapshots: `{read_at, range_end, impressions, saves, outbound_clicks}` |
| `history` | Replaced sources, so remakes count against the scene budget |

**Pin statuses:**

```mermaid
stateDiagram-v2
  [*] --> pending: pin add / fill
  pending --> approved: Approve
  pending --> skipped: Skip
  skipped --> pending: Undo
  approved --> pending: Undo
  approved --> uploading: posting turn takes it
  uploading --> scheduled: verify finds it
  uploading --> approved: verify or upload fails (push)
  scheduled --> posted: slot time passes
  pending --> dropped: slot time passes
  approved --> dropped: slot time passes before upload
  pending --> removed: Remove
  approved --> removed: Remove
```

`posted` is set by the `pinterest_turns` job when a scheduled pin's slot time passes; its link
arrives with the next read-back (spec: links within a week until the API).

**`pinterest_boards` payload:** Pinterest's board URL, pin count, `seen_at`. Written by the
read-back and verify turns; a CSV that creates a board adds it at verify.

**`pinterest_seo` payload:** a list of `{id, title, description, keywords, created_at,
used_at}`. A pin's variant is marked used when the pin is uploaded.

**Scene budget:** a `KV_PINTEREST_SCENES` key in `kv_state`, `{month: "2026-12", used: 4}`,
incremented when an AI scene is accepted by `pin add` or `pin replace`, reset when the month
changes. The brief and the Settings meter read it.

## Media and rendering

All media for a week lives under `.state/pinterest/<week>/media/<pin id>.jpg` (or `.mp4` plus
`<pin id>-cover.jpg`). Files stay on disk per ADR-0078; the daily retention job deletes weeks
older than 8 weeks.

**The render queue** is one in-process worker thread started in the server lifespan, fed by
`pin add`, `pin replace`, review image changes and fills. A pin shows `render: pending` until it
finishes; the routes return before the render. A failure sets `render_error`, which the next
CLI call from the agent includes in its answer, and which the review shows on the pin.

| Pattern | Render |
|---|---|
| **Plain mockup** | Take the chosen 2048 × 2048 gallery mockup from the listing's renders and drop its bottom 10%, where every template photo draws its colour's name. Crop the largest square of the rest (1843 × 1843, about 5% off each side), centred horizontally on the template's print-area centre and clamped to the image. Fail with "the crop cuts the print" if the print area isn't inside the square. Resize to 1000 × 1000. |
| **Artwork alone** | The listing's print file on a flat colour (default: the shirt colour of its lead mockup) at 1000 × 1500, scaled to fit 70% of the width and 60% of the height, centred slightly above middle. |
| **AI scene** | The agent's file (`--image`): checked to be 2:3 within 1% and at least 1000 px wide, then resized to 1000 × 1500. |
| **Slideshow** | `video.py`: 4–6 of the listing's gallery images, each cropped like a plain mockup, 2.5 s each with a 0.4 s cross-fade, 1000 × 1000, 30 fps, H.264 (PyAV's libx264), `yuv420p`, `+faststart`, no audio. The cover is the first slide. |

Pins made from gallery mockups (plain mockup, slideshow) are square and keep nearly the whole
mockup, while AI scenes and artwork alone are 2:3. The shop's square mockups are already cropped
tight for Etsy, so a 2:3 window of them cut into the shirt (the seller's decision, 2026-12-21).
The review frames each pin in its own shape.

Every image pattern then gets the logo through `LayerRenderer`: a `RenderJob` at the image's own
size with the rendered image as `base` and one image layer, the `logo` file at 120 px, 40 px from the top and left
(the S3 pin's placement). JPEG, quality 90. Video frames get the same logo before encoding.

## Building a pin week

The `pinterest_build` job runs every 5 minutes. When the `prepare` time for the coming week has
passed and no `pinterest_weeks` row exists for it, it:

1. works out the slots (`slots.py`): `pins_per_week` over the chosen days, extra pins at
   `second_pin_at` above 7, each slot a local datetime in US Eastern;
2. builds the shortlist;
3. writes the run folder `.state/pinterest/<week>/run/`: `brief.txt`, `shortlist.json`,
   `boards.json` (from `pinterest_boards`), `mix.json` (slots per pattern type from the mix,
   scenes left this month);
4. inserts the week as `building` and starts its thread with `T3Client.start_thread`, using the
   `agent` settings and the title "Pinterest pins · Dec 28 – Jan 3". The brief first asks the
   agent to put the thread in the T3 group "Listings • Pinterest" (`PIN_GROUP_INSTRUCTIONS`; the
   `t3` CLI has no grouping flag);
5. sets the current turn `build` with a deadline of `agent.timeout_minutes`.

The brief is short, like the design-run brief: it names the `pinterest-week` skill, the turn
(`build`), the week id, the run folder and the commands. Everything else is in the files.

When the month's scenes are used up, `mix.json` gives the AI-scene slots to app-made patterns
(spec: no Kie fallback for now).

### The CLI

`etsy-listings pinterest` is a thin HTTP client to the running server
(`ETSY_LISTINGS_SERVER`, default `http://localhost:8000`), like `cli/design.py`. Every command
prints JSON: `{ok, pin?, errors[], render_errors[]}`.

| Command | Does |
|---|---|
| `pin add --week W --slot N --listing L --pattern P [--mockup PATH] [--colour HEX] [--image FILE --prompt TEXT] --title T --description D [--variant ID] --board B [--new-board]` | Adds a pin to an empty slot, validates it, queues its render |
| `pin replace PIN ...` | Same fields; replaces the pin's source and media (remakes), keeps its slot and status `pending` |
| `week ready --week W` | Ends the build: status `ready`, push "Next week's N pins are ready" |
| `week uploaded --week W --pins IDS` | Ends a posting turn: those pins become `uploading`, the first verify due in 20 s |
| `week verified --week W --file F` | Ends a verify turn: per pin `scheduled` (with `pinterest_id` when seen) or `failed` with an error; boards seen |
| `week readback --week W --file F` | Ends a read-back turn: pin URLs, stats snapshots, the account's boards |
| `seo show LISTING` / `seo set LISTING --file F` | Reads or replaces a listing's variants |
| `turn failed --week W --reason TEXT` | The agent can't finish a turn (Chrome signed out, Pages push refused) |

**Validation in `pin add` / `pin replace`:** the slot exists and is empty (or is the pin's own),
the listing is on the shortlist, the pattern is allowed by `mix.json` (with the scene budget
left for AI patterns), the source exists in the workspace (a mockup from the listing's gallery,
a design file of the listing, at least 4 gallery images for a slideshow, which opens on
`--mockup` when given and takes up to 6), the title is 1–100 characters and the description 1–500, the
board is non-empty, and `--new-board` is set exactly when the board isn't in
`pinterest_boards`. Every failure is returned at once, per field.

### Timeout

The `pinterest_turns` job runs every minute. A `build` turn past its deadline marks the week
`ready` with `timed_out: true` and pushes "5 of 7 pins ready, 2 days to fill". A later
`week ready` from the agent is accepted and does nothing more.

## Review

The UI reads and writes through `/api/pinterest/*`. Every write returns the updated pin or week,
so the page doesn't refetch.

| Route | Does |
|---|---|
| `GET /api/pinterest/weeks` | Every week `building`, `ready` or `running`, the earliest first, each with its pins, slots and empty slots; empty before the first build |
| `GET /api/pinterest/weeks/{id}` | A given week (Pin stats links to past weeks) |
| `PATCH /api/pinterest/pins/{id}` | `status` (approve, skip, undo, remove), `title`, `description`, `variant_id`, `board`, `new_board` |
| `POST /api/pinterest/pins/{id}/move` | `{slot}`: to an empty slot, or swap with the slot's pin; posted and uploading pins don't move |
| `POST /api/pinterest/pins/{id}/image` | App-made change: `{pattern: mockup, mockup}` or `{pattern: artwork, colour}`; re-renders |
| `POST /api/pinterest/pins/{id}/remake` | AI change: `{pattern: model or flatlay, prompt?}`; sends a `remake` turn; the pin shows "Remaking" |
| `POST /api/pinterest/weeks/{id}/fill` | `{slot, listing}`: an app-made plain-mockup pin, wording from the listing's next unused variant or its Etsy title, board matched by the same rules the skill uses (section and keyword overlap with board names), else `new_board` with the section's name |
| `GET /api/pinterest/weeks/{id}/listings?q=` | Eligible listings for a Fill in that week, its shortlist first |
| `GET /api/pinterest/options/{pin}` | The listing's mockups, colours and variants for Change image and the wording list |
| `GET/PATCH /api/pinterest/settings`, `GET /api/pinterest/occasions` (This Year's rows: next occurrence, active, match count, the shop's sections), `GET/PUT/DELETE /api/pinterest/occasions/{id}` | `pinterest.yaml` |
| `GET /api/pinterest/occasions/{id}/listings` | The occasion's matches, with Always and Never |
| `POST /api/pinterest/occasions/suggest` | Suggest sections and keywords |
| `GET /api/pinterest/stats?from=&to=` | Totals, the clicks series and clicks per pin |

Remakes and turns: a `remake` turn names the pin, the pattern and the seller's prompt; the agent
generates in Kittl and calls `pin replace`. Several remakes queue as several turns (`t3 thread
send` queues behind a running turn).

The OpenAPI schema is exported and the UI client regenerated as for every other route.

## Posting

The `pinterest_turns` job sends a **post** turn when a week has `approved` pins whose slot is
more than 3 hours away, no post or verify turn is in flight, and the last approval was more than
10 minutes ago (so a run of approvals goes in one upload). Pins less than 3 hours from their slot
are dropped with a reason (Pinterest needs time to process the CSV).

Before sending it, the app writes `.state/pinterest/<week>/run/upload-<n>.csv` with one row per
pin:

| Column | Value |
|---|---|
| Title | The pin's title |
| Media URL | `pages_url` + `media/<week>/<pin id>.jpg` (or `.mp4`) |
| Pinterest board | The board name |
| Thumbnail | For a video, `pages_url` + `media/<week>/<pin id>-cover.jpg` |
| Description | The description |
| Link | The Share & Save link |
| Publish date | The slot as ISO local datetime with no zone, in UTC, the zone Pinterest reads zone-less dates in |
| Keywords | The SEO variant's keywords, comma-separated |

The post turn tells the agent, through the `pinterest-week` skill, to:

1. copy the listed media files into the Pages clone under `media/<week>/`, delete
   `media/<older week>/` folders more than 4 weeks old, commit and push with the shell's own git
   credentials (the app never holds a GitHub token);
2. wait until every Media URL returns 200 (Pages takes about 2 minutes);
3. upload the CSV on Bulk create Pins in Chrome;
4. run `etsy-listings pinterest week uploaded`.

After `uploaded`, the job sends **verify** turns with backoff (`VERIFY_BACKOFF`: 20 s, then
1, 10, 30, 60 and 120 minutes between checks; the turns job's minute tick sets the floor): the
agent opens the account's scheduled pins in Chrome, matches them to the upload's pins by title
and board, and runs `week verified`. A pin not there yet is `missing` and stays `uploading` for
the next check; the upload records its `checks`. A failed pin, or one still missing at the last
check (about 3 h 41 min after the upload), goes back to `approved` with its error and a push;
the next post turn retries it if its slot is still more than 3 hours away. The seller chose the
backoff on 2026-12-21, when the first real upload's pins appeared within minutes.

A turn the agent can't finish ends with `turn failed`: push "Pinterest posting needs you" with
the reason; the job retries the turn on its next eligible run (the spec's "tries again on its
next run").

## Read-back and stats

Every Monday at 9 am local the job sends a **readback** turn to the latest week's thread (the
previous week's thread when the new week hasn't started one). The agent, in Chrome:

1. reads the profile's boards (names, URLs, pin counts);
2. exports or reads Pinterest Analytics for the last 4 weeks per pin (impressions, saves,
   outbound clicks), and finds each pin's URL on its board;
3. matches them to this app's `scheduled` and `posted` pins of the last 4 weeks by title, board
   and date;
4. runs `week readback --file` with what it found.

Stats are snapshots per pin per read-back (`stats`), so Pin stats can only show weekly bars
until the API arrives. The UI's range dropdown works on whole weeks; daily bars are disabled
with a note.

## Auto-adjust

After each read-back `adjust.py` runs over pins posted in the last 8 weeks:

- **Balance:** outbound clicks per pin for each reason (a pin with two reasons counts half to
  each). If the total is at least 20 clicks, each share moves toward the clicks-per-pin
  proportions by at most 10 points, clamped to 10–70, then normalised to 100.
- **Mix:** the same over pin types (app-made, AI scene, video), turned into slots per week for the
  current pins per week, at least one app-made.

The results are written to `kv_state` (`KV_PINTEREST_AUTO`) with the reason text the Settings
tab shows ("Seasonal pins earned 3× the clicks of best sellers in 8 weeks"). `pinterest.yaml`
keeps only the hand-set values.

## Notifications

A new `pinterest` kind in the notification settings (Admin → Notifications), on by default.
Pushes go through `core/push/sender.deliver` to every device, from the pin-week module:

| Push | Sent by | `path` |
|---|---|---|
| Ready / ready with empty days | `week ready`, the build timeout | `/pinterest` |
| Still to review | `pinterest_turns`, Sunday 6 pm local, once per week, if any pin is `pending` | `/pinterest` |
| Didn't post / needs you | verify failure, `turn failed` | `/pinterest/pin/<id>` or `/pinterest` |

## Timed jobs

All through the existing `Scheduler` and `JobGate` (ADR-0067), registered with the server jobs:

| Job | Every | Does |
|---|---|---|
| `pinterest_build` | 5 min | Builds the coming week once its prepare time has passed |
| `pinterest_turns` | 1 min | Build timeout, post and verify turns, `scheduled → posted`, `dropped`, the Sunday reminder, the Monday read-back |
| `pinterest_signals` | daily | Refreshes `pinterest_signals` from Etsy |

Retention of old week folders joins the existing daily `retention` job.

## The agent skills

**`pinterest-week`** has one section per turn kind (`build`, `remake`, `post`, `verify`,
`readback`) and the rules the agent can't get from the files:

- the four patterns, when to use each, and how to write a Kittl prompt for a model shot or a flat
  lay with the listing's print as the reference image (Nano Banana, 2:3, 2K);
- checking an AI scene before submitting: the print undistorted and legible, one shirt, no
  extra text; one retry, then fall back to an app-made pattern;
- spreading the week: no two pins of the same occasion or style back to back, the occasion
  closest to its day first;
- choosing a board: prefer `boards.json`, propose a search-style name only when several
  shortlisted listings share the theme;
- wording: use an unused SEO variant; when a listing has none, run the `pinterest-seo` skill
  first;
- the Chrome steps for posting, verifying and reading back, and what to do when signed out.

**`pinterest-seo`** writes 3–5 variants for a listing: start from its Etsy title and tags, type
the main phrases into Pinterest's search box in Chrome and keep the suggestions that fit, write
titles of up to 100 characters and descriptions of up to 500 that lead with the phrase, then
`etsy-listings pinterest seo set`.

## Simulator and tests

- **Simulator:** `simulator` seeds a `ready` pin week with seven pins (one of each pattern, one
  with a new board, one failed) from the sim workspace's listings, rendered by the real
  renderers, and uses a fake T3 client that records turns instead of starting threads. The
  seller can click through review on the simulator port.
- **Integration tests** drive the real server through `cli/pinterest.py` with the existing fake
  T3 client playing the agent: build → `pin add` × N → `week ready`; validation errors; timeout;
  review actions; the CSV content for a fixture week; post → uploaded → verified (success and
  failure); read-back and auto-adjust; the scene budget across a month change.
- **Unit tests:** occasion dates (Easter, nth weekday, last weekday, month), active windows,
  matching, slots above 7 a week, shortlist quotas and spill-over, crop geometry and the "cuts
  the print" failure.
- **Browser tests:** the desktop week, the panel tabs, drag to swap, the board picker, This
  Year's form, Settings' split bar; the phone list, reorder, swipe to remove, the pin page.
- Nothing in CI reaches Pinterest, Kittl, GitHub Pages or a real T3 thread.

## Security and privacy

- Media on GitHub Pages is public by design: it is what the pins show.
- No Pinterest or GitHub credential is stored by the app. Chrome holds the Pinterest session;
  the agent's shell holds git credentials.
- The CSV and briefs carry no buyer data: pins are about listings only.

## When the API arrives

Out of scope until Pinterest grants access. The posting and read-back code in this design gets
rewritten rather than abstracted now (the seller's call, 2026-12-21). The rules below come from
the Pinterest policy review of 2026-12-23 and the seller's answers to it.

- **Only the app calls Pinterest.** OAuth with the loopback redirect Etsy uses (ADR-0026). The
  token is stored like the Etsy token, outside git, with a refresh job. Agents and the pin-media
  repo never see it. Scopes: `boards:read`, `boards:write`, `pins:read`, `pins:write`, plus
  `user_accounts:read` only if account-level stats are read.
- **Posting.** Create Pin (`POST /v5/pins`) has no future-publish field (checked 2026-12-21 and
  2026-12-23), so a job creates each `approved` pin at its slot time. A pin with `new_board` gets
  its board created first (`POST /v5/boards`). The week page shows the new board before the
  seller approves the pin, so the board is the seller's choice too. Video goes through
  `POST /v5/media` first. Pins are approved one at a time: Pinterest's developer guidelines say
  the user must choose each pin to be published, so there is no Approve all.
- **AI scenes are declared.** The posting job fills Create Pin's `ai_disclosures` on `model` and
  `flatlay` pins. The reference doesn't list its values yet; check them when building.
- **Stats aren't stored.** The guidelines forbid storing information from the API except campaign
  analytics, and don't mention organic pin stats. Until Pinterest confirms in writing that
  keeping the account's own pin stats is allowed, the app reads them live from
  `GET /v5/pins/{id}/analytics`, which looks back at most 90 days. The weekly plan needs about
  4 weeks. Pin stats and This year show only what the 90-day window holds.
- **The agent gets a ranking, not stats.** Data from the API may not be shared with third
  parties, and the weekly agent runs on an outside AI service. The app scores each listing and
  each pattern from clicks and saves into strong, average or weak, and the brief carries that
  ranking and the board names, never raw Pinterest numbers.
- **Deletion.** When the seller disconnects Pinterest, or access is removed, the app deletes the
  token and any Pinterest data within 30 days (Developer and API terms §4.4). The token is
  backed up like the other sign-in keys (the seller's call, 2026-12-23). The privacy policy says
  keys are stored on an encrypted drive and kept private, and doesn't mention backups.
- **Chrome steps go.** Posting, verifying and read-back move to the API. They are not kept as a
  fallback.
- **Volume.** Seven pins a week and one daily stats read sit far below Trial's 1,000 calls a day
  and 300 writes a day.
