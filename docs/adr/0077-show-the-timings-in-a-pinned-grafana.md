# ADR-0077: Show the timings in a pinned Grafana that runs on demand

Status: accepted. First recorded 2026-12-17.

`etsy-listings perf-dashboard` shows the timings of
[ADR-0076](0076-record-the-apps-timings-in-a-local-sqlite-file.md) as charts. It runs Grafana in
the foreground on the workspace's timings file and stops it on Ctrl-C.

- **Grafana, not Datasette.** Both drew the same eight charts from the same file. Datasette needs
  no install and about 100 MB of memory. Grafana was chosen because its trace view shows one page
  opened with its browser requests, the server's answers and the work inside each, nested on one
  time line.
- **The Windows build, not a container.** Docker on Windows needs WSL or Hyper-V. The timings file
  is in SQLite's WAL mode, which needs every process that uses it to be on one machine, so a
  container might not read it reliably.
- **Pinned and checked, under `~/.etsy-listings/grafana`**, like restic and the layer renderer's
  Node. One copy serves every workspace and checkout.
- **Only what it needs is kept.** Grafana bundles connectors to 15 other databases and starts each
  as a process. Without them it runs 2 processes instead of 17, in about half the memory. The
  SQLite connector is signed, and Grafana refuses it with any of its files missing, so the builds
  for other systems stay in it.
- **The charts live in the repository**, at
  `src/etsy_listings/core/performance_dashboard/dashboards/`. Grafana's own screens can't save
  changes to them, so a change is reviewed like code.
- **Several small dashboards, each for one question**, instead of one with every chart.
- **Visitors are editors, without signing in.** Grafana gives Explore, where the seller writes
  their own queries, only to editors. An editor still can't save over the repository's charts.
- **It can't change the timings.** The file is opened read-only, and Grafana listens on this
  machine only.
- **It can't be left running.** Grafana runs in a process group that Windows ends with the
  command, however the command ends.

It runs on 64-bit Windows only, which is where the app runs. Another system needs its own pinned
archive.

## Amendment, 2026-12-21: Apple silicon Macs

The dashboard also runs on an Apple silicon Mac, where the seller tests the app. It pins
Grafana's darwin arm64 archive by the digest Grafana publishes beside it; the SQLite connector's
one zip already carries a darwin arm64 backend. On macOS Grafana runs in its own session, which
the command kills when it ends normally or is interrupted. Unlike the Windows job object, a
command killed outright leaves Grafana running.
