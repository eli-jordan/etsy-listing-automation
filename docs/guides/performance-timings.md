# Performance timings

The server and the web UI record how long things take in the workspace's
`.cache/telemetry/telemetry.db` ([ADR-0076](../adr/0076-record-the-apps-timings-in-a-local-sqlite-file.md)).
Use it to find what is slow and to check that a change helped. It is safe to read while the app
runs; open it read-only.

## Looking at charts

```bash
uv run etsy-listings perf-dashboard
```

It opens Grafana in the browser, in dark mode, and runs until Ctrl-C. The first run downloads
Grafana into `~/.etsy-listings/grafana`, which takes about a minute; you can delete that folder at
any time. The charts follow a running server, and the filters at the top choose the versions, the
device and the period.

| Dashboard | Shows |
|---|---|
| How pages feel | The usable and ready times of each page, phone and desktop apart, with the visits behind them and the share that never got there. Also the waits inside a page, and coming back to the app |
| Where a page's time goes | One page's wait split into browser, network and server, its slowest visits, and one visit's trace. Click a page in **How pages feel**, or a view id in **Its slowest visits**, to choose |
| What to speed up next | Routes and steps by how long they kept the server busy, and by how long people waited for them |
| By version | Each page and deploy step, version beside version |

To ask something the charts don't, open **Explore** in the menu on the left, choose the **Timings**
source, and write SQL against the views below. Nothing you do there changes the timings.

To change a chart, edit its file in
`src/etsy_listings/core/performance_dashboard/dashboards/`. Run from a checkout, an open dashboard
picks up the edit within a few seconds. Each query is there twice, as `queryText` and
`rawQueryText`: keep the two the same. An agent should query the file directly, as below.

## What is in it

Query these views. `started` is UTC text, `started_at` is Unix seconds, and every `_ms` column is
milliseconds.

| View | One row per | Key columns |
|---|---|---|
| `page_views` | page opened | `page`, `usable_ms`, `usable_hidden`, `ready_ms`, `settled`, `resumed`, `initial`, `resources`, `cached`, `bytes`, `long_tasks_ms`, `fcp_ms`, `lcp_ms` |
| `resources` | call, picture or script a page loaded from the network | `route`, `duration_ms`, split into `queued_ms`, `wait_ms`, `download_ms`; `server_ms`, `after_ready` |
| `requests` | request the server answered | `route`, `duration_ms`, `first_byte_ms`, `status`, `bytes`, `concurrent`, `stream` |
| `interactions` | press that took over about 100 ms to show | `interaction`, `page`, `target`, `delay_ms`, `processing_ms` |
| `waits` | wait for a result inside a page already open | `wait`, `page`, `duration_ms`, `finished`, `hidden` |
| `work` | step inside a request, run or job | `kind`, `name`, `listing`, `parent_id`, `attributes` |

