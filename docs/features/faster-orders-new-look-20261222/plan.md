# Faster orders and a new look implementation plan

Written 2026-12-22 from the [spec](spec.md), the [interactions document](interactions.md) and the
[technical design](technical-design.md). Status: built as stacked PRs #605, #607 and
#609–#615, and waiting for the seller to try it. This plan owns the delivery sequence:

- **spec.md** owns what the feature does, and the speed limits S1–S11;
- **interactions.md** owns UI behaviour, and its *What to copy and what not to* says which
  prototype code to lift;
- **technical-design.md** owns how it is built and how speed is measured.

Cite their sections rather than restating them.

The UI mockup is the prototype on `prototype/faster-orders-new-look` (commit `9da21777b`), with screenshots in
[mockups/](mockups/). The prototype branch never merges.

## Decisions

| Id | Decision |
|---|---|
| P0 | Every delegate, builder and finisher, runs on `claudeAgent` `claude-opus-5-6` with `effort: high`, whatever the PR's difficulty. This replaces the implement-stack skill's model table. There is no fallback: when Claude has no headroom, hold the launch, tell the seller when it resets, and wait. |
| P1 | Speed is an exit condition, not a follow-up. A PR that misses a limit it owns isn't finished. If a limit can't be met, the delegate reports the measurement and the reason, and the seller decides. Nobody raises a limit. |
| P2 | The speed check comes first (PR 1), so today's numbers are recorded before anything changes. |
| P3 | The speed check is opt-in and runs on the seller's machine, not CI, because shared runners give different times. What makes each number true is also held by an ordinary test that counts requests or renders (technical design, *How speed is measured*). |
| P4 | Speed runs happen one at a time with no other suite running. The orchestrator says when a finisher may take its turn. |
| P5 | The new look comes before the pages, so each later PR is compared with its mockup in the final colours. |
| P6 | Each UI PR's report has screenshots beside the mockup's at 1440 x 900, 1280 x 800 and a phone, from the simulator. The finisher looks at them before reporting. |
| P7 | No PR touches deploy, so the GitHub e2e workflow runs once, on the top of the stack (G4). If it fails, bisect down the stack. |
| P8 | No delegate uses the live workspace, port 8000, real Etsy, Printify, Kie or Kittl, or starts a T3 thread. The simulator runs on a copy of a seeded workspace and its own port. |
| P9 | The seller tries the finished stack on the simulator before it merges. |

## Delivery sequence

The PRs stack in this order.

| PR | Title | Difficulty |
|---|---|---|
| 0 | Stack base: docs and mockup screenshots | — |
| 1 | A repeatable speed check, and today's numbers | standard |
| 2 | The new look: colours, contrast and Zilla Slab | standard |
| 3 | The order page in two full-height columns | standard |
| 4 | The strip: from order to order | hard |
| 6 | Mockups drawn before the order is opened | standard |
| 5 | Versions side by side, and a button that names what goes | hard |
| 7 | Search and jump with Ctrl K | standard |
| 8 | Shirt in view, the pencil, More, and the last speed check | standard |

Size: under about 1,000 changed lines per PR, not counting regenerated OpenAPI and client files,
lockfiles and screenshots. A PR that can't fit splits at a seam the orchestrator agrees.

PR 6 sits under PR 5, though it was numbered after it: PR 5's page shows the mockups PR 6 draws.

### PR 0 — Stack base: docs and mockup screenshots

Not implemented by a delegate. The orchestrator does it from the worktree the design was made in
(`t3-005ed09a-0cc5e9d02e47f8ba`), where the prototype and these documents are uncommitted.

Scope:

- Commit the prototype (`src/ui/src/proto/` and its hooks in the components) to
  `prototype/faster-orders-new-look` and push it. Record the commit in *The mockup* in
  `interactions.md`. No PR.
- On a new branch from `main`: this folder, and its row in `docs/README.md`. Not the prototype.

Exit when: the PR is open, G3 passes on it, and the prototype branch can be fetched.

### PR 1 — A repeatable speed check, and today's numbers

Technical design: *How speed is measured*. Spec: *Speed*.

Scope:

- The opt-in `speed` marker, left out of every run that doesn't name it, as `capture` is.
- `tests/browser/test_speed.py` with the local and slow links, ten runs each, a printed table and
  the `SPEED_REPORT` file. A seed with six orders that need the seller (from
  `tests.support.orders`), two of them with several versions, and 500 listings for S6.
- Rows for what exists today: opening the next order from the list (S1, S2), picking a version
  (S3), a mockup's first and second request (S4), first paint of four pages (S8), JavaScript and
  CSS size (S9), and layout shift (S10). They record; limits arrive with the PR that owns them.
- `speed-baseline.md` in this folder: the table, the machine, the commit and the date.
- AGENTS.md: the command, beside `pytest -m capture`.

