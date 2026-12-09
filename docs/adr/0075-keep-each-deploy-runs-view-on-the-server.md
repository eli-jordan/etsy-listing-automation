# ADR-0075: Keep each deploy run's view on the server

Status: accepted. First recorded 2026-12-09. Amends ADR-0041 (deployments as server-side
resources): its stream now carries view deltas, not engine events.

The deploy pages used to rebuild what they show from a run's events. `GET /api/runs/{id}` sent
every event the run had recorded. The single-listing page and the batch page each ran their own
reducer over those events to reattach, then folded the stream's events into the result. A batch
apply also fetched its review's events and replayed both runs, so the reviewed plans stayed on
screen. The same rules lived in three TypeScript reducers, and every reattach replayed the whole
history, large plan snapshots included.

Now each run keeps its own view, in `core/application/deploy/run_view.py`:

- `Run` folds each event into a `RunView` as the event is appended, under the log's lock. The
  view holds the phase, phase times, review order, where the run is, and one `ListingRunView`
  per listing: its plan, reviewed plan, fingerprint, failures, stage runtimes and previews.
- How a fresh plan lands depends on the run. A listing deploy replaces the plan shown. A
  workspace or batch review also records it as the reviewed plan. A reviewed apply starts from
  its review's view and keeps the reviewed plan, adopting only the stages chosen at apply
  (`etsy_activate`). A listing apply starts with the plan its page showed.
- `GET /api/runs/{id}` answers the view instead of the events.
  `GET /api/runs/{id}/events` sends one `delta` frame per event: the run fields the event
  changed, and the changed fields of each listing it touched. A frame's SSE id is its event's
  id, and `view.version` is the id of the last event folded in, so a page that reloads the view
  streams on from there. The first frame is the whole view. A large plan goes out once, on the
  event that brought it.

The pages merge deltas into the view they loaded and read it through small adapters. They no
longer fetch a review alongside its apply. What the seller sees is unchanged, with one
exception: a listing apply reattached after a reload now shows its plan before re-planning,
as the live page always did.
