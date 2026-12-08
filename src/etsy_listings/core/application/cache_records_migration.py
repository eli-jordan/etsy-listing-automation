"""``etsy-listings migrate cache-records``: the one-off move of the records a workspace kept in
``.cache/`` into ``.state/`` (ADR-0071): the confirmed batches, ``.cache/batches/`` to
``.state/batches/``, and the AI proposals, ``.cache/proposals/`` to ``.state/proposals/``.

The folders are renamed through ``records_move``, never copied: a run cut short leaves every
file on one side or the other, and the next run merges what is left. The run's
``.state/migrations/cache-records-<UTC time>/moves.json`` lists each rename. It reads no other
record, so it runs before or after ``migrate conversations`` and ``migrate orders``."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Final

from etsy_listings.core.application import conversation_migration, order_migration, records_move
from etsy_listings.core.application.conversation_migration import migration_folder
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

COMMAND: Final = "etsy-listings migrate cache-records"
OLD_BATCHES_DIR: Final = f"{layout.CACHE_DIR}/batches"
OLD_PROPOSALS_DIR: Final = f"{layout.CACHE_DIR}/proposals"
"""Where a workspace kept before 2026-12-08 held its confirmed batches and its proposals. Only
this migration and the startup refusal look here."""


class UnmigratedCacheRecordsError(RefusedError):
    def __init__(self, root: Path) -> None:
        super().__init__(
            f"{root} keeps its batches or proposals in {OLD_BATCHES_DIR}/ or "
            f"{OLD_PROPOSALS_DIR}/, as an older version of the app did. Stop the app and run "
            f"`{COMMAND} --root {root}` first; --dry-run shows what it moves. When the app also "
            f"asks for them, run `{conversation_migration.COMMAND}`, then "
            f"`{order_migration.COMMAND}`, then this."
        )


def refuse_unmigrated(workspace: Workspace) -> None:
    """The app reads batches and proposals only from ``.state/``, so a workspace that still
    keeps them in ``.cache/`` would show none, losing the batches' Retry and the seller's
    choices on the proposals."""
    if pending(workspace):
        raise UnmigratedCacheRecordsError(workspace.root)


def pending(workspace: Workspace) -> bool:
    return records_move.pending(workspace, _pairs(workspace))


@dataclass
class Summary:
    moved: list[tuple[str, str]] = field(default_factory=list)
    """Workspace-relative files and folders renamed under ``.state/``, each with its new
    name."""
    backup: Path | None = None
    """The run's migration folder, which lists the renames; ``None`` when nothing moved."""


def migrate(workspace: Workspace, *, dry_run: bool, now: datetime) -> Summary:
    """Every old folder's entries moved under ``.state/``; ``dry_run`` works it out and writes
    nothing. Refused, with nothing moved, when a file on both sides differs."""
    pairs = _pairs(workspace)
    moving = records_move.plan(workspace, pairs)
    summary = Summary(moved=records_move.moved(workspace, moving))
    if moving and not dry_run:
        summary.backup = migration_folder(workspace, "cache-records", now)
        records_move.apply(workspace, moving, summary.backup)
    return summary


def _pairs(workspace: Workspace) -> records_move.Pairs:
    return (
        (workspace.root / OLD_BATCHES_DIR, workspace.batches_dir()),
        (workspace.root / OLD_PROPOSALS_DIR, workspace.proposals_dir()),
    )
