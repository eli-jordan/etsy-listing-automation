"""A real restic backup of the run's workspace into a throwaway repository in the run folder,
then one restore into the run folder, checked against the workspace. Real runs only; needs
the restic binary (~/.etsy-listings/restic/0.19.1/restic.exe), which is only run.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_backup.py
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import real_steps

PASSWORD = "verify-etsy-listings-throwaway"
BACKUP_MS = 10 * 60 * 1000


def run(j: Any) -> None:
    real_steps.require_real(j)
    page = j.page
    folder = Path(j.state.folder)
    j.goto("/admin?section=backup")
    page.get_by_role("heading", name="Backups are off").wait_for()
    page.get_by_role("button", name="Set up backups").click()
    page.get_by_label("Backup storage folder").fill(str(folder / "backup-repo"))
    page.get_by_label("Password", exact=True).fill(PASSWORD)
    page.get_by_label("Repeat password").fill(PASSWORD)
    page.get_by_role("checkbox").check()
    j.shot("01-setup")
    page.get_by_role("button", name="Create and back up now").click()
    page.get_by_role("heading", name="Backed up a moment ago").wait_for(timeout=BACKUP_MS)
    j.snap("02-backed-up")
    j.shot("02-backed-up")

    page.get_by_role("button", name="Restore…").first.click()
    target = folder / "restore-check"
    page.get_by_label("Restore into").fill(str(target))
    page.get_by_role("button", name="Restore to this folder").click()
    page.get_by_role("heading", name="Restored", exact=False).wait_for(timeout=BACKUP_MS)
    j.shot("03-restored")
    restored = next(target.rglob("shop.yaml"))
    same = restored.read_bytes() == (j.workspace / "shop.yaml").read_bytes()
    j.check(same, f"the restored shop.yaml ({restored}) matches the workspace's")
