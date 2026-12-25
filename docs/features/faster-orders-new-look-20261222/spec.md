# Faster orders and a new look

Status: agreed 2026-12-22 after three rounds of the seller's feedback on a UI and UX review.
This spec owns what the feature does. The [interactions document](interactions.md) owns how each
control behaves and which prototype code to copy, the [technical design](technical-design.md)
owns how it is built and how speed is measured, and the [plan](plan.md) owns the delivery order.

## Why

The seller works through orders one at a time. Today an order page is a dead end: the next
order means going back to the list. The page also gives its height to headings rather than to the
proof and the conversation, the timeline gets 356 px of a 900 px window, and choosing between two
candidates means looking at one at a time. Elsewhere, small text and buttons are too pale to read
easily, the shirt scrolls away while its colours are picked, and nothing jumps from one part of
the app to another.

Every change has to feel fast as well as look good. *Speed* below is part of the
requirements: a change that looks right and misses its number is not done.

## What the seller gets

| # | Change | Desktop | Phone |
|---|---|---|---|
| 1 | A new look | yes | yes |
| 2 | An order page with two full-height columns | yes | keeps today's layout |
| 3 | A strip that goes from order to order | yes | yes, as a pill at the top |
| 4 | Versions side by side, and a button that says which one goes to whom | yes | yes |
| 5 | Mockups drawn before anyone opens the order | yes | yes |
| 6 | Search and jump with Ctrl K | yes | no |
| 7 | The shirt stays in view while colours are picked | yes | no, the phone editor has its own preview |
| 8 | A pencil to rename, and Graphic components in the phone's More menu | pencil | More menu |

## A new look

- Headings are Zilla Slab bold, with lining figures of equal width so order numbers line up.
  Buttons and everything else are Figtree. Caprasimo goes.
- The page is lighter, the accent is darker, and grey text is darker. Text on a filled button is
  white. Cards are near white with a soft shadow, so they stand off the page.
- Normal text has a contrast of at least 4.5 to 1 against what it sits on. Today a filled
  button's text is at 3.0.
- The Etsy extension's popup and its panel in Etsy use the same font and colours.
- The image editor keeps its own fonts and chrome. The app icon and favicon don't change.
- There is no dark mode.

## The order page

On a desktop the page is two columns, each scrolling by itself:

- **Left:** the order's number, status, item and *Open in*; the Etsy and Printify sides next to
  each other; the stages; the design or versions; the buyer's photo, answers and dates.
- **Right:** the Next card, then the timeline down to the bottom of the window.

Both sides always show at the top, including when Printify has no recipient or date yet. The
line that says how early or late the parcel is runs across the full width under both.

Below 1100 px wide the page is one column that scrolls, in today's order, with both sides still
next to each other when they fit. Regular orders and orders in follow-ups use the same layout.

## From order to order

A dark strip floats over the bottom of the left column, and shows whenever another order needs
the seller.

- It names the previous and the next person with their photo, and says where this order is, for
  example *3 of 6*.
- The orders are the ones in *Needs you*, soonest ship-by date first. Orders without a date come
  last; ties go by order date, then number.
- Pointing at it opens a panel above it with everyone: photo, name, what the order needs, and
  when it ships. Clicking a person opens their order.
- `J` goes to the next order and `K` to the previous one.
- When an order stops needing the seller while its page is open, the strip keeps its place. It
  reads *5 left*, and Next is whoever moved up into that place.
- On an order that doesn't need the seller, it reads *6 need you* and Next is the first of them.
- When no other order needs the seller, the strip isn't there.

On a phone it is a small glass pill at the top, beside ⋯, with an arrow to the previous order and
one to the next. It has no count, names or panel. An arrow with nowhere to go is dimmed.

The last line of the left column can always be scrolled clear of the strip.

## Choosing a version

When an order has more than one version and the seller can still pick, every version shows on the
shirt at the same size, two to a row. Each has its name, the model that made it, its design and any
warning from the checks.

