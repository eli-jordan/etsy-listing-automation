# Speed record

What `pytest -m speed` measured before anything in this feature changed ([plan](plan.md), PR 1). S8
was measured again and has a [table of its own](#s8-first-paint-of-a-reload). The limits are in the
[spec](spec.md)'s *Speed*, and how each number is taken is in the
[technical design](technical-design.md)'s *How speed is measured*. Compare it only with runs on the
same machine with nothing else running.

| | |
|---|---|
| Date | 2026-12-22 |
| App | `0a613e92a`, the base of the stack, built with `npm run build` |
| Machine | Intel Core i9-10850K, 10 threads, 20 GB of memory, Windows 10 Pro (19045) |
| Browser | Chromium 151.0.7922.34, headless, 1440 x 900, 60 frames a second |
| Links | *local*, and *slow*: 200 ms of latency at 5 Mbit/s |
| Data | The test workspace with 501 listings and eight orders, six of which need the seller and two of those have several versions. Shirt photos are 2,400 px wide and designs about 2,000 px high |

Ten runs each. *Middle half* is where the five middle runs fall. The second run followed the first.

| Id | What | Link | Median | Middle half | Slowest | Second run's median | Apart |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Next order, pressed in the list: page readable | local | 46.0 ms | 45.6-46.3 | 61.3 | 46.0 ms | 0% |
| S2 | Next order, pressed in the list: its main pictures showing | local | 84.5 ms | 62.8-112.1 | 113.7 | 95.2 ms | 11% |
| S10 | Next order, pressed in the list: layout shift | local | 0.0000 | 0.0000-0.0000 | 0.0000 | 0.0000 | 0% |
| S1 | Next order, pressed in the list: page readable | slow | 262.5 ms | 261.2-263.8 | 280.0 | 263.5 ms | 0% |
| S2 | Next order, pressed in the list: its main pictures showing | slow | 829.5 ms | 548.8-963.2 | 1011.0 | 835.6 ms | 1% |
| S10 | Next order, pressed in the list: layout shift | slow | 0.0000 | 0.0000-0.0000 | 0.0000 | 0.0000 | 0% |
| S3 | Pick a version, ring changed | local | 47.0 ms | 46.0-47.0 | 49.0 | 47.0 ms | 0% |
| S3 | Pick a version, ring changed | slow | 262.9 ms | 262.3-263.4 | 264.1 | 263.0 ms | 0% |
| S4 | A new version's mockup, first request | local | 264.5 ms | 259.2-267.2 | 272.0 | 262.4 ms | 1% |
| S4 | The same mockup, second request | local | 16.0 ms | 15.2-16.0 | 17.0 | 15.2 ms | 5% |
| S10 | Reload an order: layout shift | local | 0.0003 | 0.0003-0.0003 | 0.0003 | 0.0003 | 0% |
| S10 | Reload an order: layout shift | slow | 0.0003 | 0.0003-0.0003 | 0.0003 | 0.0003 | 0% |
| S9 | JavaScript every page loads | local | 1279.1 KB | - | - | 1279.1 KB | 0% |
| S9 | CSS every page loads | local | 308.9 KB | - | - | 308.9 KB | 0% |

## S8: first paint of a reload

Measured again on 2026-12-22 on the same old look (`93087d038`, built with `npm run build`), after
the way it is timed changed. Each run opens eight fresh pages of each kind on the local link and
three on the slow one, takes turns between the kinds, and reloads each page four times. A page
counts with its quickest reload and a run with the median of its pages. *First paint* is the median
of six runs over an hour and a quarter, and *six runs* is the lowest and the highest of them.

| Id | What | Link | First paint | Six runs | Limit |
| --- | --- | --- | --- | --- | --- |
| S8 | Reload Dashboard | local | 28.3 ms | 27.0-29.5 | 31.1 |
| S8 | Reload Orders | local | 30.1 ms | 29.0-31.0 | 33.1 |
| S8 | Reload an order | local | 28.1 ms | 27.2-29.0 | 30.9 |
| S8 | Reload Listings | local | 37.2 ms | 35.8-39.1 | 40.9 |
| S8 | Reload Dashboard | slow | 250.0 ms | 249.0-251.2 | 275.0 |
| S8 | Reload Orders | slow | 245.1 ms | 244.0-249.7 | 269.6 |
| S8 | Reload an order | slow | 243.9 ms | 242.0-248.0 | 268.3 |
| S8 | Reload Listings | slow | 257.8 ms | 256.0-259.4 | 283.6 |

The first record had 41-50 ms on the local link and 268-333 ms on the slow one, and could not hold a
limit of 10%: the same build gave Listings 53 ms in one run and 120 ms in the next. Four things
were wrong with it, none of them in the app.

- **The page being left was styled once more.** Playwright sets a colour scheme of its own, and
  Chromium drops that as a reload begins. With 500 listings on the page that took 58 ms, and the
  next page waited for it or not depending on which came first. A page tended to stay on one side
  of that for as long as it was open. The timer now leaves the browser's own settings alone.
- **A page waited for the display.** Frames are 16.7 ms apart, and a page ready about when one is
  due caught it or the next by chance. For S8 the browser now draws as soon as it is asked to.
- **It was timed to the start of the second frame,** and other work could run before that. It is now
  timed to the end of the first, the one that holds the text.
- **One page gave all ten runs,** so whatever slowed that page or that minute was the result.

The computer is a virtual machine, so work on its host slows it for seconds or minutes at a time and
does not show in its own list of processes. That only adds time, which is why a page's quickest
reload counts. Over the six runs the median of every reload moved by up to 19%, and the median of
each page's quickest by up to 9%.

- **Three runs in a row still drift by about 7%** on the local link and 2% on the slow one, with
  nothing changed. The limit is 10%, so a local row just over it may be the machine: look at the
  other rows of the same run, which usually drift with it.
- **It can miss a slowdown that shows on only some reloads.** A page that is slow once in four, or
  even three times in four, still counts with its quick one. One that is slow every time, or for as
  long as it stays open, shows.

## The whole feature

The same check on the last branch of the stack, on the same machine with nothing else running:
2026-12-23, app `2d73c62a1`; S8 and S9 were run again on `a70c4eff8`, after the last change to what
a page loads. *Record* is the median above. The limits are the check's own, from the
[spec](spec.md)'s *Speed*.

| Id | What | Link | Record | Median | Middle half | Slowest | Limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Next order, pressed in the list: page readable | local | 46.0 ms | 45.8 ms | 45.2-46.3 | 46.6 | none |
| S1 | Next order, pressed in the list: page readable | slow | 262.5 ms | 45.7 ms | 45.0-46.4 | 46.7 | none |
| S1 | Next order, pressed in the strip: page readable | local | 46.0 ms, in the list | 30.3 ms | 29.3-30.7 | 32.6 | median 50, slowest 100 |
| S1 | Next order, pressed in the strip: page readable | slow | 262.5 ms, in the list | 30.0 ms | 29.5-30.8 | 32.2 | median 50, slowest 100 |
| S2 | Next order, pressed in the list: its design and mockup showing | local | 84.5 ms, both kinds | 61.2 ms | 50.2-61.6 | 62.6 | none |
| S2 | Next order, pressed in the list: its photo showing | local | - | 54.0 ms | 46.4-61.4 | 61.7 | none |
| S2 | Next order, pressed in the list: its design and mockup showing | slow | 829.5 ms, both kinds | 520.3 ms | 162.2-616.9 | 646.4 | none |
| S2 | Next order, pressed in the list: its photo showing | slow | - | 162.5 ms | 46.0-278.5 | 278.9 | none |
| S2 | Next order, pressed in the strip: its design and mockup showing | local | 84.5 ms, in the list | 46.0 ms | 45.4-46.8 | 47.4 | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | local | - | 30.2 ms | 29.7-31.1 | 46.0 | slowest 100 |
| S2 | Next order, pressed in the strip: its design and mockup showing | slow | 829.5 ms, in the list | 45.9 ms | 31.7-46.2 | 47.1 | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | slow | - | 30.3 ms | 29.4-31.0 | 47.0 | slowest 100 |
| S3 | Pick a version, ring and button changed | local | 47.0 ms | 31.0 ms | 30.2-31.0 | 31.0 | median 50, slowest 100 |
| S3 | Pick a version, ring and button changed | slow | 262.9 ms | 30.0 ms | 29.2-31.0 | 31.0 | median 50, slowest 100 |
| S4 | A new version's mockup, first request | local | 264.5 ms | 32.2 ms | 31.4-33.0 | 38.5 | median 100 |
| S4 | The same mockup, second request | local | 16.0 ms | 14.1 ms | 13.7-14.5 | 17.8 | none |
| S5 | Ctrl K, the box ready for typing: first | local | - | 27.2 ms | 25.8-28.7 | 32.1 | median 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | local | - | 29.4 ms | 28.3-30.2 | 30.5 | median 50, slowest 100 |
| S5 | Ctrl K, the box ready for typing: first | slow | - | 26.3 ms | 26.0-27.9 | 32.3 | median 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | slow | - | 29.3 ms | 28.4-30.0 | 31.3 | median 50, slowest 100 |
| S6 | A letter typed, the results changed, 500 listings | local | - | 26.8 ms | 24.1-27.4 | 28.8 | median 32 |
| S6 | A letter typed, the results changed, 500 listings | slow | - | 26.9 ms | 21.6-27.5 | 28.2 | median 32 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: an order | local | - | 15.4 ms | 12.9-22.5 | 48.5 | median 100 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: a listing | local | - | 19.6 ms | 17.0-31.9 | 33.7 | median 100 |
| S8 | Reload Dashboard: first paint | local | 28.3 ms | 28.0 ms | 27.9-28.0 | 28.2 | median 31.1 |
| S8 | Reload Orders: first paint | local | 30.1 ms | 29.8 ms | 29.0-30.2 | 50.4 | median 33.1 |
| S8 | Reload an order: first paint | local | 28.1 ms | 28.9 ms | 28.5-29.0 | 29.4 | median 30.9 |
| S8 | Reload Listings: first paint | local | 37.2 ms | 36.9 ms | 36.0-37.1 | 37.9 | median 40.9 |
| S8 | Reload Dashboard: first paint | slow | 250.0 ms | 250.8 ms | 249.9-250.9 | 251.0 | median 275 |
| S8 | Reload Orders: first paint | slow | 245.1 ms | 244.0 ms | 243.9-247.7 | 251.5 | median 269.6 |
| S8 | Reload an order: first paint | slow | 243.9 ms | 247.6 ms | 247.3-250.3 | 253.0 | median 268.3 |
| S8 | Reload Listings: first paint | slow | 257.8 ms | 249.0 ms | 247.0-253.9 | 258.8 | median 283.6 |
| S9 | JavaScript every page loads | local | 1279.1 KB | 1065.9 KB | - | - | 1291.1 KB |
| S9 | CSS every page loads | local | 308.9 KB | 311.7 KB | - | - | none |
| S10 | Next order, pressed in the list: layout shift | local | 0.0000 | 0.0000 | 0.0000-0.0000 | 0.0000 | slowest 0.0200 |
| S10 | Next order, pressed in the list: layout shift | slow | 0.0000 | 0.0000 | 0.0000-0.0000 | 0.0000 | slowest 0.0200 |
| S10 | Next order, pressed in the strip: layout shift | local | - | 0.0000 | 0.0000-0.0000 | 0.0001 | slowest 0.0200 |
| S10 | Next order, pressed in the strip: layout shift | slow | - | 0.0000 | 0.0000-0.0000 | 0.0001 | slowest 0.0200 |
| S10 | Reload an order: layout shift | local | 0.0003 | 0.0004 | 0.0004-0.0004 | 0.0004 | slowest 0.0200 |
| S10 | Reload an order: layout shift | slow | 0.0003 | 0.0004 | 0.0004-0.0004 | 0.0004 | slowest 0.0200 |
| S11 | The strip's panel opens: longest task, 0 when under 50 ms | local | - | 0.0 ms | 0.0-0.0 | 0.0 | slowest 50 |
| S11 | Scroll the colour list to its end: longest task | local | - | 0.0 ms | 0.0-0.0 | 0.0 | slowest 50 |

- **Every row is within its limit.** Each run was taken as it came.
- **No row without a limit is slower than the record** by more than 10%. The nearest is the CSS,
  2.8 KB or 0.9% over.
- **The record had no strip,** so the strip's rows stand beside the old way to the next order, a
  click in the list. The list's own S2 is now split by what the order has to show; the record had
  both kinds in one row.
- **S3's record is the ring alone.** The row now waits for the button as well.
- **S5, S6, S7 and S11 are new.** Nothing in the old app answers to them.

### First loads

No row above times a first visit, with an empty cache. Moving code out of `main` made two such loads
slower, so they were measured by hand: medians of 7, a new browser profile each time, the builds
taking turns. *7/8* is `f49f8532f`, *Code split only* is `2d73c62a1` and *Now* is `a70c4eff8`.

| What, on the slow link with an empty cache | 7/8 | Code split only | Now |
| --- | --- | --- | --- |
| A phone at a layered image's address, its Layers card ready | 1,786 ms (1,769-1,795) | 1,945 ms (1,928-1,982) | 1,742 ms (1,736-1,757) |
| The first press of Graphic components, its list showing | 709 ms (699-727) | 743 ms (734-750) | 513 ms (510-516) |
| Graphic components at its address | 2,081 ms | 2,064 ms | 1,773 ms |
| A desktop at an image's address | 2,722 ms | 2,677 ms | 2,619 ms |
| Dashboard | 1,712 ms | 1,653 ms | 1,591 ms |

The small files had taken the browser's six connections just as the page began its reads. Now the
unused icon weights are gone, and both pages ask for what they need with their first files.

## Reading it

- **S1 and S2 are today's way to the next order:** back to the list, then a click on its row. The
  time starts at that click, and each order is new to its browser. The strip will replace the click
  on a row with a press of Next.
- **S2 mixes two kinds of order.** Two of the five opened have only the buyer's photo and three have
  a design and a mockup, so the runs are spread wide. The median is one with a design.
- **S4 draws a design the server has never seen** on a template it has drawn before, which is what a
  new version meets. The spec's 1,040–1,110 ms was measured on a copy of the simulator's
  workspace, not on the test workspace's template: compare with this record.
- **S8 is the first text or picture.** The page has been reloaded twice before it is timed, so its
  compiled code is cached.
- **S9 adds up every file `index.html` names,** 1,000 bytes to the KB as the build prints them. The
  largest, `main`, is 896.5 KB of it. The spec's 916 KB was counted another way: compare with this
  record.
- **Times come in steps of a frame,** 16.7 ms, except S8's. One frame is more than 10% of a 45 ms
  time, so look at the runs in the `SPEED_REPORT` file before calling a step of that size a change.
- **The slow link hides the server's time.** Chromium's latency is the least time from a request to
  its answer, so up to 200 ms of server time shows only in the local rows. With 100 ms added to
  `GET /api/orders/{receipt}`, S1 went from 46.0 to 146.5 ms on the local link and stayed at
  262.5 ms on the slow one.
