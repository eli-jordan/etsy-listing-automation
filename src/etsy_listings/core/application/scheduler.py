"""Runs the server's timed jobs on APScheduler, each through the job gate (ADR-0067)."""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
from pydantic import BaseModel, ValidationError

from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

Clock = Callable[[], datetime]


def _utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class TimedJob:
    name: str
    every: timedelta
    run: Callable[[], None]
    label: str
    """What the backup status names while it waits for this job."""


class _Record(BaseModel):
    last_completed: dict[str, datetime] = {}


class Scheduler:
    def __init__(
        self,
        workspace: Workspace,
        jobs: Sequence[TimedJob],
        *,
        gate: JobGate,
        clock: Clock = _utc_now,
    ) -> None:
        self._file = workspace.schedule_file()
        self._jobs = tuple(jobs)
        self._gate = gate
        self._clock = clock
        self._record_lock = threading.Lock()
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
                job.run()
            except Exception:
                logger.exception("timed job %r failed", job.name)
                return False
            self._completed(job.name)
            return True

    def _completed(self, name: str) -> None:
        with self._record_lock:
            record = self._read()
            record.last_completed[name] = self._clock()
            write_json_atomic(self._file, record.model_dump(mode="json"))

    def _read(self) -> _Record:
        if not self._file.is_file():
            return _Record()
        try:
            return _Record.model_validate_json(read_bytes_retrying(self._file))
        except ValidationError:
            logger.warning("%s is unreadable; every timed job runs as if it never had", self._file)
            return _Record()
