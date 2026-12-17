# ADR-0076: Record the app's timings in a local SQLite file

Status: accepted. First recorded 2026-12-17.

The server records how long its work takes, and the web UI records how long pages take on the
device showing them, so that an agent can find the slow parts and check that a change helped.
Both go to `.cache/telemetry/telemetry.db`. The
[performance timings guide](../guides/performance-timings.md) says what is in it.

- **SQLite and the standard library, not OpenTelemetry.** There is one server and one user, and
  the reader is an agent that writes SQL. OpenTelemetry would add its SDK, its instrumentation
  packages and a separate service to keep and query the data.
- **Recording must not slow the app.** An event is a clock read and an append to a queue in
  memory. One thread writes the queue every two seconds. A full queue drops events and counts
  them, and a database that cannot be written costs the events and a line in the log. Measured on
  2026-12-17, a request costs about 30 µs more and a span about 11 µs.
- **Short steps are tallied, not recorded one by one.** A listings read parses hundreds of YAML
  files. `tally` adds their count and time to the span around them.
- **Two ids tie a browser session to its requests.** The web UI sends `X-Page-View`
  (`<session>.<view>`) on its own calls. An `<img>` cannot send a header, and pictures are most of
  the requests, so every response also names its trace id in `Server-Timing`. The browser reports
  that id back with the picture's timing. A cookie would reach pictures too, but the tabs of a
  browser share it, so it cannot say which tab or page asked.
- **Names are patterns.** Events hold route patterns and the listing or template name. They never hold an order
  number, a query string or a file's address, because this file does not follow the orders'
  retention rules.
- **A picture Safari hides is found by its address.** For a `loading="lazy"` picture, WebKit writes
  the timing entry as the load starts, with no end, size or `Server-Timing`, and never corrects it.
  The browser times such a picture by its `load` event and sends its address. The server keeps the
  addresses of its latest 2,000 unclaimed requests in memory, matches the two by address, device
  and time, and records neither. An address with no request was a picture already in memory, so it
  is dropped. A file WebKit took from its cache is found the same way, because its
  `Server-Timing` can be that of the request that first fetched it.
- **The file is cache, left out of backups.** Events last 30 days and nothing depends on them,
  which is ADR-0071's test for `.cache`. The backup leaves the folder out because it changes all
  the time.

`ETSY_LISTINGS_TELEMETRY=off` in the server's environment turns both sides off.

**What it misses.** A picture still loading when its page is left is not tied to a page view: the
browser drops the answer, and its trace id with it. The phases of a picture in
Safari are unknown: only its whole time, the server's part and its size are recorded.
