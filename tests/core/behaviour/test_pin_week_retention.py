"""Old pin weeks' folders go with the daily ``retention`` job (technical design, *Media and
rendering*): a week's media and run files are kept for 8 weeks after its Monday."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

from etsy_listings.core.pinterest.retention import clear_old_pin_weeks
from etsy_listings.core.workspace.workspace import Workspace

TODAY = date(2027, 3, 3)


def _week_folder(workspace: Workspace, monday: date) -> Path:
    folder = workspace.pinterest_dir() / monday.isoformat()
    (folder / "media").mkdir(parents=True)
    (folder / "media" / f"{monday.isoformat()}-1.jpg").write_bytes(b"jpeg")
    return folder


def test_a_9_week_old_pin_week_is_deleted_and_a_7_week_old_one_kept(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    old = _week_folder(workspace, date(2026, 12, 28))  # 9 weeks and 3 days before TODAY
    recent = _week_folder(workspace, date(2027, 1, 11))  # 7 weeks and 3 days
    stray = workspace.pinterest_dir() / "notes"
    stray.mkdir()

    clear_old_pin_weeks(workspace, today=TODAY)

    assert not old.exists()
    assert recent.exists()
    assert stray.exists()


def test_with_no_pin_weeks_there_is_nothing_to_clear(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    clear_old_pin_weeks(workspace, today=TODAY + timedelta(days=1))

    assert not workspace.pinterest_dir().exists()
