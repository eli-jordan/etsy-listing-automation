# Faster orders and a new look: interactions and prototype reference

Status: agreed 2026-12-22. This document records the behaviour a screenshot can't explain and says
which prototype code to copy. The [spec](spec.md) owns what the feature does; where this document
disagrees with it, the spec wins and this document is corrected.

## The mockup

The mockup is a **prototype inside the real app**, on the branch
`prototype/faster-orders-new-look` (commit `9da21777b`, pushed), in `src/ui/src/proto/` with small
hooks in the real components. It never merges. It runs on real API data. Its screenshots are in [mockups/](mockups/):

| Screenshot | Shows |
|---|---|
| [desktop-01-order](mockups/desktop-01-order.png) | An order with two candidates, with the strip at rest |
| [desktop-02-strip-open](mockups/desktop-02-strip-open.png) | The strip with its people panel open |
| [desktop-03-order-in-printify](mockups/desktop-03-order-in-printify.png) | One version, both sides with dates, and the *2 days early* line |
| [desktop-04-three-versions](mockups/desktop-04-three-versions.png) | A revision to check, three versions |
| [desktop-05-regular-order](mockups/desktop-05-regular-order.png) | A regular order in follow-ups |
| [desktop-06-order-1280](mockups/desktop-06-order-1280.png) | The order page at 1280 x 800 |
| [desktop-07-orders](mockups/desktop-07-orders.png) | The new look on a list, whose layout doesn't change |
| [desktop-09-shirt-stays-in-view](mockups/desktop-09-shirt-stays-in-view.png) | The Variants tab scrolled down |
| [desktop-10-editor-and-pencil](mockups/desktop-10-editor-and-pencil.png) | The pencil beside a listing's name |
| [desktop-11-jump-empty](mockups/desktop-11-jump-empty.png), [desktop-12-jump-results](mockups/desktop-12-jump-results.png) | Search and jump, before and after typing |
| [phone-01-order](mockups/phone-01-order.png), [phone-02-candidates](mockups/phone-02-candidates.png) | The order page and the versions on a phone |
| [phone-03-more](mockups/phone-03-more.png) | More with Graphic components, and the new look on a phone |

The repository is public, so designs that aren't on sale yet are blurred and renamed in these
pictures. Screenshots in pull requests use the seeded test workspace for the same reason.

To use it: build it (`npx vite build` in `src/ui`), serve it with the simulator and `--static`, and
run this in the browser's console, then reload:

```js
localStorage.proto = "qd,proof2,theme,font-zilla,rename,more,keep,palette"
```

Other flags in `proto/flags.ts` switch on ideas the seller turned down. Don't build them.

## What to copy and what not to

| Change | Copy from the prototype | Don't copy |
|---|---|---|
| New look | The `html[data-proto=theme]` values in `proto.css`; `data-font=zilla` in `round2.css` | `--ink-faint: #756d64`, which is 4.19 to 1 on a surface: use `#6d655c`. The fonts loaded from Google in the capture script |
| Order page | The `qd` branch of `OrderLayout`; `.px-ord--b`, `.px-ord--d` and `.px-ord__left` | Layouts `qa`, `qb`, `qc`, `OrderQueue`, the `!important` overrides on the sides (change `OrderSides.tsx` itself) |
| Strip | `QueueStrip.tsx`; `.px-qs*` and `.px-qp*` | `.px-dock`, the version before |
| Versions | `Candidates.tsx`; `.px-cands`, `.px-cand2*` | `ProofPick.tsx`, `.px-cand` (round one). The label built in `NextCard.tsx`, which the server makes instead |
| Search | `Palette.tsx`; `.px-search`, `.px-pal*` | `names.ts`: its collection names are this shop's, written in by hand. Listings show the name they have everywhere else |
| Pencil, More, shirt in view | The hooks in `EditableName.tsx`, `MoreTab.tsx`, and the `data-keep` rule | |

Move the layout into Tailwind utilities and the shared parts in `components/ui/`, as
`src/ui/AGENTS.md` asks. No `px-` class, `proto()` flag or `data-proto` attribute reaches `main`.

## The strip

- **The bar never moves or changes width** while the seller works through orders. *Next* stays
  under the pointer, so it can be pressed again and again. Long names are cut with an ellipsis.
- The panel opens **above** the bar when the pointer moves over the strip. It doesn't open because
  a page change put the strip under a pointer that is still. It also opens on a click on the
  count and when keyboard focus enters it. It closes when the pointer leaves, on Escape, and when
  a person is chosen.
- The panel shows up to six people in a row, then wraps, then scrolls. The order on screen
  is ringed.
- The end of the line keeps its arrow, dimmed, and the bar keeps its shape.
- `J` and `K` do nothing while typing in a field, while a dialog is open, or with Ctrl, Alt or ⌘
  held. Holding `J` goes one order per press.
- Moving to another order keeps the strip in place while the page around it changes. The new
  order starts scrolled to the top.
- A step adds to the browser's history, so Back returns to the order before.
- The remembered place lasts while that order's page is open. Leaving and coming back finds the
  order by its own status again.
- Dialogs, the Lightbox and the tools cover the strip.
- On a phone the two arrows share a clear glass pill fixed at the top, just left of ⋯ and as high
  as it. Each takes a press over at least 44 by 44 px, the pill never moves or changes width, and
  it goes while a sheet or a full-screen tool is open. The phone mockups show the dark pill it
  replaced.

## Versions

- The versions are one radio group. Arrow keys move between them and pick, as radio buttons do.
- The ring, the tick and the button's words change on the press. If the server refuses, they go
  back, and the message shows where refusals show today.
- The button that sends is disabled while the pick is being saved, so it can't send the version
  before.
- A picture keeps its square while it loads, so nothing moves when it arrives. If a mockup
  isn't drawn yet, the design shows in its square until it is.
- *Adjust* and *Refine* show only when the tools allow it, as today's Edit buttons do.
- A warning sits under its own version.
- On a phone there are two to a row, and *Refine* goes to its own line.

## Search and jump

- `Ctrl K` again closes it. It doesn't open over another dialog.
- Focus is in the field from the start, stays there while arrows move the highlight, and returns to
  where it was on close. The highlight is announced to a screen reader.
- Before typing: *Back to* (up to four, newest first, not the current page), then up to three
  orders that need the seller, then *New listing*, *New batch from designs*, *Review next week's
  pins*.
- Typing: at most nine results, grouped. A result that starts with the first word comes before one
  that only contains it. *elfie* and *christmas elfie* both find
  `christmas-2026-elfie`.
- If a list hasn't loaded yet, what is known shows at once and the rest joins when it arrives,
  without moving the highlight off the result it is on.
- Nothing found reads *Nothing matches "…"*.
- Pages listed are the sidebar's, all of them.

## The editor

- The preview sticks 16 px from the top, and the column it is in is as tall as the colour list. In
  a window too short for the whole preview, its top stays visible.
- Picking a colour never scrolls the page.
- The pencil shows whenever the name can be changed, at the end of the name. It is a button with
  the name *Rename*. On a new listing the note reads *Not saved — use the pencil to name this
  listing*. The phone's wording stays.
