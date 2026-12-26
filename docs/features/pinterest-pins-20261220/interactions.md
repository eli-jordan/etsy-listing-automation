# Weekly Pinterest pins interactions and prototype reference

Status: design agreed 2026-12-20 over six rounds of the seller's feedback on a clickable
prototype. This document records the behaviour a screenshot can't explain and says which
prototype code to copy. The [spec](spec.md) owns what the feature does and the
[technical design](technical-design.md) owns the API; where this document disagrees with the
spec, the spec wins and this document is corrected.

## The mockup

The UI mockup is a **clickable prototype inside the real app shell**, on the branch
`feat/pinterest-pin-prototypes-1` (commit `70121c41b`), in
`src/ui/src/pages/pinterestPrototype/`. Its data and every action are fake and in memory
(`store.ts`). Screenshots of its final state are in [mockups/](mockups/):

| Screenshot | Shows |
|---|---|
| [desktop-01-next-week-pin](mockups/desktop-01-next-week-pin.png) | Next week on a desktop: the week list and the Pin tab |
| [desktop-02-pin-details](mockups/desktop-02-pin-details.png) | The Details tab: why, Change image, Edit text, variants, link, board, time, day chips |
| [desktop-03-new-board](mockups/desktop-03-new-board.png) | A pin whose board is a proposed **New board** |
| [desktop-04-this-year](mockups/desktop-04-this-year.png) | This Year |
| [desktop-05-pin-stats](mockups/desktop-05-pin-stats.png) | Pin stats |
| [desktop-06-settings](mockups/desktop-06-settings.png) | Settings |
| [phone-01-push](mockups/phone-01-push.png) | The ready push (a fake lock screen; don't build it) |
| [phone-02-next-week](mockups/phone-02-next-week.png) | Next week on a phone: the list |
| [phone-03-pin-page](mockups/phone-03-pin-page.png) | A pin's full-screen page |
| [phone-04-this-year](mockups/phone-04-this-year.png) | This Year on a phone |
| [phone-05-settings](mockups/phone-05-settings.png) | Settings on a phone |

To click through it, check out the branch and follow its `README.md` (build, then serve the
build through the simulator with `--static`). Pins, listings and dates in it are fixtures.

**The prototype's README describes rounds 1–4.** Rounds 5 and 6 removed things it still
mentions. Where they differ, this document wins:

- No **Next week** / **This week** tab, which showed one week at a time: the tab is **Pins** and
  shows every week under way (*The weeks on the page*, below; changed 2026-12-26). The
  screenshots predate it.
- No **Remake batch…** button or sheet (removed; may come back later, not in this feature).
- No **AI scene style** or **Leave out** sections in Settings.
- No **Boards and holidays** settings screen: boards are matched per pin (*Board*, below), and
  occasions live on This Year.
- No mix line ("4 app-made · 2 AI scenes · 1 video") on the week, no "Nothing posts until you
  approve it…" note, no "Next week's pins arrive Saturday" banner text.

## What to copy and what not to

- **Copy** (lift the components, rewire them to the API, keep the class names and styles):
  - `pieces.tsx`: `PinImage`, `PinPlayer`, `StatusTag`, `ReasonTag`, `TypeTag`, `WhyChip`,
    `PatternLabel`, `PinFacts` with `BoardField`, `Variants`, `ChangeImageOptions` and
    `PromptForm`, `EditText`, `DayChips`;
  - `DesktopWeek.tsx`: the week list (`Slot`, `CardBody`, `RowActions`), the drag (`useDrag`)
    with its leave and land animations, `PinPanel` with the tab row, `FillPanel`;
  - `PhoneWeek.tsx`: `PhoneWeekList`, `PinRow`, `RowThumb`, `PhonePinPage`, `DecideBar`,
    `ChangeImageSheet` (built on the app's `useReorder`, `SwipeReveal`, `PinnedScreen`,
    `usePager`, `PhoneSheet`);
  - `Year.tsx`: `YearPage`, `OccasionRow`, `OccasionForm`, `RuleFields`, `MatchedDialog`; the
    date maths in `occasions.ts` is a reference for `core/pinterest/occasions.py`, not code to
    keep in the UI;
  - `Remake.tsx`: `SettingsSteering`, `WhatToPin`, `PinTypes`, `AutoSwitch` (the file name is
    historical; only these parts survive);
  - `SplitBar.tsx` (adapted from Admin's market weights; reuse `admin/marketWeights.css` as it
    does);
  - `PinStats.tsx`: `RangePicker`, `ClicksChart`, `WinsInset`, the tiles;
  - `pinterestPrototype.css`, minus rules for the removed parts.
- **Don't copy**: `store.ts` and `data.ts` (fake data and the fake agent), the floating
  **Prototype** control, `PinterestPushPage` (a drawn lock screen), `Remake.tsx`'s
  `RemakeSheet`, `RemakeBar` and `Picker`, `PinterestBoardsPage`, `MixLine`, `WeekDots`, the
  copied design images under `assets/`, and every `PROTOTYPE` marker in `routes.tsx`,
  `AppShell.tsx`, `MoreTab.tsx` and `DashboardPage.tsx` (replace them with the real entries).

## Where it sits

- **Desktop:** **Pinterest** in the sidebar, after **Orders**.
- **Phone:** **Pinterest** under **More**.
- **Dashboard:** while a pin week is `ready` with pins to review, a card above the listing counts:
  "Next week's pins are ready · 7 to review", opening `/pinterest` (`DashboardCard.tsx`).
- **Routes:** `/pinterest` (the week), `/pinterest/year`, `/pinterest/stats`,
  `/pinterest/settings`; on a phone `/pinterest/pin/<id>` (a pin's page) and
  `/pinterest/fill/<week>/<slot>`.

## Page head and tabs

The app's `PageHead` with the title **Pinterest**. There is no Approve all: Pinterest's developer guidelines say the
seller must choose each pin to be published, so pins are approved one at a time.

Tabs (the app's `Tabs`), on both layouts: **Pins**, **This Year**, **Pin stats**, **Settings**.

## The weeks on the page

**Pins** shows every pin week that is building, ready or running, the earliest first, each under
its own heading. Next week's is built on Saturday while this week's last pins still post, so for
the weekend there are two; the rest of the time there is one.

- **The heading** is the week's name and a meta line: "Next week · Dec 28 – Jan 3 · Every day,
  8 pm ET · 0 of 7 approved" (the days part follows the schedule: "Mon, Wed, Fri" for 3 a week).
  A week building or ready is **Next week**, a running one **This week**. A running week whose
  last upload is still being checked once the next one runs is **Last week**.
- **A week with a later one under it** says how many pins are left instead ("Dec 21 – Dec 27 ·
  2 still to post") and folds the days it is done with behind **5 earlier pins**, so today's and
  tomorrow's pins lead straight on to the ones to review. A past pin whose upload is still being
  checked isn't folded. The only week on the page folds nothing.
- **Each week keeps its own** warnings, drags, day chips, pin count and paging: a pin moves only
  within its week.
- While the agent is still building, the week shows "Preparing next week's pins…" with the pins
  added so far.

One page beat a tab per week: a fifth tab doesn't fit a phone, and a pin that didn't post could
wait unseen on the tab that isn't open.

## The week on a desktop

![Desktop week](mockups/desktop-01-next-week-pin.png)

**The list.** One row per slot, in time order. The left column is the slot itself, fixed: the
weekday and date ("Mon / Dec 28"). The card beside it is the pin: thumbnail, title (one line,
ellipsis), and chips: the reason ("Seasonal · New Years Eve", "New", "Best seller") and the type
("App-made", "AI scene", "App-made video"), plus "New board · Programmer Shirts" when the pin's
board is one the agent proposed. **Skip** and **Approve** on the right while it waits;
afterwards the status. A slot with no pin shows "No pin" and **Fill**.

**Selecting.** Clicking a card selects it (orange outline) and shows it in the panel. The first
pin to review, in whichever week, is selected on load.

**Drag to another day.** A card's ⋮⋮ handle drags it. While it is over another slot, that
slot's card slides out to the right and fades (`is-leaving`) to show where it goes; leaving the
slot brings it back. Dropping swaps the two pins' slots, and both cards play a short landing
animation (`is-landed`, 400 ms). Dropping on an empty slot moves the pin there. Scheduled, posted
and uploading pins have no handle and can't be dropped on.

**The panel.** Wider than the list's cards, no scrollbar of its own. Its tab row holds **Pin**
and **Details**, then the status chip with the date ("To review · Mon Dec 28", "Scheduled · Thu
Dec 31", "Posted · Mon Dec 28"), then **Remove**. No title: the title is in the list.

- **Pin tab:** the pin's image at the largest size that fits the window, or its video playing
  muted and looping with a round play/pause button.
- **Details tab:** the page scrolls. See *Pin details*.

**Remove** empties the slot (the pin is `removed`); the panel then offers **Fill**.

**Fill** opens `FillPanel` in the panel: a search over eligible listings, shortlisted ones first
with their reason. Picking one makes an app-made pin for that slot.

## Pin details

![Details tab](mockups/desktop-02-pin-details.png)

Top to bottom, the same on both layouts:

1. **Why this pin**: the reasons ("Seasonal · New Years Eve in 3 days").
2. **Change image** and **Edit text** (two buttons side by side). Not shown once uploaded.
3. **Title and description · N versions**: a radio list of the listing's variants; the chosen one
   shows its description. Picking another changes the pin's text. After **Edit text** the hand
   version is selected and labelled "Edited".
4. Facts, as label and value rows:
   - **Links to**: the listing's name, linking to its page in this app, and **Etsy ↗** linking to
     the listing on Etsy;
   - **Board**: see *Board*;
   - **Posts**: "Mon Dec 28, 8:00 pm ET";
   - once posted: **On Pinterest ↗** with the pin's link (or "Link arrives with Monday's
     read-back"), and its impressions, saves and outbound clicks after a read-back.
5. **Move to another day**: one chip per day of the week; the current day filled. Tapping a day
   with a pin swaps, as a drag does.

An AI scene also shows **Prompt used** (the prompt, collapsed to two lines).

**Change image** (a popover on desktop, `ChangeImageSheet` on a phone) lists:

- **Plain mockup**: the listing's mockups as thumbnails;
- **Artwork alone**: colour swatches (the shirt colours, then black, white, cream);
- **AI model shot** and **AI flat lay**, each "uses 1 of N scenes left this month"; disabled
  with "No AI scenes left until Jan 1" when the budget is used up.

App-made choices re-render at once: the image shows a spinner until the new one is ready. An AI
choice opens **Edit prompt** (`PromptForm`): setting, person (model shot only), props, mood, each
prefilled from the agent's last prompt, plus a read-only line saying the print is placed
automatically. **Make it** sends it; the pin shows "Remaking…" with the old image dimmed until
the new scene arrives, and goes back to **To review** if it was approved.

**Edit text**: a title field with a 100-character counter, a description field with 500, Save
and Cancel. On a phone it is a sheet.

### Board

![New board](mockups/desktop-03-new-board.png)

The **Board** value is a select: the pin's board, the account's other boards, then **New
board…**. When the agent proposed a board that doesn't exist yet, it is the selected option and a
**New board** tag sits beside it. **New board…** swaps the select for a name field with **Use**
and **Cancel** (no browser dialog); **Use** sets that board with the New board tag. Once a pin is
uploaded the board is plain text.

## The week on a phone

![Phone list](mockups/phone-02-next-week.png)

**The list**, built like the listing editor's phone images list: one row per slot with the
weekday and date, a thumbnail, the title and the desktop row's chips.

- **Reorder:** drag a row by its ⋮⋮ handle to another position; the pins take the slots in
  order. Uploading, scheduled and posted pins are locked.
- **Swipe left** on a row reveals **Remove**; tapping it empties the slot ("No pin · Tap to
  fill"). Tapping an empty slot opens Fill (`/pinterest/fill/<week>/<slot>`).
- **Tap a row** to open the pin's page.

**The pin page** (`/pinterest/pin/<id>`), full screen (`PinnedScreen`):

![Pin page](mockups/phone-03-pin-page.png)

- The head: back, "Mon Dec 28 · 1 of 7", and a ⋯ menu (Change image, Edit text, Move to
  another day, Remove).
- The picture fills the width; videos play inline. **Swiping the picture left or right moves to
  the next or previous pin** (`usePager`). Swiping never approves or skips.
- Under it: the pattern, type and reason line, the status chip, and the details as in *Pin
  details* (scrolling).
- **Skip** and **Approve** stay pinned at the bottom while the pin waits. Deciding moves on to
  the next pin to review; after the last one the page goes back to the list.

## This Year

![This Year](mockups/desktop-04-this-year.png)

- The next 12 months as a list in date order, today marked between the past and the coming
  rows. Each row: the occasion's name, its date this year with the lead ("Feb 14 · 45 days'
  lead"), and "N listings match". Active occasions (in their lead window) are highlighted.
- Nothing else in the row: how it matches is shown when opened.
- **Tapping a row** opens `OccasionForm` (a centred `Dialog` on desktop, a sheet on a phone):
  name; date as **Fixed date**, **Yearly rule** (nth or last weekday of a month), **Easter** or
  **Whole month**; lead days; linked sections (chips from the shop's sections); keywords (chips);
  **Suggest sections and keywords**; **Delete**; **Save**.
- **N listings match** opens `MatchedDialog`: the matching listings with thumbnails, each with
  **Always** / **Never** toggles, and Never-ed listings listed at the end, struck through.
- **Add occasion** at the top opens an empty form.
- **On a phone** the tab is a plain list: one line under the tabs ("Active occasions lead next
  week's pins.") with a small **Add**, then **Active now** and **Coming up** groups, each line
  the name, a short date and the listing count ("Dec 25 · 25 listings"). No timeline, lead or
  count button: tapping a line opens the form, whose **N listings match** opens `MatchedDialog`.

## Pin stats

![Pin stats](mockups/desktop-05-pin-stats.png)

- A range dropdown: **Last week**, **Last month**, **Last 3 months**, **Last year**, **Custom
  dates…**, labelled with the dates it covers.
- Four tiles in this order: **Pins**, **Impressions**, **Outbound clicks**, **Saves**.
- A bar chart of outbound clicks per week (per month for Last year), with **Clicks per pin** as
  an inset card in the chart's upper left: the top pins with thumbnails and their clicks.
- Daily bars are not offered until the API arrives (technical design, *Read-back and stats*);
  the chart says "Weekly until Pinterest's API is connected".
- Before the first read-back: "Stats arrive after Monday's first read-back".

## Settings

![Settings](mockups/desktop-06-settings.png)

Three sections, saved as they change:

1. **Schedule**: **Pins per week** (stepper 1–14, with the days line), **Posting days** (day
   chips; above 7 a week, some days get a second pin at noon), **Prepare next week** (select),
   **Post at** (select).
2. **Adjusted from clicks**:
   - **What to pin**: the `SplitBar` for seasonal / new / best sellers, with an
     **Auto-adjust from clicks** switch beside it. On, the bar is locked and shows the automatic
     split and why; off, its dividers drag and the shares always add up to 100.
   - **Pin types**: the same switch; off, steppers for **AI scenes a week** and **videos a
     week**, the rest app-made.
3. **AI scenes**: the monthly budget (stepper), a meter of scenes used, and "4 used in December,
   11 left. Model shots and flat lays, new or changed, each use one. Resets January 1."

## States and failures

| State | Shows |
|---|---|
| Building | "Preparing next week's pins…", the pins added so far, rendering ones with a spinner |
| Ready after a timeout | A warning row above the list: "2 days have no pin. Fill them or leave them empty." |
| Render failed | The pin's thumbnail shows a broken-image icon, Approve is disabled, and Details offers **Change image** |
| Remaking | The old image dimmed with "Remaking…" |
| Upload in progress | Status "Uploading"; the pin is locked |
| Failed | Status "Didn't post", the reason under it, **Try again** (back to Approved) |
| Dropped | Status "Missed", greyed: its time passed before it was approved or uploaded |
| Posting needs you | A banner on its week: the agent's reason ("Chrome isn't signed in to Pinterest") and **Try again** |

## Accessibility

- Every drag has a keyboard and tap alternative: **Move to another day** chips.
- Swipe to remove has the ⋯ menu's **Remove** as its alternative.
- Videos are muted, with a visible play/pause button; nothing autoplays with sound.
- Status chips carry text, not colour alone.