- Clicking a shirt picks it. Clicking the picked one opens it full size.
- The picked one has **Adjust** on its mockup and **Refine** beside its design. They open the
  same tools as *Adjust mockup* and *Refine design* in the Next card.
- The Next card's button names the version: **Review Candidate A**, or **Review Revision 1**. It
  leads to the message at the timeline's end, where **Send** approves it. *Send* waits until the
  pick is saved. Where the page drafted no message, the button hands off to Etsy and also says to
  whom: **Send Candidate A to Hannah**. The Orders list says the same.
- With one version, or once the choice is made, the page shows the design beside its mockup as
  today, and the button keeps today's words.

## Mockups drawn ahead

The first drawing of a mockup takes about 1.1 seconds. The app draws each version's mockup as soon
as the design run saves it, and again when the order's mockup position changes, so the picture is
ready when the seller opens the order.

## Search and jump

`Ctrl K` (`⌘K` on a Mac), or the search button at the top of the sidebar, opens a box over the
page.

- Before typing it shows the last few things opened, up to three orders that need the seller, and
  the common actions.
- Typing searches listings, orders (buyer, number, what it needs), batches, pages and actions such
  as *New listing*. Every word has to match.
- Arrow keys move, Enter opens, Escape closes. Clicking works too.

## The listing editor and small fixes

- In the Variants tab the shirt preview stays in view while the colour list scrolls.
- A name that can be changed has a pencil beside it. *Double-click the label to rename it* goes.
  Double-clicking still works.
- The phone's More menu lists Graphic components.

## Speed

Measured on the prototype and on today's app, on a copy of the simulator's workspace at
1440 x 900. *Slow link* adds 200 ms of latency at 5 Mbit/s, about what a phone away from home sees.
Each number is the time from the press to the painted result, as a median.

| Id | What | Today | Must be |
|---|---|---|---|
| S1 | Next or previous order, page readable | 37 ms local, 248 ms slow link (from the list) | 50 ms on both |
| S2 | Next or previous order, its main pictures showing | 1,216 ms slow link | 100 ms on both, once the page has been open for 3 seconds |
| S3 | Pick a version, ring and button changed | 32 ms local, 244 ms slow link | 50 ms on both |
| S4 | A new version's mockup, first request | 1,040–1,110 ms | 100 ms, once the run has ended and drawing is done |
| S5 | Ctrl K to the box ready for typing | no such thing | 50 ms, and 150 ms the first time |
| S6 | A letter typed to the results changed, with 500 listings | no such thing | 32 ms, and no request |
| S7 | Enter to the page readable, once highlighted for 300 ms | no such thing | 100 ms local |
| S8 | Reload of Dashboard, Orders, an order, and Listings, first paint | 90–118 ms | no more than 10% over PR 1's record |
| S9 | JavaScript every page loads | 916 KB decoded | at most 12 KB more at the end of the stack |
| S10 | Layout shift while an order loads or is stepped to | not measured | 0.02 at most |
| S11 | Longest task while the strip opens, or while the colour list scrolls | not measured | 50 ms at most |

The *Today* column was measured in the design round, on its copy of the simulator's workspace. Later
changes compare with [speed-baseline.md](speed-baseline.md), measured on the test workspace. S9's
916 KB counts the `main` file alone; its limit applies to the record, which counts every file the
page names.

The slowest run of S1, S3 and S5 may be twice its number. Nothing may get slower to
make something else faster: every page's record from PR 1 is checked again at the end.

Motion is short (at most 180 ms), moves only position and opacity, never holds up an action, and
is off for people who ask for reduced motion.

## Out of scope

The seller looked at these in the review and turned them down or left them for later: a home page
of today's work, a new Listings page, colour swatches instead of the colour list, a batch review
walk-through ([Reviewing a batch](../batch-review-20261224/spec.md) is that one), a new way to start a
listing, dark mode, and hiding an empty Printify side.