Exit when:

- Two runs in a row give medians within 15% of each other, or the row says how much it varies.
- A 100 ms delay added to the order endpoint in a scratch copy shows up in S1's row, so the check
  can see a slowdown. Report the two numbers.
- `pytest -m browser` and `poe check` collect none of it, and a test proves that.
- G1 and G3 pass.

### PR 2 — The new look: colours, contrast and Zilla Slab

Spec: *A new look*. Technical design: *Look*. Mockups: all, for colour and type only.

Scope:

- The token values, `.btn-primary`, `.btn`, cards and the Next card in `index.css`.
- Zilla Slab in and Caprasimo out: `fonts.css`, `fonts.test.ts`, `package.json`, and the fallback
  face that stops headings moving when the font arrives.
- `index.html` and the web manifest; the extension's `popup.html` and `panel.css`.
- A test that works out contrast from the tokens: each ink on the page and on a surface, and
  button text on its fill, at least 4.5 to 1.
- `src/ui/design/DESIGN.md`, and the tests that name Caprasimo.
- Hard-coded copies of the old values elsewhere in `src/ui/src`, replaced by the token.

Exit when:

- The contrast test passes, and fails when `--ink-faint` is set to `#756d64`.
- `pytest -m capture` before and after, compared with `scripts/style_diff.py`, shows only colour,
  shadow and font differences and the size changes the font causes. Report anything else.
- No text is cut off or newly wrapped on the Dashboard, Orders, an order, Listings, the listing
  editor, Batches, Pinterest, Admin and the phone's tabs. Screenshots of each.
- S8 and S10 pass, and fonts fetched for the first page are at most 8 KB more than today.
- G1, G2 and G3 pass, and the extension's own checks.

### PR 3 — The order page in two full-height columns

Spec: *The order page*. Interactions: *What to copy and what not to*. Mockups: `desktop-01`, `-03`,
`-05`, `-06`.

Scope:

- The two-column layout for custom, regular and follow-up orders at 1100 px and wider. Each column
  scrolls by itself and the timeline reaches the bottom of the window.
- `OrderSides.tsx` side by side, with the early or late line across the full width. *Extend* and
  its panel keep working there.
- One column below 1100 px. The phone's page is untouched.

Exit when:

- At 1440 x 900 the timeline is at least 580 px high on `desktop-01`'s order (356 today).
- Browser tests at 1440, 1280, 1100 and 1000 px wide: nothing overflows sideways, both sides show
  when Printify has nothing yet, and the last line of each column can be reached.
- The Next card, every dialog, *Extend*, *Open in* and the timeline's filter pass their existing
  tests unchanged, except where a test named the old arrangement.
- S1's rows from the list are no more than 10% over `speed-baseline.md` on each link, and S10 passes.
  S1's own limit is PR 4's: on the slow link it needs the orders loaded ahead.
- G1, G2 and G3 pass.

### PR 4 — The strip: from order to order

Spec: *From order to order*. Interactions: *The strip*. Technical design: *Strip*. Mockups:
`desktop-01`, `-02`, `phone-01`.

Scope:

- `useNeedsYouQueue`, `useHeldPictures`, the strip and its panel, the phone's pill, `J` and `K`.
- Neighbours' data and pictures ahead of time, and the event stream's 300 ms wait.
- S1, S2 and S11's strip row in the speed check, with their limits.

Exit when:

- Unit tests of the queue: order, orders with no date, ties, the last order, an order that doesn't
  need the seller, and an order that leaves the list while open (next, count, and leaving again).
- A browser test presses Next five times without moving the pointer and lands on five different
  orders, and the bar's box is the same before, during and after, with the panel open and closed.
- The panel stays shut when a page change puts the strip under a still pointer.
- `J` and `K` do nothing in a field, in a dialog and with a modifier.
- Counted, not timed: no request for the strip's own people; stepping to a held neighbour
  makes no request for its order or main pictures; five quick steps leave one event stream open;
  a held picture is let go when it stops being a neighbour.
- On a phone the pill clears Back and ⋯ at 360 px, on an iPhone in WebKit too.
- S1, S2, S10 and S11 pass. G1, G2 and G3 pass.

### PR 5 — Versions side by side, and a button that names what goes

Spec: *Choosing a version*. Interactions: *Versions*. Technical design: *Versions*. Mockups:
`desktop-01`, `-04`, `-06`, `phone-02`.

Scope:

- `send_labels` in `presentation.py`, used by the page and the Orders list, with the API types
  regenerated.
- The versions grid on desktop and phone, in place of the stage and the version strip while
  the seller can pick from more than one.
- `optimistic` in `useReceiptAction`, the waiting pick, and the `pick version` wait name.
- S3 in the speed check, with its limit.

Exit when:

