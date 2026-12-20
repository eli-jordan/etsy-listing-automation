# Pinterest pin review: throwaway prototype

A clickable prototype of the weekly Pinterest pin review, inside the real app shell. It answers
one question: how the approved directions fit the app. **Do not merge it.** Fold whatever is decided
into real code, then drop this folder, its routes, the sidebar and More entries, and the
dashboard card. Each of those is marked `PROTOTYPE`.

- **Desktop, direction A (week list):** `/pinterest`. The week list on the left, the selected
  pin on the right in a panel with two tabs, Pin and Details.
- **Phone:** `/pinterest` is the week as a list, `/pinterest/pin/<id>` a pin's full-screen page
  over it. `/pinterest/push` is a fake lock screen whose notification opens the first pin to
  review; the dashboard card opens the list. `/pinterest/review` redirects.
- **Both layouts:** the week, `/pinterest/year` (This Year), `/pinterest/stats` and `/pinterest/settings`
  are tabs under the page head (the app's `Tabs`). Also `/pinterest/settings/boards` and
  `/pinterest/fill/<slot>`.

The pin data, Pinterest and every action are fake. They live in memory in `store.ts` and reset
on reload. The floating **Prototype** control resets the week, jumps to Thursday (two posted, one
failed), and shows the current state. The pin data and images are copied from the design frames
(`design/scenes/pinterest-*`), because `src` may not import from `design/`.

Run it from a build through the simulator, on a trimmed copy of the sim workspace:

```
cd src/ui && npm run build
env -u ETSY_LISTINGS_ROOT PYTHONPATH=<worktree>/src <main venv python> -c "from etsy_listings.cli.app import main; main()" \
  simulator --root <a stub folder with shop.yaml> --workspace <copy of the sim workspace> --port 8104 --static
```

## What round 4 changed (2026-12-20)

- **This Year** (`/pinterest/year`, `Year.tsx`, model in `occasions.ts`) replaces Plan and holds
  only the occasions: the next 12 months on a timeline with today marked, in date order. Each
  has a name, a fixed date or a yearly rule ("2nd Sunday in May", "All of June", Easter) shown
  with this year's date, a lead time, how it matches listings, and a tappable "N listings match".
  An occasion is active from its lead-time start to its day (or the month's end); active ones are
  highlighted and lead the batch on their own. No Focus/Normal/Skip. Twelve are seeded. Add, edit
  and delete in a form (`Dialog`: a centred card on desktop, a sheet on a phone).
- **Matching listings**, the proposed answer: linked shop sections (default), keywords matched as
  whole words against titles and tags, and Always / Never by hand from the matched-listings view.
  "Suggest sections and keywords" fakes a second of AI. Counts update live, faked from the 8
  listings plus the sections' totals and made-up hits per keyword (`matchCount`).
- **Settings, "Adjusted from clicks"**: What to pin (seasonal / new / best sellers) and Pin types,
  each with its own Adjust switch, default on. On shows the auto value and why; off gives
  sliders or steppers. The hand-set pin-type mix is display only: the week still uses `mixFor`.
  **Leave out** moved to Settings too.
- **Remake batch…** on Next week opens a sheet: an optional note, an optional "Make sure these are
  in it" picker, and Remake (`Remake.tsx`). A remake leads with listings matching active
  occasions; a Valentine's Day made active (lead 60 days) or named in the note turns The Midnight
  Kiss into a Valentine's pin ("Seasonal · Valentine's Day in 7 weeks").

## What round 3 changed (the seller's second feedback, 2026-12-20)

- **Videos play** in the phone pin page, the desktop Pin tab and the details: muted, inline,
  looping, with a round play/pause button (`PinPlayer` in `pieces.tsx`). Starry New Year is the
  week's slideshow, playing `assets/starry-slideshow.mp4`; a video pin without an MP4 cycles its
  slides. Playwright's WebKit and Chromium on Windows have no H.264, so the MP4 shows its poster
  there; Safari and Chrome play it.
- **Phone: one list plus a detail page** for Next week and This week (`PhoneWeek.tsx`), built on
  the listing editor's phone images list: `useReorder` drags a row by its ⋮⋮ handle to another
  day (the pins take the slots in order; posted and failed pins are locked), `SwipeReveal` swipes
  a row left to Remove it (the slot becomes "No pin · Tap to fill"), and `PinnedScreen` is the
  pin's page, whose picture `usePager` swipes between pins. Swiping never decides; Approve and
  Skip stay at the bottom. The deck, the done screen and the grid are gone.
- **Desktop panel** has Pin and Details tabs and no scrollbar of its own: the Pin tab fits the
  window, the Details tab lets the page scroll.
- **Plan** (replaced in round 4): occasions on a timeline with lead times and Focus/Normal/Skip, Must
  include, Leave out, a seasonal/new/best balance and a note for the agent. "Remake batch with
  these settings" rebuilds next week after a second (`proto.remake`, `planPool` in `store.ts`):
  Valentine's focus or a note naming it turns The Midnight Kiss into a Valentine's pin, "no
  programmer humour" drops Geek Humor. Pin details say why each pin was picked.
- **AI prompts:** the AI options in Change image open an Edit prompt step (setting, person,
  props, mood, and a read-only line that the print is placed automatically). AI pins show the
  prompt used. Settings has "AI scene style": a shop style line, a scene per occasion, and a
  never-include list.
- **Pin stats** (was Results, `PinStats.tsx`): a range dropdown (Last week to Last year, or
  Custom dates) labelled with the dates; daily, weekly or monthly bars from a seeded curve; the
  clicks-per-pin block is an inset card over the chart's empty upper left.

## What round 2 changed (the seller's feedback of 2026-12-20)

- **No text on pins.** Every pin is one of four photo patterns, with only the round logo top
  left: model shot and flat lay (AI scenes, made in Kittl), plain mockup and artwork alone on a
  colour (app-made). The week's video is a slideshow. The pattern shows quietly by the image.
- **Change image** opens a popover (desktop) or a sheet (phone): another mockup photo or the art
  on another shirt colour (free, instant), or a new AI model shot or flat lay (one of the
  month's AI scenes, faked as a second of progress).
- **Pins per week** (1–14) with posting-day chips replaces pins per day; the review week has only
  those days' slots and the mix scales (`mixFor` in `data.ts`). Changing either rebuilds the
  review week.
- **Results** has a time range; the mix decision still uses the last 8 weeks.
- **Phone deck** (replaced in round 3): Approve and Skip became buttons; swiping only paged.
- **Pin details** (`PinDetails.tsx`) serve the desktop panel and the phone sheet: posted pins link
  to Pinterest with their numbers, failed ones offer Retry and Skip, scheduled ones can still
  change or come out of the week.

The pictures in `assets/`: `art-*.webp` are small copies of the listings' print files,
`mock-*.jpg` the listings' own mockup renders (from the sim workspace), and `model-*`, `desk-*`
and `flatlay-*` fake AI scenes: the print pasted onto the design frames' two AI scenes.
