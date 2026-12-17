"""Runs the server's timed jobs on APScheduler, each through the job gate (ADR-0067)."""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
from pydantic import BaseModel

from etsy_listings.core import telemetry
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.clock import utc_now
from etsy_listings.core.workspace.sqlite import KV_SCHEDULE
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

Clock = Callable[[], datetime]


@dataclass(frozen=True)
class TimedJob:
    name: str
    every: timedelta
    run: Callable[[], None]
    label: str
    """What the backup status names while it waits for this job."""


class _Record(BaseModel):
    last_completed: dict[str, datetime] = {}


_SCHEDULE_STORE = KvStore(KV_SCHEDULE, _Record, warn="every timed job runs as if it never had")


class Scheduler:
    def __init__(
        self,
        workspace: Workspace,
        jobs: Sequence[TimedJob],
        *,
        gate: JobGate,
        clock: Clock = utc_now,
    ) -> None:
        self._workspace = workspace
        self._jobs = tuple(jobs)
        self._gate = gate
        self._clock = clock
        self._job_locks = {job.name: threading.Lock() for job in self._jobs}
        # APScheduler skips a run more than a second late by default; a job
        # late because the machine slept or the gate held it still runs, once.
        self._scheduler = BackgroundScheduler(
            timezone=UTC,
            job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": None},
        )

    def start(self) -> None:
        """A job whose interval passed since its last completed run, or that
        never ran, runs once now; the rest wait out what is left of theirs.
        Without jobs no thread starts."""
        if not self._jobs:
            return
        completed = self._read().last_completed
        now = self._clock()
        # APScheduler counts on the wall clock; only the wait left crosses
        # over, so the injected clock alone decides what is due.
        wall = datetime.now(UTC)
        for job in self._jobs:
            last = completed.get(job.name)
            wait = timedelta(0) if last is None else max(last + job.every - now, timedelta(0))
            self._scheduler.add_job(
                self._run,
                IntervalTrigger(seconds=job.every.total_seconds(), timezone=UTC),
                args=(job,),
                id=job.name,
                next_run_time=wall + wait,
            )
        self._scheduler.start()

    def stop(self) -> None:
        """Waits for running jobs; stop the job gate first so none is left waiting on it."""
        if self._scheduler.running:
            self._scheduler.shutdown(wait=True)

    @property
    def job_names(self) -> frozenset[str]:
        return frozenset(self._job_locks)

    def run_now(self, name: str) -> bool:
        """Runs the job in this thread, after any run of it already going; True once it
        completed. The job gate still holds it during a backup."""
        job = next(job for job in self._jobs if job.name == name)
        return self._run(job)

    def last_completed(self, name: str) -> datetime | None:
        return self._read().last_completed.get(name)

    def _run(self, job: TimedJob) -> bool:
        with self._job_locks[job.name]:
            return self._run_locked(job)

    def _run_locked(self, job: TimedJob) -> bool:
        ticket = self._gate.wait_admit(job.label)
        if ticket is None:
            return False
        with ticket:
            try:
                with telemetry.span("job", job.name):
                    job.run()
            except Exception:
                logger.exception("timed job %r failed", job.name)
                return False
            self._completed(job.name)
            return True

    def _completed(self, name: str) -> None:
        now = self._clock()
        _SCHEDULE_STORE.update(
            self._workspace,
            _Record,
            lambda record: record.model_copy(
                update={"last_completed": {**record.last_completed, name: now}}
            ),
            updated_at=now,
        )

    def _read(self) -> _Record:
        return _SCHEDULE_STORE.read(self._workspace, _Record())