- A browser test holds the pick's response back: the ring, the tick and the button change
  before it is released, and the send button is disabled until it is. A refused pick puts all three
  back and says why.
- Picking A, B, then C quickly ends with C on the page and on the server, and an event in between
  doesn't flash an older one.
- Server tests: the label for a first proof with several candidates, a revision with several,
  one version, and an unknown buyer name.
- The extension still sends the picked version's pictures, by its existing tests.
- Arrow keys pick, and a screen reader hears each version's name and whether it is picked.
- S2, S3 and S10 pass. G1, G2 and G3 pass.

### PR 6 — Mockups drawn before the order is opened

Spec: *Mockups drawn ahead*. Technical design: *Drawing mockups ahead*.

Scope:

- Orders in `SceneWarmer`, ahead of listings; requests when a version is saved, when the order's
  mockup changes, and at server start.
- S4 in the speed check, with its limit.

Exit when:

- A test saves a version, waits for the warmer, then asks for the picture at the address the page
  uses: nothing is composed.
- The same after the seller moves the mockup, and after a restart with an undrawn version.
- A template that isn't prepared, a missing file and an order cancelled in between are skipped
  quietly, and the next order is still drawn.
- Saving a version takes no longer than before: the drawing never runs on the request.
- The warmer gives way to a deploy or a preparation as it does today.
- S4 passes. G1 and G3 pass.

### PR 7 — Search and jump with Ctrl K

Spec: *Search and jump*. Interactions: *Search and jump*. Technical design: *Search and jump*.
Mockups: `desktop-11`, `-12`.

Scope:

- The box in its own chunk, the sidebar button, the shortcut, recents, and the prepared list.
- One shared prefetch for a listing's or an order's page, used here and by the Listings page.
- The `open jump` wait name. S5, S6, S7 and the box's part of S9 in the speed check.

Exit when:

- Unit tests of matching: every word, the start before the middle, a buyer, an order number,
  a listing with dashes, nothing found.
- A browser test opens it from a page and from inside a field, moves, opens a result, and closes
  with Escape with focus back where it was. It doesn't open over a dialog or on a phone.
- Typing makes no request, counted. With an unloaded list, what is known shows at once.
- The box's code isn't in the chunk every page loads.
- S5, S6, S7 and S9 pass. G1, G2 and G3 pass.

### PR 8 — Shirt in view, the pencil, More, and the last speed check

Spec: *The listing editor and small fixes*, *Speed*. Interactions: *The editor*. Mockups:
`desktop-09`, `-10`, `phone-03`.

Scope:

- The sticky preview in the Variants tab, for one design and for designs per order.
- The pencil in `EditableName` on every page that uses it, and the wording that told people to
  double-click.
- Graphic components in `MoreTab`.
- S11's colour-list row. Then every row S1–S11 on the finished stack, written beside PR 1's record
  in `speed-baseline.md`.
- `docs/architecture.md` and `src/ui/AGENTS.md` where the stack added something others should
  reuse: `useHeldPictures`, `optimistic`, the shared prefetch and the speed check. This plan's
  status.

Exit when:

- A browser test scrolls the colour list to its end at 1440 x 900 and 1280 x 800, and the whole
  shirt is still in view.
- Renaming works by pencil, by double-click and by keyboard on a listing, a batch, a listing
  template and a mockup template.
- Every row of the speed table is inside its limit, and no row with no limit is more than 10% over
  PR 1's record.
- No `px-` class, `proto(` or `data-proto` is in `src/`.
- G1, G2, G3 and G4 pass.

## Shared gates

| Id | Gate |
|---|---|
| G1 | `uv run poe check` passes (with `PYTEST_XDIST_AUTO_NUM_WORKERS=4` and `env -u ETSY_LISTINGS_ROOT`); only one full suite on the machine at a time. |
| G2 | `uv run pytest -m browser` passes, after `npm run build` in `src/ui` (`poe check` doesn't build `src/ui/dist`). |
| G3 | CI is green on the PR's final head. |
| G4 | The GitHub e2e workflow passes on the PR's final head (`gh workflow run e2e --ref <branch>`), one run at a time. Only PR 8, the top of the stack (P7). |

"S*n* passes" means `env -u ETSY_LISTINGS_ROOT uv run pytest -m speed`, after `npm run build`, with
nothing else running (P4), and the table goes in the PR's description.

Put in every brief: don't end a turn while a check runs in the background; the orchestrator watches
CI and e2e; commit with Git for Windows; the prototype is read with `git show` from its branch and
never merged or cherry-picked.

## After the stack

- The seller tries it on the simulator (P9), then merges.
- When the live app is updated, reload the Chrome extension for its new colours and font.
- A week later, compare the dashboards' usable time for the order page, and the `pick version` and
  `open jump` waits, with the week before.
- Delete `prototype/faster-orders-new-look`.
