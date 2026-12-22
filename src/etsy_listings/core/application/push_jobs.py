"""The ``push`` timed job (technical design, *The job*; ADR-0072): the notifier's check, every
minute, through the job gate like the other timed jobs, so a backup or restore pauses it."""

from __future__ import annotations

from datetime import timedelta
from typing import Final

from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.notifier import BackupView, Notifier
from etsy_listings.core.push.sender import PushSender
from etsy_listings.core.push.wording import ETSY_URL
from etsy_listings.core.workspace.workspace import Workspace

PUSH_JOB: Final = "push"
EVERY: Final = timedelta(minutes=1)
"""Up to a minute's delay, for one read of every order a minute (technical design, *Shape*)."""


def push_jobs(
    workspace: Workspace,
    devices: DeviceStore,
    sender: PushSender,
    *,
    backup: BackupView | None = None,
    etsy_url: str = ETSY_URL,
) -> tuple[TimedJob, ...]:
    """With the app's own device store, whose lock the push API shares, and its backup
    coordinator's overview for the backup alert. ``etsy_url``: a simulator's own Etsy pages."""
    notifier = Notifier(workspace, devices, sender, backup=backup, etsy_url=etsy_url)
    return (TimedJob(PUSH_JOB, EVERY, notifier.check, label="Checking what to notify"),)
