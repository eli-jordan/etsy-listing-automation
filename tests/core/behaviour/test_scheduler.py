"""The server's timed jobs: their intervals, catch-up after downtime, the job gate and failures."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.scheduler import Scheduler, TimedJob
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


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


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
