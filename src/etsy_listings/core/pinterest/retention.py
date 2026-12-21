"""Old pin weeks' folders, deleted by the daily ``retention`` job (technical design, *Media and
rendering*). Their records stay in ``state.db`` for This Year and Pin stats; only the media and
the agent's run files go."""

from __future__ import annotations

import shutil
from datetime import date, timedelta
from typing import Final

from etsy_listings.core.workspace.workspace import Workspace

KEEP_FOR: Final = timedelta(weeks=8)


def clear_old_pin_weeks(workspace: Workspace, *, today: date) -> None:
    """Deletes each ``.state/pinterest/<Monday>/`` more than 8 weeks before ``today``; a folder
    not named by a date isn't a pin week's and stays."""
    root = workspace.pinterest_dir()
    if not root.is_dir():
        return
    for folder in root.iterdir():
        try:
            monday = date.fromisoformat(folder.name)
        except ValueError:
            continue
        if folder.is_dir() and monday < today - KEEP_FOR:
            shutil.rmtree(folder)
