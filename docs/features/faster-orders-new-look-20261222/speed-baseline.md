# Speed record

What `pytest -m speed` measured before anything in this feature changed ([plan](plan.md), PR 1). The
limits are in the [spec](spec.md)'s *Speed*, and how each number is taken is in the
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
| S8 | Reload Dashboard: first paint | local | 46.0 ms | 43.5-50.0 | 59.9 | 44.9 ms | 2% |
| S8 | Reload Orders: first paint | local | 42.0 ms | 40.2-55.2 | 76.0 | 40.5 ms | 3% |
| S8 | Reload an order: first paint | local | 41.0 ms | 41.0-42.5 | 67.0 | 41.0 ms | 0% |
| S10 | Reload an order: layout shift | local | 0.0003 | 0.0003-0.0003 | 0.0003 | 0.0003 | 0% |
| S8 | Reload Listings: first paint | local | 49.9 ms | 49.5-56.4 | 107.3 | 49.9 ms | 0% |
| S8 | Reload Dashboard: first paint | slow | 267.7 ms | 264.1-270.5 | 278.6 | 266.0 ms | 1% |
| S8 | Reload Orders: first paint | slow | 268.0 ms | 259.0-273.8 | 275.0 | 259.6 ms | 3% |
| S8 | Reload an order: first paint | slow | 274.5 ms | 274.0-275.0 | 277.0 | 270.4 ms | 1% |
| S10 | Reload an order: layout shift | slow | 0.0003 | 0.0003-0.0003 | 0.0003 | 0.0003 | 0% |
| S8 | Reload Listings: first paint | slow | 333.0 ms | 329.2-339.0 | 343.0 | 338.0 ms | 1% |
| S9 | JavaScript every page loads | local | 1279.1 KB | - | - | 1279.1 KB | 0% |
| S9 | CSS every page loads | local | 308.9 KB | - | - | 308.9 KB | 0% |

## Reading it

- **S1 and S2 are today's way to the next order:** back to the list, then a click on its row. The
  time starts at that click, and each order is new to its browser. The strip will replace the click
  on a row with a press of Next.
- **S2 mixes two kinds of order.** Two of the five opened have only the buyer's photo and three have
  a design and a mockup, so the runs are spread wide. The median is one with a design.
- **S4 draws a design the server has never seen** on a template it has drawn before, which is what a
  new version meets. The spec's 1,040–1,110 ms was measured on a copy of the simulator's
  workspace, not on the test workspace's template: compare with this record.
- **S8 is the first text or picture,** timed like everything else to the second frame after it is in
  the document. The page has been reloaded twice before, so its compiled code is cached.
- **S9 adds up every file `index.html` names,** 1,000 bytes to the KB as the build prints them. The
  largest, `main`, is 896.5 KB of it. The spec's 916 KB was counted another way: compare with this
  record.
- **Times come in steps of a frame,** 16.7 ms. One frame is more than 10% of a 45 ms time, so look at
  the runs in the `SPEED_REPORT` file before calling a step of that size a change.
- **The slow link hides the server's time.** Chromium's latency is the least time from a request to
  its answer, so up to 200 ms of server time shows only in the local rows. With 100 ms added to
  `GET /api/orders/{receipt}`, S1 went from 46.0 to 146.5 ms on the local link and stayed at
  262.5 ms on the slow one.
