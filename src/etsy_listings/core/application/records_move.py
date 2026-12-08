"""The move of a workspace's records into ``.state/``: ``orders/`` and ``conversations/`` from
its top level, beside the app's other records and away from the files the seller edits (ADR-0070,
amended 2026-12-08), which ``etsy-listings migrate orders`` makes before it folds the follow-ups
in; and the confirmed batches from ``.cache/`` (ADR-0071, ``migrate cache-records``).

Each entry is renamed, never copied, so a run cut short leaves every file on one side or the
other, and the next run merges what is left into what is already there. A file on both sides
with the same bytes is kept once; with different bytes it is a clash, and nothing moves."""

from __future__ import annotations

import json
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final

from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

OLD_ORDERS_DIR: Final = "orders"
OLD_CONVERSATIONS_DIR: Final = "conversations"
"""Where a workspace kept before 2026-12-08 held its orders and conversations, at its top
level. Only the migrations, the startup refusal and the simulator's copy look here."""
MOVES_FILE: Final = "moves.json"
"""Inside the run's ``.state/migrations/<name>-<UTC time>/``: each rename it made, oldest
first, in place of copies of files whose bytes it never changed."""

Pairs = Sequence[tuple[Path, Path]]
"""Each old folder with the folder under ``.state/`` its entries move into."""


class RecordsClashError(RefusedError):
    def __init__(self, clashes: list[str]) -> None:
        listed = "; ".join(clashes)
        super().__init__(
            f"Nothing was moved: {listed}. Keep the one that is right, delete the other, "
            "then run this again."
        )


@dataclass(frozen=True)
class Move:
    source: Path
    target: Path


@dataclass
class Plan:
    moves: list[Move] = field(default_factory=list)
    duplicates: list[Path] = field(default_factory=list)
    """Files whose same bytes are under ``.state/`` already, removed instead of moved."""
    folders: list[Path] = field(default_factory=list)
    """The old top-level folders, removed once empty."""

    def __bool__(self) -> bool:
        """True while an old folder is there, to move from or remove."""
        return bool(self.folders)


def pending(workspace: Workspace, pairs: Pairs | None = None) -> bool:
    return any(old.exists() for old, _ in (pairs or order_pairs(workspace)))


def plan(workspace: Workspace, pairs: Pairs | None = None) -> Plan:
    """What the move does, the orders' by default; refused, before anything is written, when a
    file on both sides differs."""
    found = Plan()
    clashes: list[str] = []
    for old, new in pairs or order_pairs(workspace):
        if not old.exists():
            continue
        found.folders.append(old)
        for entry in sorted(old.iterdir()):
            _plan_entry(workspace, entry, new / entry.name, found, clashes)
    if clashes:
        raise RecordsClashError(clashes)
    return found


def apply(workspace: Workspace, planned: Plan, folder: Path) -> None:
    """Records the renames in ``folder`` first, then makes them."""
    moves = [{"from": source, "to": target} for source, target in moved(workspace, planned)]
    folder.mkdir(parents=True, exist_ok=True)
    (folder / MOVES_FILE).write_bytes(json.dumps(moves, indent=2).encode() + b"\n")
    for move in planned.moves:
        move.target.parent.mkdir(parents=True, exist_ok=True)
        move.source.replace(move.target)
    for duplicate in planned.duplicates:
        duplicate.unlink()
    for old in planned.folders:
        _remove_empty_tree(old)


def moved(workspace: Workspace, planned: Plan) -> list[tuple[str, str]]:
    return [(_shown(workspace, m.source), _shown(workspace, m.target)) for m in planned.moves]


def record_name(workspace: Workspace, path: Path) -> str:
    """A path under ``.state/`` named from ``.state/``, any other from the workspace root: how
    backup rewrites and migration copies name an order's or conversation's file, so one name
    matches it on either side of the move (restic matches a relative pattern at any depth)."""
    state = workspace.root / layout.STATE_DIR
    return path.relative_to(state if path.is_relative_to(state) else workspace.root).as_posix()


def _shown(workspace: Workspace, path: Path) -> str:
    return path.relative_to(workspace.root).as_posix()


class _WhereKept(Workspace):
    """Reads and writes each order and conversation where it is now, so the conversations
    migration and a dry run work before the move: at the top level until it moves."""

    def order_dir(self, receipt: int) -> Path:
        old = self.root / OLD_ORDERS_DIR / str(receipt)
        return old if old.is_dir() else super().order_dir(receipt)

    def order_receipts(self) -> list[int]:
        old = self.root / OLD_ORDERS_DIR
        found = old.iterdir() if old.is_dir() else ()
        kept = [int(p.name) for p in found if p.is_dir() and p.name.isdigit()]
        return sorted({*super().order_receipts(), *kept})

    def conversation_file(self, receipt: int | str) -> Path:
        old = self.root / OLD_CONVERSATIONS_DIR / f"{receipt}.jsonl"
        return old if old.is_file() else super().conversation_file(receipt)


def where_kept(workspace: Workspace) -> Workspace:
    if not pending(workspace):
        return workspace
    return _WhereKept(workspace.root, workspace.defaults)


def order_pairs(workspace: Workspace) -> Pairs:
    root = workspace.root
    return (
        (root / OLD_CONVERSATIONS_DIR, workspace.conversations_dir()),
        (root / OLD_ORDERS_DIR, workspace.orders_dir()),
    )


def _plan_entry(
    workspace: Workspace, source: Path, target: Path, found: Plan, clashes: list[str]
) -> None:
    if not target.exists():
        found.moves.append(Move(source, target))
    elif source.is_dir() and target.is_dir():
        for entry in sorted(source.iterdir()):
            _plan_entry(workspace, entry, target / entry.name, found, clashes)
    elif source.is_file() and target.is_file() and source.read_bytes() == target.read_bytes():
        found.duplicates.append(source)
    else:
        clashes.append(f"{_shown(workspace, source)} differs from {_shown(workspace, target)}")


def _remove_empty_tree(folder: Path) -> None:
    for directory in sorted(_directories(folder), key=lambda p: len(p.parts), reverse=True):
        if not any(directory.iterdir()):
            directory.rmdir()


def _directories(folder: Path) -> Iterator[Path]:
    if folder.is_dir():
        yield folder
        yield from (p for p in folder.rglob("*") if p.is_dir())
