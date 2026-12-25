# Speed record

What `pytest -m speed` measured before anything in this feature changed ([plan](plan.md), PR 0), and
[what it measures now](#the-finished-review). The limits of the S rows are in
[Faster orders and a new look](../faster-orders-new-look-20261222/spec.md), and the review's own rows, R1 to
R8, are in the [spec](spec.md)'s *Speed*. The first table hasn't them, because the page didn't exist yet.
Compare this only with runs on the same machine with nothing else running.

| | |
|---|---|
| Date | 2026-12-24 |
| App | `055f35b3`, the base of the stack, built with `npm run build` |
| Machine | Apple M4 Pro, 14 cores, 48 GB of memory, macOS 27.3 |
| Browser | Chromium 151.0.7922.34, headless, 1440 x 900 |
| Links | *local*, and *slow*: 200 ms of latency at 5 Mbit/s |

The numbers are medians, the slowest is the slowest of the first run, and the second run followed the
first. The rows of the search box (S5 to S7) were measured half an hour after the others, because their
tests pressed Ctrl K, which the app doesn't listen for on a Mac. They now press the platform's own key.

| Id | What | Link | First run | Slowest | Second run | Apart | Limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Next order, pressed in the list: page readable | local | 21.5 ms | 22.1 ms | 21.5 ms | 0% | - |
| S2 | Next order, pressed in the list: its design and mockup showing | local | 30.0 ms | 63.5 ms | 29.9 ms | 0% | - |
| S2 | Next order, pressed in the list: its photo showing | local | 21.2 ms | 30.4 ms | 21.5 ms | 1% | - |
| S10 | Next order, pressed in the list: layout shift | local | 0.0000 | 0.0000 | 0.0000 | 0% | slowest 0.02 |
| S1 | Next order, pressed in the list: page readable | slow | 21.3 ms | 23.6 ms | 21.0 ms | 2% | - |
| S2 | Next order, pressed in the list: its design and mockup showing | slow | 646.5 ms | 1007.1 ms | 567.3 ms | 12% | - |
| S2 | Next order, pressed in the list: its photo showing | slow | 124.4 ms | 238.1 ms | 125.9 ms | 1% | - |
| S10 | Next order, pressed in the list: layout shift | slow | 0.0000 | 0.0000 | 0.0000 | 0% | slowest 0.02 |
| S1 | Next order, pressed in the strip: page readable | local | 14.6 ms | 41.0 ms | 14.8 ms | 2% | 50, slowest 100 |
| S2 | Next order, pressed in the strip: its design and mockup showing | local | 23.2 ms | 46.8 ms | 23.5 ms | 2% | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | local | 22.5 ms | 25.8 ms | 22.5 ms | 0% | slowest 100 |
| S10 | Next order, pressed in the strip: layout shift | local | 0.0000 | 0.0001 | 0.0000 | 0% | slowest 0.02 |
| S1 | Next order, pressed in the strip: page readable | slow | 14.7 ms | 41.4 ms | 15.3 ms | 4% | 50, slowest 100 |
| S2 | Next order, pressed in the strip: its design and mockup showing | slow | 23.1 ms | 46.0 ms | 26.6 ms | 15% | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | slow | 22.8 ms | 23.8 ms | 22.1 ms | 3% | slowest 100 |
| S10 | Next order, pressed in the strip: layout shift | slow | 0.0000 | 0.0001 | 0.0000 | 0% | slowest 0.02 |
| S11 | The strip's panel opens: longest task, 0 when under 50 ms | local | 0.0 ms | 0.0 ms | 0.0 ms | 0% | slowest 50 |
| S3 | Pick a version, ring and button changed | local | 13.1 ms | 14.2 ms | 13.4 ms | 3% | 50, slowest 100 |
| S3 | Pick a version, ring and button changed | slow | 12.9 ms | 14.6 ms | 13.5 ms | 4% | 50, slowest 100 |
| S4 | A new version's mockup, first request | local | 3.4 ms | 4.4 ms | 3.3 ms | 1% | 100 |
| S4 | The same mockup, second request | local | 2.7 ms | 2.8 ms | 2.7 ms | 2% | - |
| S8 | Reload Dashboard: first paint | local | 18.6 ms | 19.0 ms | 17.2 ms | 8% | 31.13 |
| S8 | Reload Orders: first paint | local | 12.9 ms | 13.0 ms | 13.0 ms | 0% | 33.11 |
| S8 | Reload an order: first paint | local | 13.4 ms | 13.7 ms | 13.0 ms | 3% | 30.91 |
| S8 | Reload Listings: first paint | local | 22.1 ms | 23.4 ms | 22.0 ms | 1% | 40.92 |
| S10 | Reload an order: layout shift | local | 0.0004 | 0.0004 | 0.0004 | 0% | slowest 0.02 |
| S8 | Reload Dashboard: first paint | slow | 229.2 ms | 230.3 ms | 228.7 ms | 0% | 275 |
| S8 | Reload Orders: first paint | slow | 212.8 ms | 213.2 ms | 212.3 ms | 0% | 269.61 |
| S8 | Reload an order: first paint | slow | 218.7 ms | 220.6 ms | 213.8 ms | 2% | 268.29 |
| S8 | Reload Listings: first paint | slow | 240.9 ms | 240.9 ms | 242.2 ms | 1% | 283.58 |
| S10 | Reload an order: layout shift | slow | 0.0004 | 0.0004 | 0.0004 | 0% | slowest 0.02 |
| S11 | Scroll the colour list to its end: longest task | local | 0.0 ms | 0.0 ms | 0.0 ms | 0% | slowest 50 |
| S9 | JavaScript every page loads | local | 1078.5 KB | 1078.5 KB | 1078.5 KB | 0% | 1291.1 |
| S9 | CSS every page loads | local | 314.8 KB | 314.8 KB | 314.8 KB | 0% | - |
| S5 | Ctrl K, the box ready for typing: first | local | 26.9 ms | 34.2 ms | 27.5 ms | 2% | 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | local | 11.1 ms | 13.6 ms | 11.4 ms | 2% | 50, slowest 100 |
| S5 | Ctrl K, the box ready for typing: first | slow | 32.6 ms | 34.1 ms | 27.2 ms | 16% | 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | slow | 12.1 ms | 13.6 ms | 12.2 ms | 0% | 50, slowest 100 |
| S6 | A letter typed, the results changed, 500 listings | local | 11.6 ms | 18.2 ms | 10.8 ms | 7% | 32 |
| S6 | A letter typed, the results changed, 500 listings | slow | 10.8 ms | 12.4 ms | 10.5 ms | 2% | 32 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: an order | local | 15.5 ms | 34.1 ms | 14.2 ms | 8% | 100 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: a listing | local | 17.1 ms | 24.6 ms | 17.2 ms | 0% | 100 |

- **Two rows move by themselves.** Pictures on the slow link (S2) were 12% and 15% apart in two runs of the
  same build, and the first opening of the search box on the slow link 16%. A row of these that is over
  PR 10's 10% needs a second run before it means anything.
- **This isn't the machine of the last record.** The numbers of
  [Faster orders](../faster-orders-new-look-20261222/speed-baseline.md) are from a slower computer, so the
  two can't be compared.

## The finished review

The same command on the whole stack, on the same machine, 2026-12-25, run twice. It measured the code of
`b6a58cbdb` with the small PR for listings without a title ([plan](plan.md), PR 10b) on top. The commit under
both, `98d7d856c`, came after the runs. It only changes when a playing clip gives its file back. The R rows
ran once more after it. Every row is inside its limit in every run.

| Id | What | Link | First, median | First, slowest | Second, median | Second, slowest | Limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R5 | A batch of 25 listings with 20 images each: the first read after a start | local | 74.9 ms | 74.9 ms | 76.3 ms | 76.3 ms | - |
| R5 | A batch of 25 listings with 20 images each: later reads | local | 54.8 ms | 56.7 ms | 54.9 ms | 57.7 ms | 200 |
| R1 | Next listing, by J: first image, title and lead | local | 20.2 ms | 23.0 ms | 18.5 ms | 23.5 ms | 50, slowest 100 |
| R2 | Next listing, by J: its wall | local | 20.2 ms | 23.0 ms | 18.5 ms | 23.5 ms | 150, slowest 300 |
| R6 | Next listing, by J: layout shift | local | 0.0008 | 0.0027 | 0.0008 | 0.0027 | slowest 0.02 |
| R7 | Next listing, by J: longest task, 0 when under 50 ms | local | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | slowest 50 |
| R1 | Next listing, by Enter: first image, title and lead | local | 19.9 ms | 23.6 ms | 18.4 ms | 22.4 ms | 50, slowest 100 |
| R2 | Next listing, by Enter: its wall | local | 19.9 ms | 23.6 ms | 18.4 ms | 22.4 ms | 150, slowest 300 |
| R6 | Next listing, by Enter: layout shift | local | 0.0019 | 0.0042 | 0.0019 | 0.0042 | slowest 0.02 |
| R7 | Next listing, by Enter: longest task, 0 when under 50 ms | local | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | slowest 50 |
| R1 | Next listing, by J: first image, title and lead | slow | 17.5 ms | 22.2 ms | 20.0 ms | 23.1 ms | 100, slowest 200 |
| R2 | Next listing, by J: its wall | slow | 17.6 ms | 22.2 ms | 20.0 ms | 23.1 ms | 150, slowest 300 |
| R6 | Next listing, by J: layout shift | slow | 0.0008 | 0.0027 | 0.0008 | 0.0027 | slowest 0.02 |
| R7 | Next listing, by J: longest task, 0 when under 50 ms | slow | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | slowest 50 |
| R1 | Next listing, by Enter: first image, title and lead | slow | 19.8 ms | 23.1 ms | 17.6 ms | 23.4 ms | 100, slowest 200 |
| R2 | Next listing, by Enter: its wall | slow | 19.8 ms | 23.2 ms | 17.6 ms | 23.4 ms | 150, slowest 300 |
| R6 | Next listing, by Enter: layout shift | slow | 0.0019 | 0.0042 | 0.0019 | 0.0042 | slowest 0.02 |
| R7 | Next listing, by Enter: longest task, 0 when under 50 ms | slow | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | slowest 50 |
| R3 | Approve: the button, the mark and the count | local | 11.8 ms | 15.8 ms | 11.5 ms | 16.6 ms | 50, slowest 100 |
| R3 | Flag: the button, the mark and the count | local | 9.9 ms | 14.4 ms | 8.9 ms | 14.6 ms | 50, slowest 100 |
| R3 | Approve: the button, the mark and the count | slow | 13.2 ms | 18.5 ms | 15.3 ms | 18.1 ms | 50, slowest 100 |
| R3 | Flag: the button, the mark and the count | slow | 12.4 ms | 14.0 ms | 12.1 ms | 14.2 ms | 50, slowest 100 |
| R1 | Next listing on a phone, by Approve: first image, title and lead | local | 21.7 ms | 24.0 ms | 21.8 ms | 22.8 ms | 50, slowest 100 |
| R3 | Approve on a phone: the button and the count | local | 14.3 ms | 16.1 ms | 14.2 ms | 16.2 ms | 50, slowest 100 |
| R3 | Flag on a phone: the button and the count | local | 13.5 ms | 16.6 ms | 11.8 ms | 15.1 ms | 50, slowest 100 |
| R1 | Next listing on a phone, by Approve: first image, title and lead | slow | 21.7 ms | 23.3 ms | 21.1 ms | 23.0 ms | 100, slowest 200 |
| R3 | Approve on a phone: the button and the count | slow | 14.0 ms | 15.1 ms | 13.0 ms | 15.0 ms | 50, slowest 100 |
| R3 | Flag on a phone: the button and the count | slow | 13.0 ms | 15.9 ms | 12.0 ms | 14.2 ms | 50, slowest 100 |
| R4 | An image on the wall pressed: it shows | local | 15.1 ms | 22.8 ms | 14.7 ms | 21.5 ms | 50 |
| R4 | An image on the wall pressed: its large picture | local | 19.4 ms | 23.2 ms | 20.6 ms | 22.3 ms | 50 |
| R4 | An image on the wall pressed: it shows | slow | 14.0 ms | 24.0 ms | 14.0 ms | 25.5 ms | 100 |
| R4 | An image on the wall pressed: its large picture | slow | 21.8 ms | 140.3 ms | 22.0 ms | 140.9 ms | 100 |
| R8 | JavaScript every page loads | local | 1079.2 KB | 1079.2 KB | 1079.2 KB | 1079.2 KB | 1081.5 |

*It shows* is the picture from the wall at the large size, and *its large picture* the sharp one that takes
its place. R5's first read after a start has no limit.

The rows that were there before. *Over the slower* is the better of the two new runs against the slower of
PR 0's:

| Id | What | Link | PR 0, first | PR 0, second | Now, first | Now, second | Over the slower | Limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Next order, pressed in the list: page readable | local | 21.5 ms | 21.5 ms | 21.6 ms | 22.9 ms | +1% | - |
| S2 | Next order, pressed in the list: its design and mockup showing | local | 30.0 ms | 29.9 ms | 26.9 ms | 30.8 ms | -10% | - |
| S2 | Next order, pressed in the list: its photo showing | local | 21.2 ms | 21.5 ms | 21.1 ms | 22.9 ms | -2% | - |
| S10 | Next order, pressed in the list: layout shift | local | 0.0000 | 0.0000 | 0.0000 | 0.0000 | - | slowest 0.02 |
| S1 | Next order, pressed in the list: page readable | slow | 21.3 ms | 21.0 ms | 21.6 ms | 23.3 ms | +1% | - |
| S2 | Next order, pressed in the list: its design and mockup showing | slow | 646.5 ms | 567.3 ms | 630.1 ms | 642.7 ms | -3% | - |
| S2 | Next order, pressed in the list: its photo showing | slow | 124.4 ms | 125.9 ms | 130.4 ms | 127.1 ms | +1% | - |
| S10 | Next order, pressed in the list: layout shift | slow | 0.0000 | 0.0000 | 0.0000 | 0.0000 | - | slowest 0.02 |
| S1 | Next order, pressed in the strip: page readable | local | 14.6 ms | 14.8 ms | 14.3 ms | 14.8 ms | -3% | 50, slowest 100 |
| S2 | Next order, pressed in the strip: its design and mockup showing | local | 23.2 ms | 23.5 ms | 22.9 ms | 30.3 ms | -3% | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | local | 22.5 ms | 22.5 ms | 21.2 ms | 22.5 ms | -6% | slowest 100 |
| S10 | Next order, pressed in the strip: layout shift | local | 0.0000 | 0.0000 | 0.0000 | 0.0000 | - | slowest 0.02 |
| S1 | Next order, pressed in the strip: page readable | slow | 14.7 ms | 15.3 ms | 15.1 ms | 14.9 ms | -3% | 50, slowest 100 |
| S2 | Next order, pressed in the strip: its design and mockup showing | slow | 23.1 ms | 26.6 ms | 22.8 ms | 23.4 ms | -14% | slowest 100 |
| S2 | Next order, pressed in the strip: its photo showing | slow | 22.8 ms | 22.1 ms | 22.7 ms | 22.8 ms | 0% | slowest 100 |
| S10 | Next order, pressed in the strip: layout shift | slow | 0.0000 | 0.0000 | 0.0000 | 0.0000 | - | slowest 0.02 |
| S11 | The strip's panel opens: longest task, 0 when under 50 ms | local | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | - | slowest 50 |
| S3 | Pick a version, ring and button changed | local | 13.1 ms | 13.4 ms | 14.0 ms | 13.2 ms | -2% | 50, slowest 100 |
| S3 | Pick a version, ring and button changed | slow | 12.9 ms | 13.5 ms | 13.4 ms | 13.1 ms | -3% | 50, slowest 100 |
| S4 | A new version's mockup, first request | local | 3.4 ms | 3.3 ms | 3.5 ms | 3.5 ms | +3% | 100 |
| S4 | The same mockup, second request | local | 2.7 ms | 2.7 ms | 2.8 ms | 2.7 ms | 0% | - |
| S8 | Reload Dashboard: first paint | local | 18.6 ms | 17.2 ms | 17.8 ms | 18.0 ms | -4% | 31.13 |
| S8 | Reload Orders: first paint | local | 12.9 ms | 13.0 ms | 12.6 ms | 12.5 ms | -4% | 33.11 |
| S8 | Reload an order: first paint | local | 13.4 ms | 13.0 ms | 12.9 ms | 12.8 ms | -5% | 30.91 |
| S8 | Reload Listings: first paint | local | 22.1 ms | 22.0 ms | 24.3 ms | 23.1 ms | +5% | 40.92 |
| S10 | Reload an order: layout shift | local | 0.0004 | 0.0004 | 0.0004 | 0.0004 | -10% | slowest 0.02 |
| S8 | Reload Dashboard: first paint | slow | 229.2 ms | 228.7 ms | 226.8 ms | 237.6 ms | -1% | 275 |
| S8 | Reload Orders: first paint | slow | 212.8 ms | 212.3 ms | 211.6 ms | 212.9 ms | -1% | 269.61 |
| S8 | Reload an order: first paint | slow | 218.7 ms | 213.8 ms | 215.4 ms | 216.0 ms | -2% | 268.29 |
| S8 | Reload Listings: first paint | slow | 240.9 ms | 242.2 ms | 237.1 ms | 241.0 ms | -2% | 283.58 |
| S10 | Reload an order: layout shift | slow | 0.0004 | 0.0004 | 0.0004 | 0.0004 | -10% | slowest 0.02 |
| S5 | Ctrl K, the box ready for typing: first | local | 26.9 ms | 27.5 ms | 21.9 ms | 30.8 ms | -20% | 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | local | 11.1 ms | 11.4 ms | 12.5 ms | 11.9 ms | +4% | 50, slowest 100 |
| S5 | Ctrl K, the box ready for typing: first | slow | 32.6 ms | 27.2 ms | 20.8 ms | 30.7 ms | -36% | 150, slowest 300 |
| S5 | Ctrl K, the box ready for typing: again | slow | 12.1 ms | 12.2 ms | 13.6 ms | 11.2 ms | -8% | 50, slowest 100 |
| S6 | A letter typed, the results changed, 500 listings | local | 11.6 ms | 10.8 ms | 13.4 ms | 10.1 ms | -13% | 32 |
| S6 | A letter typed, the results changed, 500 listings | slow | 10.8 ms | 10.5 ms | 10.2 ms | 10.5 ms | -6% | 32 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: an order | local | 15.5 ms | 14.2 ms | 15.5 ms | 14.5 ms | -6% | 100 |
| S7 | Enter on a result highlighted for 300 ms, the page readable: a listing | local | 17.1 ms | 17.2 ms | 16.5 ms | 18.0 ms | -4% | 100 |
| S11 | Scroll the colour list to its end: longest task | local | 0.0 ms | 0.0 ms | 0.0 ms | 0.0 ms | - | slowest 50 |
| S9 | JavaScript every page loads | local | 1078.5 KB | 1078.5 KB | 1079.2 KB | 1079.2 KB | 0% | 1291.1 |
| S9 | CSS every page loads | local | 314.8 KB | 314.8 KB | 340.1 KB | 340.1 KB | +8% | - |

No row is more than 10% over the slower of PR 0's runs in both new runs. Four were in one of the two: the
next order's design and mockup from the strip, on the local link (22.9 and 30.3 ms), Ctrl K for the first time
on the local link (21.9 and 30.8 ms) and again on the slow link (13.6 and 11.2 ms), and a letter typed on the
local link (13.4 and 10.1 ms). CSS has no limit. It is 8% over PR 0's, because the review's styles are in the
one stylesheet that every page loads.
