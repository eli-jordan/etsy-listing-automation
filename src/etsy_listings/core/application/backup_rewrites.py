"""Paths deleted from the workspace that the next backup rewrites out of every snapshot.

The retention job deletes a delivered order's buyer photos, versions and proofs, but older
restic snapshots still hold them. It asks here, and the backup run drains the requests with
``restic rewrite --exclude`` in its tidy, before any prune, so the data leaves the backups
within one retention cycle (customizable designs technical design, *Retention and backups*;
ADR-0063). The requests live in the workspace's ``.state/``, so they outlive a restart and a run
that could not tidy.
"""

from __future__ import annotations

import threading
from collections.abc import Iterable

from pydantic import BaseModel

from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_LOCK = threading.Lock()
"""The retention job and the backup run are threads of one server."""


class _Requests(BaseModel):
    excludes: list[str] = []
    """restic exclude patterns, relative to the workspace: one without a leading ``/`` matches
    at any depth, so it still matches snapshots taken before the workspace moved."""


class BackupRewrites:
    def __init__(self, workspace: Workspace) -> None:
        self._file = workspace.backup_rewrites_file()

    def request(self, excludes: Iterable[str]) -> None:
        with _LOCK:
            known = self._read()
            added = [pattern for pattern in dict.fromkeys(excludes) if pattern not in known]
            if added:
                self._write([*known, *added])

    def pending(self) -> tuple[str, ...]:
        with _LOCK:
            return tuple(self._read())

    def done(self, excludes: Iterable[str]) -> None:
        """Only these: a request made while the rewrite ran waits for the next one."""
        finished = set(excludes)
        with _LOCK:
            self._write([pattern for pattern in self._read() if pattern not in finished])

    def _read(self) -> list[str]:
        """An unreadable file raises rather than reading as empty, which would drop requests."""
        try:
            return _Requests.model_validate_json(read_bytes_retrying(self._file)).excludes
        except FileNotFoundError:
            return []

    def _write(self, excludes: list[str]) -> None:
        write_json_atomic(self._file, _Requests(excludes=excludes).model_dump(mode="json"))
