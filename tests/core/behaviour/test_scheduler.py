"""The server's timed jobs: their intervals, catch-up after downtime, the job gate and failures."""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

import pytest

from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.scheduler import Scheduler, TimedJob
from etsy_listings.core.workspace.sqlite import KV_SCHEDULE, kv_set, state_db
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.gates import GATE_TIMEOUT, STAYS_OUT

START = datetime(2026, 12, 2, 9, 0, tzinfo=UTC)
HOUR = timedelta(hours=1)


class FixedClock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


class Probe:
    """A job body that counts its runs and lets the test wait for the next one."""

    def __init__(self) -> None:
        self.runs = 0
        self._ran = threading.Condition()

    def __call__(self) -> None:
        with self._ran:
            self.runs += 1
            self._ran.notify_all()

    def wait_for(self, runs: int, *, timeout: float = GATE_TIMEOUT) -> bool:
        with self._ran:
            return self._ran.wait_for(lambda: self.runs >= runs, timeout)


@contextmanager
def running(
    workspace: Workspace, clock: FixedClock, *jobs: TimedJob, gate: JobGate | None = None
) -> Iterator[Scheduler]:
    scheduler = Scheduler(workspace, jobs, gate=gate or JobGate(), clock=clock)
    scheduler.start()
    try:
        yield scheduler
    finally:
        scheduler.stop()


def test_a_job_whose_interval_passed_while_the_server_was_down_runs_once_at_start(
    workspace: Workspace,
) -> None:
    clock = FixedClock(START)
    first = Probe()
    with running(workspace, clock, TimedJob("receipts", HOUR, first, label="Checking receipts")):
        assert first.wait_for(1)

    clock.now = START + 5 * HOUR
    after_downtime = Probe()
    job = TimedJob("receipts", HOUR, after_downtime, label="Checking receipts")
    with running(workspace, clock, job):
        assert after_downtime.wait_for(1)
    assert after_downtime.runs == 1


def test_each_job_runs_when_its_own_interval_has_passed(workspace: Workspace) -> None:
    clock = FixedClock(START)
    hourly, every_ten_minutes = Probe(), Probe()

    def jobs() -> tuple[TimedJob, ...]:
        return (
            TimedJob("receipts", HOUR, hourly, label="Checking receipts"),
            TimedJob("deadlines", timedelta(minutes=10), every_ten_minutes, label="Deadlines"),
        )

    with running(workspace, clock, *jobs()):
        assert hourly.wait_for(1)
        assert every_ten_minutes.wait_for(1)

    clock.now = START + timedelta(minutes=20)
    with running(workspace, clock, *jobs()):
        assert every_ten_minutes.wait_for(2)
        assert not hourly.wait_for(2, timeout=STAYS_OUT)

    clock.now = START + HOUR
    with running(workspace, clock, *jobs()):
        assert hourly.wait_for(2)


def test_a_job_runs_again_each_time_its_interval_passes(workspace: Workspace) -> None:
    probe = Probe()
    with running(
        workspace, FixedClock(START), TimedJob("tick", timedelta(seconds=0.05), probe, label="Tick")
    ):
        assert probe.wait_for(3)


def test_a_job_due_while_a_backup_pauses_jobs_runs_after_the_pause(workspace: Workspace) -> None:
    gate = JobGate()
    gate.pause()
    probe = Probe()
    job = TimedJob("receipts", HOUR, probe, label="Checking receipts")
    with running(workspace, FixedClock(START), job, gate=gate):
        assert not probe.wait_for(1, timeout=STAYS_OUT)
        gate.resume()
        assert probe.wait_for(1)


def test_stopping_the_gate_drops_a_job_still_waiting_for_the_pause(workspace: Workspace) -> None:
    gate = JobGate()
    gate.pause()
    probe = Probe()
    clock = FixedClock(START)
    with running(workspace, clock, TimedJob("receipts", HOUR, probe, label="Receipts"), gate=gate):
        gate.stop()
    assert probe.runs == 0

    clock.now = START + timedelta(minutes=1)
    with running(workspace, clock, TimedJob("receipts", HOUR, probe, label="Receipts")):
        assert probe.wait_for(1), "a job the gate dropped is still due at the next start"