`work.kind` is `run` (a plan or deploy), `stage` (one listing's stage), `call` (Etsy or Printify),
`job` (a timed job) or `work` (a render, a thumbnail, a fit).

- `usable_ms` runs from the navigation until what the page is for is painted: its list, its editor,
  its order, not its pictures or secondary data. Compare this one first, since it is what a person
  waits for. It is empty when the page was left, or its load failed, before then, so count the empty
  ones too: a median leaves out the visits nobody waited for. Read it where `usable_hidden = 0`;
  it doesn't need `settled`. Opening `/listings/:name/deploy` only starts a run and moves on, so it
  never has one.
- `ready_ms` runs from the navigation until the page's last call or visible picture finished, and
  is never before `usable_ms`. Pictures off the screen, and those fetched ahead for a later click,
  count in `resources` and `bytes` but not here. Their `resources` rows show how long they went on.
  Read `ready_ms` only where `settled = 1 AND hidden = 0`: otherwise the page was left, or was in
  the background.
- `resumed = 1` is a return to the app, timed until its fresh data is on screen. It has a
  `ready_ms` but no `usable_ms`, since the page was already there. Leave these rows out when you
  compare how pages open.
- A view ends when its tab or app goes to the background, so a phone that then closes the app
  doesn't lose it.
- `after_ready = 1` is a load that began once the page was ready: a poll, or something a press
  asked for. Leave it out when you ask what the page itself waited for.
- `waits` holds `switch tab`, `open picture`, `redraw preview`, `pick version`, `save` (the
  automatic saves), `open jump` (Ctrl K, until the search box is ready for typing) and `next listing`
  (a press in a batch's review, until the next listing's first image is painted).
  Read `duration_ms` where `finished = 1 AND hidden = 0`. An unfinished one was given up.
- Safari hides a lazy picture's phases from the page. Its row has the whole `duration_ms`, and
  `server_ms` and `bytes` from the server's own record, with the phases left empty.
- `version` is the server's commit. Use it to compare before and after a change.
- `device` is `phone`, `desktop`, `extension` or `other` (a script or the CLI).
- `wait_ms - server_ms` is the network. A large `queued_ms` means the browser was holding the
  request back, usually because six others to the server were already running.
- On Windows, Chrome's network phases can run up to about 50 ms behind the page's clock. Don't read
  much into a smaller `queued_ms`.
- Steps too short to record alone are totals in their span's `attributes`: `yaml_count` and
  `yaml_ms`, the listings read's `load_ms`, `status_ms` and `checks_ms`, a call's `attempt_count`
  and `pacing_ms` (waiting for Etsy's rate limit).

## How rows connect

- `session_id` is one browser tab, across reloads. `view_id` is one page opened in it.
- `trace_id` is one request, run or job: its `requests` row, the `resources` row of the browser
  that asked, and all the `work` done for it.

## Queries to start from

What costs the most time overall, by route:

```sql
SELECT route, COUNT(*) AS n, ROUND(SUM(duration_ms) / 1000, 1) AS total_s,
       ROUND(AVG(duration_ms)) AS avg_ms, ROUND(MAX(duration_ms)) AS max_ms
FROM requests WHERE NOT stream AND app = 'server'
GROUP BY route ORDER BY total_s DESC LIMIT 20;
```

The median and 95th percentile of each page, by device and version, with the share of visits that
never became usable. SQLite's own `percentile` is missing from most Python builds, so this ranks
the rows. Below 20 visits the 95th percentile is the slowest one:

```sql
WITH opened AS (
  SELECT page, device, version, usable_ms FROM page_views
  WHERE resumed = 0 AND COALESCE(usable_hidden, hidden) = 0
), ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY page, device, version
                               ORDER BY usable_ms NULLS LAST) AS i,
         COUNT(usable_ms) OVER (PARTITION BY page, device, version) AS n
  FROM opened
)
SELECT page, device, version, COUNT(*) AS visits,
       ROUND(AVG(usable_ms) FILTER (WHERE i IN ((n + 1) / 2, (n + 2) / 2))) AS median,
       ROUND(MAX(usable_ms) FILTER (WHERE i = (95 * n + 99) / 100)) AS p95,
       ROUND(100.0 * (COUNT(*) - n) / COUNT(*)) AS not_usable_percent
FROM ranked GROUP BY page, device, version, n ORDER BY p95 DESC;
```

Everything one slow page loaded, in order:

```sql
SELECT route, ROUND((started_at - MIN(started_at) OVER ()) * 1000) AS at_ms, duration_ms,
       queued_ms, wait_ms, server_ms, download_ms, bytes
FROM resources
WHERE view_id = (SELECT view_id FROM page_views WHERE settled = 1 ORDER BY ready_ms DESC LIMIT 1)
ORDER BY started_at;
```

What the server did for one request:

```sql
SELECT kind, name, duration_ms, attributes FROM work
WHERE trace_id = (SELECT trace_id FROM requests WHERE NOT stream ORDER BY duration_ms DESC LIMIT 1)
ORDER BY started_at;
```

## Adding a measurement

A new page calls `usePageUsable(<its main data is there>)` (`src/ui/src/telemetry/usable.ts`).

For a wait inside a page (`src/ui/src/telemetry/waits.ts`), add its name to `WaitName`. Then use
`startWait` when the code knows the moment the result is there, `useWait` in a component that
renders it, or `waitUntilQuiet` when the result is whatever the press makes the page load.

`core/telemetry` has `@timed("name")` for a function worth a row of its own, `@tallied("step")` or
`with tally("step")` for a short one that repeats, and `with span(kind, name)` for a block. Keep
personal details and order numbers out of names and attributes.

A thread pool starts without the caller's context. Submit `copy_context().run, function` so that
the work stays part of its request or run.

## Turning it off

Set `ETSY_LISTINGS_TELEMETRY=off` in the server's environment and restart it. Deleting
`.cache/telemetry/` while the server is stopped is always safe.
