# Pinterest pin review: throwaway prototype

A clickable prototype of the weekly Pinterest pin review, inside the real app shell. It answers
one question: how the approved directions fit the app. **Do not merge it.** Fold whatever is decided
into real code, then drop this folder, its routes, the sidebar and More entries, and the
dashboard card. Each of those is marked `PROTOTYPE`.

- **Desktop, direction A (week list):** `/pinterest`. The week list on the left, the selected
  pin on the right in a wide panel led by its picture.
- **Phone, direction B (paged deck):** `/pinterest/push` (a fake lock screen), or the dashboard
  card, then `/pinterest/review`, `/pinterest/done` and `/pinterest` (the week as a two-column
  grid of pins; tap one for its details).
- **Both layouts:** the week, `/pinterest/results` and `/pinterest/settings` are tabs under the
  page head (the app's `Tabs`). Also `/pinterest/settings/boards` and `/pinterest/fill/<slot>`.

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
- **Phone deck:** Approve and Skip are buttons and the card shows the decision. Swiping only
  pages (the app's `usePager`), so a decision can be swiped back to. The last decision waits for
  "schedule", so it can be changed too. The prototype's `useSwipeDeck` is gone.
- **Pin details** (`PinDetails.tsx`) serve the desktop panel and the phone sheet: posted pins link
  to Pinterest with their numbers, failed ones offer Retry and Skip, scheduled ones can still
  change or come out of the week.

The pictures in `assets/`: `art-*.webp` are small copies of the listings' print files,
`mock-*.jpg` the listings' own mockup renders (from the sim workspace), and `model-*`, `desk-*`
and `flatlay-*` fake AI scenes: the print pasted onto the design frames' two AI scenes.