class Failing(Probe):
    def __call__(self) -> None:
        super().__call__()
        raise RuntimeError("Etsy was down")


def test_a_failing_job_is_logged_and_the_others_keep_running(
    workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    failing, other = Failing(), Probe()
    tick = timedelta(seconds=0.05)
    with (
        caplog.at_level(logging.ERROR),
        running(
            workspace,
            FixedClock(START),
            TimedJob("printify", tick, failing, label="Printify"),
            TimedJob("receipts", tick, other, label="Receipts"),
        ),
    ):
        assert other.wait_for(3)
        assert failing.wait_for(3), "a failure stopped the failing job's own schedule"
    assert "'printify'" in caplog.text
    assert "Etsy was down" in caplog.text


def test_a_failed_run_does_not_count_as_completed(workspace: Workspace) -> None:
    clock = FixedClock(START)
    failing = Failing()
    with running(workspace, clock, TimedJob("printify", HOUR, failing, label="Printify")):
        assert failing.wait_for(1)

    clock.now = START + timedelta(minutes=1)
    retried = Probe()
    with running(workspace, clock, TimedJob("printify", HOUR, retried, label="Printify")):
        assert retried.wait_for(1)


def test_an_unreadable_schedule_runs_every_job_once_at_start(
    workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    with state_db(workspace).write() as conn:
        kv_set(conn, KV_SCHEDULE, "{not json")
    probe = Probe()
    with (
        caplog.at_level(logging.WARNING),
        running(workspace, FixedClock(START), TimedJob("receipts", HOUR, probe, label="Receipts")),
    ):
        assert probe.wait_for(1)
    assert "schedule" in caplog.text
    assert "is unreadable" in caplog.text
    assert not workspace.schedule_file().exists()


def test_running_a_job_now_runs_it_once_and_records_it_completed(workspace: Workspace) -> None:
    probe = Probe()
    scheduler = Scheduler(
        workspace,
        (TimedJob("receipts", HOUR, probe, label="Receipts"),),
        gate=JobGate(),
        clock=FixedClock(START),
    )
    assert scheduler.last_completed("receipts") is None

    assert scheduler.run_now("receipts")

    assert probe.runs == 1
    assert scheduler.last_completed("receipts") == START


def test_a_job_run_now_that_fails_answers_false_and_is_not_completed(
    workspace: Workspace,
) -> None:
    job = TimedJob("receipts", HOUR, Failing(), label="Receipts")
    scheduler = Scheduler(workspace, (job,), gate=JobGate(), clock=FixedClock(START))

    assert not scheduler.run_now("receipts")
    assert scheduler.last_completed("receipts") is None


def test_a_job_run_now_never_overlaps_its_scheduled_run(workspace: Workspace) -> None:
    inside, release = threading.Event(), threading.Event()
    overlapped: list[bool] = []
    active = threading.Lock()

    def slow() -> None:
        overlapped.append(not active.acquire(blocking=False))
        inside.set()
        release.wait(GATE_TIMEOUT)
        active.release()

    job = TimedJob("receipts", HOUR, slow, label="Receipts")
    with running(workspace, FixedClock(START), job) as scheduler:
        assert inside.wait(GATE_TIMEOUT)
        inside.clear()
        manual = threading.Thread(target=scheduler.run_now, args=("receipts",))
        manual.start()
        assert not inside.wait(STAYS_OUT), "the manual run started during the scheduled one"
        release.set()
        manual.join(GATE_TIMEOUT)
    assert overlapped == [False, False]


def test_concurrent_job_completions_persist_in_state_db_without_legacy_schedule_json(
    workspace: Workspace,
) -> None:
    names = [f"job_{i}" for i in range(6)]
    jobs = tuple(TimedJob(name, HOUR, lambda: None, label=name) for name in names)
    scheduler = Scheduler(workspace, jobs, gate=JobGate(), clock=FixedClock(START))

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(scheduler.run_now, names))

    assert results == [True] * 6
    for name in names:
        assert scheduler.last_completed(name) == START
    assert workspace.state_db_file().is_file()
    assert not workspace.schedule_file().exists()
