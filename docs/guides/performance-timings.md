# Performance timings

The server and the web UI record how long things take in the workspace's
`.cache/telemetry/telemetry.db` ([ADR-0076](../adr/0076-record-the-apps-timings-in-a-local-sqlite-file.md)).
Use it to find what is slow and to check that a change helped. It is safe to read while the app
runs; open it read-only.

## Looking at charts

```bash
uv run etsy-listings perf-dashboard
```

It opens a dashboard in the browser and runs until Ctrl-C. The first run downloads Grafana into
`~/.etsy-listings/grafana`, which takes about a minute; you can delete that folder at any time. The
charts follow a running server, and the filters at the top choose the versions, the device and the
period. In **Slowest pages**, click a view id to see everything that page loaded in the trace below.

To change a chart, edit
`src/etsy_listings/core/performance_dashboard/dashboards/performance.json`. Run from a checkout,
an open dashboard picks up the edit within a few seconds. Each query is there twice, as
`queryText` and `rawQueryText`: keep the two the same. An agent should query the file directly,
as below.

## What is in it

Query these views. `started` is UTC text, `started_at` is Unix seconds, and every `_ms` column is
milliseconds.

| View | One row per | Key columns |
|---|---|---|
| `page_views` | page opened | `page`, `ready_ms`, `settled`, `initial`, `resources`, `cached`, `bytes`, `long_tasks_ms`, `fcp_ms`, `lcp_ms` |
| `resources` | call, picture or script a page loaded from the network | `route`, `duration_ms`, split into `queued_ms`, `wait_ms`, `download_ms`; `server_ms` |
| `requests` | request the server answered | `route`, `duration_ms`, `first_byte_ms`, `status`, `bytes`, `concurrent`, `stream` |
| `interactions` | press that took over about 100 ms to show | `interaction`, `page`, `target`, `delay_ms`, `processing_ms` |
| `work` | step inside a request, run or job | `kind`, `name`, `listing`, `parent_id`, `attributes` |

`work.kind` is `run` (a plan or deploy), `stage` (one listing's stage), `call` (Etsy or Printify),
`job` (a timed job) or `work` (a render, a thumbnail, a fit).

- `ready_ms` runs from the navigation until the page's last call or visible picture finished.
  Pictures off the screen, and those fetched ahead for a later click, count in `resources` and
  `bytes` but not here. Their `resources` rows show how long they went on. Read `ready_ms` only
  where `settled = 1 AND hidden = 0`: otherwise the page was left, or was in the background.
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

The median and 95th percentile of each page, by device and version. SQLite's own `percentile` is
missing from most Python builds, so this ranks the rows:

```sql
WITH ranked AS (
  SELECT page, device, version, ready_ms,
         PERCENT_RANK() OVER (PARTITION BY page, device, version ORDER BY ready_ms) AS rank
  FROM page_views WHERE settled = 1 AND hidden = 0
)
SELECT page, device, version, COUNT(*) AS n,
       ROUND(MAX(ready_ms) FILTER (WHERE rank <= 0.5)) AS p50,
       ROUND(MAX(ready_ms) FILTER (WHERE rank <= 0.95)) AS p95
FROM ranked GROUP BY page, device, version ORDER BY p95 DESC;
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

`core/telemetry` has `@timed("name")` for a function worth a row of its own, `@tallied("step")` or
`with tally("step")` for a short one that repeats, and `with span(kind, name)` for a block. Keep
personal details and order numbers out of names and attributes.

A thread pool starts without the caller's context. Submit `copy_context().run, function` so that
the work stays part of its request or run.

## Turning it off

Set `ETSY_LISTINGS_TELEMETRY=off` in the server's environment and restart it. Deleting
`.cache/telemetry/` while the server is stopped is always safe.
