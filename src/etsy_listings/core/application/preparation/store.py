"""Atomic journal writes precede observations and live notifications."""

import threading
import time
from pathlib import Path
from typing import Any

from etsy_listings.core.application.preparation.models import Event, Job
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.calibration import json_bytes
from etsy_listings.core.workspace.file_version import file_version

_MAX_JOURNAL_BYTES = 4 * 1024 * 1024


class Store:
    def __init__(self, workspace: Workspace) -> None:
        self.workspace = workspace
        self.condition = threading.Condition(threading.RLock())
        self._parsed: dict[str, tuple[tuple[int | str, ...], Job]] = {}

    def read(self, identity: str) -> Job:
        path = self.workspace.preparation_job_file(identity)
        with self.condition:
            try:
                version = file_version(path)
            except FileNotFoundError:
                self._parsed.pop(identity, None)
                raise
            cached = self._parsed.get(identity)
            if cached is not None and cached[0] == version:
                return cached[1]
            record = _parse(path, identity)
            self.workspace.template_dir(record.template)
            self._parsed[identity] = (version, record)
            return record

    def jobs(self) -> list[Job]:
        with self.condition:
            identities = self.workspace.preparation_jobs()
            for gone in self._parsed.keys() - set(identities):
                del self._parsed[gone]
            return sorted((self.read(v) for v in identities), key=lambda j: j.order)

    def write(self, job: Job, **changes: Any) -> Job:
        with self.condition:
            now = time.time()
            job = job.model_copy(update={**changes, "updated": now})
            event = Event(
                sequence=job.events[-1].sequence + 1 if job.events else 1,
                job_id=job.id,
                phase=job.phase,
                step=job.step,
                elapsed=max(0, now - job.created),
                placements_completed=job.placements_completed,
                placements_total=len(job.snapshot.placements),
                error=job.error,
            )
            last = job.events[-1] if job.events else None
            if last is None or (last.phase, last.step, last.placements_completed, last.error) != (
                event.phase,
                event.step,
                event.placements_completed,
                event.error,
            ):
                job = job.model_copy(update={"events": (*job.events, event)[-512:]})
            data = json_bytes(job.model_dump(mode="json"))
            if len(data) > _MAX_JOURNAL_BYTES:
                raise ValueError("Preparation journal exceeds size limit")
            path = self.workspace.preparation_job_file(job.id)
            write_bytes_atomic(path, data, durable=True)
            self._parsed[job.id] = (file_version(path), job)
            self.condition.notify_all()
            return job


def _parse(path: Path, identity: str) -> Job:
    if path.stat().st_size > _MAX_JOURNAL_BYTES:
        raise ValueError("Preparation journal exceeds size limit")
    record = Job.model_validate_json(path.read_bytes())
    if record.id != identity:
        raise ValueError("Preparation journal ID does not match its filename")
    return record
