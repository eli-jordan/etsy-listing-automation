# Faster orders and a new look: technical design

How the [spec](spec.md) is built. File names are as of commit `49ebb3c2b`.

## Look

The tokens in `src/ui/src/index.css` change in place, so every screen follows. No component gets a
colour of its own for this.

| Token | Today | New |
|---|---|---|
| `--color-bg` | `#f5ead8` | `#fbf6ec` |
| `--color-surface` | `#ebddc5` | `#f3e8d5` |
| `--color-accent` | `#c67139` | `#ad541c` |
| `--color-accent-500` / `600` / `700` | `#d67f48` / `#b2622d` / `#8c491a` | `#c46227` / `#96450f` / `#7d3a0d` |
| `--color-neutral-100` / `200` | `#f9f4ed` / `#eee7db` | `#fffefb` / `#f3ecdf` |
| `--ink-muted` / `soft` / `faint` | 70% / 60% / 45% of the text colour | `#4f4943` / `#645d55` / `#6d655c` |
| `--shadow-sm` | one ink shadow | `0 1px 2px rgb(64 35 16 / 8%), 0 3px 10px rgb(64 35 16 / 7%)` |
| `--shadow-md` | one ink shadow | `0 4px 10px rgb(64 35 16 / 9%), 0 14px 34px rgb(64 35 16 / 14%)` |
| `--font-heading`, weight | Caprasimo 400 | Zilla Slab 700 |

`.btn-primary` text becomes white, and `.btn` uses `--font-body` at 700. Cards and the Next card use
`--color-neutral-100` with `--shadow-sm`. A chosen segment and a chosen chip have white text too.

`.tag-accent` and `.tag-accent-2` take their ramp's 200 step instead of 100, which faded into the
lighter page. The extension's `.tag` does the same.

Measured contrast: white on the accent 5.2, `--ink-faint` on a surface 4.7 and on the page 5.3,
`--color-accent` on the page 4.8. The accent on a *surface* is about 4.3, so small links there use
`--color-accent-700`. So does `.btn-ghost` everywhere, as it can sit on either.

The font comes from `@fontsource/zilla-slab/700.css` in `fonts.css`, and `@fontsource/caprasimo`
goes. Its Latin file is 26 KB, against Caprasimo's 21 KB. Fontsource swaps a font in late,
which moves text when the two have different widths, so the heading stack gets a fallback
`@font-face` on Georgia Bold with `size-adjust` and matching ascent and descent, and a second one
for the digits, which need another scale. S10 checks it. Zilla Slab's own figures are old style, so
`--font-heading-figures` asks for lining ones of equal width.

The colours are also written in `src/ui/index.html` and `public/manifest.webmanifest`, and the
extension has its own copy (`src/browser-extension/chrome/src/panel.css`), which a test compares
with the app's. The layer editor's `chrome.css` keeps its own.

The extension also carries its own font files, in `src/browser-extension/chrome/src/fonts/`, and
adds them to the page from its bundle (`src/faces.ts`): an `@font-face` in a shadow root is ignored,
and Etsy's security policy can refuse a font from elsewhere. They are committed rather than
installed because the app's launch build runs `npm ci` for the extension only when its
`node_modules` is missing, so a new package would break the build of an existing checkout.
`popup.html` no longer asks Google for fonts.

## Order page

`OrderPage.tsx` mounts the strip next to the keyed `OrderView`, not in it, so stepping
replaces the order and leaves the strip alone. `OrderSides.tsx` gets a side-by-side arrangement of
its own rather than overrides from outside.

## Strip

**What it needs is already loaded.** `useOrderList({page: false})` is the shell's own query, which
draws the badge, so the strip adds no request for its people. One hook, `useNeedsYouQueue(receipt)`,
returns the rows, this order's place, and the two neighbours. It alone sorts and remembers the place,
and it is tested without a page.

**Neighbours load ahead**, once the order on screen has its own data and pictures:

1. `queryClient.prefetchQuery(orderPageQuery(receipt))` for the next, then the previous. An order
   that is opened from the cache then follows its event stream from the last event it has. The
   buyer's messages are not in that log, so the page also says how many conversation entries it was
   read with (`conversation_entries`), and the stream, asked with `?heard=`, tells of later ones. A
   few writes log nothing, such as a Printify id or a ship date, so a page read ahead counts as fresh
   for 60 seconds; after that, or from any other page, it is shown at once and read again.
2. Their main pictures: every version's editor-size mockup when they can be picked, else the
   current design and mockup, else the buyer's photo.

