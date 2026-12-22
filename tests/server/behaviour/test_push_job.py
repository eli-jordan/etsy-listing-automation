"""The ``push`` timed job (technical design, *The job*): a server with timed jobs and a push sender
checks every minute, through the job gate, and at start when a check is overdue, which is how
the orders that joined while it was down push (spec, *Catch-up*)."""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.backup_coordinator import BackupEnvironment
from etsy_listings.core.application.push_jobs import PUSH_JOB
from etsy_listings.core.backup.binary import RESTIC_BINARY_ENV_VAR
from etsy_listings.core.config.secrets import BACKUP_PASSWORD_VAR
from etsy_listings.core.push.devices import Device, DeviceStore, Subscription
from etsy_listings.core.push.notifier import Notifier
from etsy_listings.core.push.sender import Delivery, Push, RecordingSender
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.backups import configure_backups
from tests.support.gates import GATE_TIMEOUT
from tests.support.push import Orders, push_workspace
from tests.support.restic import InMemoryRestic


class Heard(RecordingSender):
    """Signals each push it records."""

    def __init__(self) -> None:
        super().__init__()
        self.arrived = threading.Event()

    def send(self, device: Device, push: Push) -> Delivery:
        delivery = super().send(device, push)
        self.arrived.set()
        return delivery


def no_rollup(workspace: Workspace) -> None:
    """The real clock decides whether a roll-up is due: off, so the pushes are the test's."""
    with workspace.settings_file().open("ab") as settings:
        settings.write(b"\nnotifications:\n  rollup: false\n")


def seeded(workspace: Workspace, now: datetime) -> DeviceStore:
    """A phone on, and the notifier's check from before the server stopped."""
    devices = DeviceStore(workspace)
    subscription = Subscription.model_validate(
        {"endpoint": "https://web.push.apple.com/QAbc", "keys": {"p256dh": "BPub", "auth": "a1"}}
    )
    devices.add(subscription, name="iPhone", origin="https://studio.ts.net", now=now)
    Notifier(workspace, devices, RecordingSender(), clock=lambda: now - timedelta(hours=1)).check()
    return devices


def test_a_server_that_was_down_pushes_what_joined_meanwhile_when_it_starts(
    workspace_root: Path,
) -> None:
    workspace = push_workspace(workspace_root)
    no_rollup(workspace)
    now = datetime.now(UTC)
    seeded(workspace, now)
    sarah = Orders(workspace, now).add("question", "Sarah")
    sender = Heard()

    app = create_app(workspace, timed_jobs=lambda *_: (), push_sender=sender)
    assert PUSH_JOB in app.state.services.scheduler.job_names
    with TestClient(app):
        assert sender.arrived.wait(GATE_TIMEOUT)

    [(_device, push)] = sender.sent
    assert push.path == f"/orders/{sarah}"


def test_an_app_without_a_push_sender_has_no_push_job(workspace_root: Path) -> None:
    app = create_app(push_workspace(workspace_root), timed_jobs=lambda *_: ())
    assert PUSH_JOB not in app.state.services.scheduler.job_names


def test_the_servers_push_job_watches_its_backups(
    workspace_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(BACKUP_PASSWORD_VAR, raising=False)
    monkeypatch.setenv(RESTIC_BINARY_ENV_VAR, str(tmp_path / "restic"))
    now = datetime.now(UTC)
    workspace = push_workspace(workspace_root)
    seeded(workspace, now)
    configure_backups(workspace_root, tmp_path / "gone")
    no_rollup(workspace)
    backup = BackupEnvironment(home=tmp_path / "home", restic=InMemoryRestic(lambda: now))
    sender = Heard()

    app = create_app(workspace, backup=backup, timed_jobs=lambda *_: (), push_sender=sender)
    with TestClient(app):
        assert sender.arrived.wait(GATE_TIMEOUT)

    [(_device, push)] = sender.sent
    assert (push.title, push.path) == ("⚠️ Backups need attention", "/admin?section=backup")
