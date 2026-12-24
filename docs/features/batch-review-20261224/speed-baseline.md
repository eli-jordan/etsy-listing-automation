# Speed record

What `pytest -m speed` measured before anything in this feature changed ([plan](plan.md), PR 0). It is
what PR 10 compares with. The limits of the S rows are in
[Faster orders and a new look](../faster-orders-new-look-20261222/spec.md), and the review's own rows, R1 to
R8, are in the [spec](spec.md)'s *Speed*. They have no numbers here because the page doesn't exist yet.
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
