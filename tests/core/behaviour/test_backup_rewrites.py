"""Deleted buyer data leaves the backups: a rewrite the retention job asks for runs in the next
backup's tidy, after forget and before any prune (customizable designs technical design,
*Retention and backups*; ADR-0063). Against the in-memory repository, so the step order and the
request file are observable without restic."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.application.backup_rewrites import BackupRewrites
from etsy_listings.core.application.backup_run import BackupRunner
from etsy_listings.core.backup.binary import RESTIC_BINARY_ENV_VAR, ResticBinaries
from etsy_listings.core.backup.repository import ResticError
from etsy_listings.core.config.secrets import BACKUP_PASSWORD_VAR
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.backups import configure_backups
from tests.support.restic import InMemoryRestic

NOW = datetime(2026, 11, 23, 9, 0, tzinfo=UTC)
PHOTO = "orders/4630158848/photo"
VERSIONS = "orders/4630158848/versions"


@pytest.fixture(autouse=True)
def _no_ambient_backup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(BACKUP_PASSWORD_VAR, raising=False)
    monkeypatch.delenv(RESTIC_BINARY_ENV_VAR, raising=False)


@pytest.fixture
def workspace(workspace_root: Path, tmp_path: Path) -> Workspace:
    return configure_backups(
        workspace_root, tmp_path / "backups", restic_binary=tmp_path / "restic"
    )


def _runner(workspace: Workspace, tmp_path: Path, restic: InMemoryRestic) -> BackupRunner:
    home = tmp_path / "home"
    return BackupRunner(
        workspace, ResticBinaries(home=home), home=home, restic=restic, now=lambda: NOW
    )


def test_a_requested_rewrite_runs_after_forget_and_before_the_prune(
    workspace: Workspace, tmp_path: Path
) -> None:
    BackupRewrites(workspace).request((PHOTO, VERSIONS))
    restic = InMemoryRestic(lambda: NOW)

    record = _runner(workspace, tmp_path, restic).run()

    assert record.outcome == "succeeded"
    assert restic.operations == ["back_up", "forget", "rewrite", "prune", "check"]
    assert restic.rewritten == [(PHOTO, VERSIONS)]
    assert BackupRewrites(workspace).pending() == ()


def test_a_run_with_nothing_requested_rewrites_nothing(
    workspace: Workspace, tmp_path: Path
) -> None:
    restic = InMemoryRestic(lambda: NOW)

    _runner(workspace, tmp_path, restic).run()

    assert restic.ran("rewrite") == 0


def test_a_failed_rewrite_keeps_the_request_and_stops_before_the_prune(
    workspace: Workspace, tmp_path: Path
) -> None:
    BackupRewrites(workspace).request((PHOTO,))
    restic = InMemoryRestic(lambda: NOW)
    restic.fail("rewrite", ResticError("restic: repository is already locked"))

    record = _runner(workspace, tmp_path, restic).run()

    assert record.outcome == "failed"
    assert restic.ran("prune") == 0
    assert BackupRewrites(workspace).pending() == (PHOTO,)


def test_a_restore_holding_the_repository_leaves_the_request_for_the_next_run(
    workspace: Workspace, tmp_path: Path
) -> None:
    BackupRewrites(workspace).request((PHOTO,))
    restic = InMemoryRestic(lambda: NOW)

    @contextmanager
    def restoring() -> Iterator[bool]:
        yield False

    _runner(workspace, tmp_path, restic).run(maintenance=restoring)

    assert (restic.ran("rewrite"), restic.ran("prune")) == (0, 0)
    assert BackupRewrites(workspace).pending() == (PHOTO,)


def test_a_request_made_while_a_rewrite_runs_waits_for_the_next(
    workspace: Workspace, tmp_path: Path
) -> None:
    rewrites = BackupRewrites(workspace)
    rewrites.request((PHOTO,))
    restic = InMemoryRestic(lambda: NOW)
    restic.on_start = lambda operation: (
        rewrites.request((VERSIONS,)) if operation == "rewrite" else None
    )

    _runner(workspace, tmp_path, restic).run()

    assert restic.rewritten == [(PHOTO,)]
    assert rewrites.pending() == (VERSIONS,)


def test_requests_are_kept_once_each_in_the_order_asked(workspace: Workspace) -> None:
    rewrites = BackupRewrites(workspace)

    rewrites.request((PHOTO, VERSIONS))
    rewrites.request((VERSIONS, PHOTO))

    assert BackupRewrites(workspace).pending() == (PHOTO, VERSIONS)