The pictures are **held decoded**, not only fetched. `/api/mockup-preview` answers `no-cache`,
because a template can be prepared again under the same address, so a picture that was only fetched
is checked with the server when it is shown. At 200 ms latency showing a second picture took 570 ms
with nothing ahead of time, 249 ms after `usePreloadedPictures` had fetched it, and 4 ms when an
`Image` in the same document held it decoded. A new hook, `useHeldPictures(urls)`, keeps those
`Image` objects while they are neighbours and drops them after. An editor-size picture is 900 px,
about 3 MB decoded; the hook holds at most eight. The orders either side share them equally, each
with its picked version first. It loads two at a time, like `usePreloadedPictures`, and goes through `backgroundFetch`'s telemetry rule: work nobody waits for
isn't timed as a wait.

**Fast stepping.** `useOrderPage` opens an event stream per order, and browsers allow about six
connections to a server. The stream opens 300 ms after the order is shown, and closes when it is
left, so five quick presses leave one stream open.

## Versions

ADR-0074 says the server decides the next step for the page and the list, so it makes the label.
`Presentation` gains `send_labels: dict[str, str]`, a label for each version that can be picked, and
`_pick_card` uses the current version's as its primary label when there is more than one. The page
takes the label for the version just pressed from the same map, so it never builds the words
itself.

`useReceiptAction` gets an optional `optimistic` step: a function from the order page to the page as
it will be. It doesn't write to the query cache. While the write is out, the page is shown through
the function, whatever the cache gets meanwhile, so a page loaded by the event stream can't bring
back an older pick. Once the write settles the function is gone: after a refusal the page is again
what the server last said, with nothing to put back. The pick is its only user for now.

Today a write pressed while another is being saved is dropped (`useReceiptAction`). For a pick that
would undo what the seller just saw happen, so picks wait for their turn. Only the last one waiting
is sent, and the page shows that one throughout.

## Drawing mockups ahead

`SceneWarmer` already draws a listing's gallery when the machine is idle, behind the job gate. It
gets a second kind of request, an order: every version of the order, on `proof_mockup(workspace,
order)` in `colour_slug(...)`, at the size and scale the order page asks for. Orders go before
listings in its queue.

An order is requested when a version is saved (`POST /api/design-runs/{run}/versions`), and when the
seller changes the order's mockup. The drawing goes through the same `remembered_scene` call and cache
key as `GET /api/mockup-preview`, so the later request finds it. A test compares the two, because a key
that differs in one field would warm nothing and fail silently.

An open order asks for a new version's mockup while the warmer is drawing it. The warmer draws the
picture the page shows first and the full-size one after it, and whoever asks second waits for the
first one's drawing. Waiting for the full-size picture instead would take about three times as long.

At server start, orders in *Needs you* with versions are requested once, which covers a restart
between the run and the drawing.

## Search and jump

The box is its own lazy chunk, loaded on idle after the first page is usable, so the first `Ctrl K`
is quick and no page's start pays for it. The sidebar button and the shortcut are in the shell.

Results come from the queries the lists already use (`listingsQuery`, `ordersQuery`, batches), kept
as one prepared array of lowercase text made when the data changes, not on each letter. Typing makes
no request. After a result has been highlighted for 150 ms its data and its route's chunk are
prefetched, the way `ListingsPage.tsx` does with `useListingPrefetch`; share that code.

## How speed is measured

**A repeatable run.** `tests/browser/test_speed.py`, behind an opt-in `speed` marker like
`capture`, so a plain `-m browser`, `poe check` and CI leave it out. It serves the built app against
the seeded test workspace and prints a table of S1–S11, with the median and the slowest of ten
runs, on a local and on a slow link (Chromium's `Network.emulateNetworkConditions`: 200 ms, 5
Mbit/s). It fails when a number that has a limit is over it. Each PR adds the rows it
makes possible.

```
npm run build   # in src/ui
env -u ETSY_LISTINGS_ROOT uv run pytest -m speed
```

Time is taken in the page, from the event to the second animation frame after the result is in
the document, so painting counts. `SPEED_REPORT=<file>` also writes JSON; the record from PR 1 is
kept in `speed-baseline.md` in this folder, with the machine it ran on. S8 is timed on several fresh
pages, in a browser that doesn't wait for the display; that file says why. Compare numbers only from
the same machine with nothing else running.

**Tests that can't be flaky**, in the ordinary suites, for what makes the numbers true: no request
while typing in the box, none for the pictures of a neighbour that was held, one event stream after
five quick steps, a pick that shows before its response is released, and a mockup request that
composes nothing after the warmer ran.

**Real use.** Stepping is a page view, so today's usable time covers it. Two new wait names,
`pick version` and `open jump`, join `telemetry/waits.ts` and `docs/guides/performance-timings.md`,
so the dashboards show how it does on the seller's own computer and phone.
