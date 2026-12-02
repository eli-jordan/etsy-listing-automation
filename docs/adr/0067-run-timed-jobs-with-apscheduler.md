# ADR-0067: Run timed jobs with APScheduler

Status: accepted. First recorded 2026-12-02.

Custom orders need timed work: hourly Etsy receipt and Printify polls,
reminders and print-anyway at stated hours, starting queued design runs, and a
daily retention sweep. The server runs them on APScheduler 3.x
(`BackgroundScheduler`, in-memory job store), started in the FastAPI lifespan
and wrapped so every job respects `JobGate`.

**Catch-up is ours.** The in-memory store forgets runs that were missed while
the server was down. The app persists each job's last completed run in the
workspace and, on start, runs once any job whose interval has passed.

**Considered options.** Generalising the backup coordinator's own 5-minute
thread would have added no dependency and been easier to test with a fixed
clock; APScheduler was chosen for its interval and cron triggers,
`max_instances` and `coalesce`, so new jobs are a line each. Its SQLAlchemy job
store was rejected to avoid adding a database. Windows Task Scheduler was
rejected because a CLI run would race the server, whose locks are per process.

**Consequences.** One new runtime dependency. The backup coordinator keeps its
own loop until it is moved onto the scheduler separately.
