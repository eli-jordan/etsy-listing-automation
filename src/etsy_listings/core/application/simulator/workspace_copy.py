"""Copies the live workspace into the simulator's own, caches included so renders and
Marigold preparations aren't made again, leaving out what could reach the real shop or
belongs to real buyers: the server's state, which holds the orders (every receipt's one record
since ADR-0070) and the conversations, Etsy's sign-in and backups. Of the server's
state it copies only the confirmed batches and the AI proposals, which hold no buyer's data
(ADR-0071)."""

from __future__ import annotations

import shutil
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Final

import yaml
from pydantic import BaseModel

from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.sqlite import (
    backup_sqlite,
    close_workspace_dbs,
    export_state_tables,
)
from etsy_listings.core.workspace.trees import remove_tree

LEFT_OUT: Final = frozenset(
    {
        layout.STATE_DIR,
        layout.AUTH_DIR,
        layout.SIMULATOR_DIR,
        ".git",
    }
)
"""Top-level entries never copied. Without ``.auth`` the copy cannot sign in to Etsy, so
nothing in it can rotate the live shop's refresh token."""

DROPPED_SECRETS: Final = frozenset({"ETSY_LISTINGS_BACKUP_PASSWORD"})
_LIVE_CACHE_DB_FILES: Final = frozenset(
    {
        layout.CACHE_DB_FILE,
        f"{layout.CACHE_DB_FILE}-wal",
        f"{layout.CACHE_DB_FILE}-shm",
    }
)
_KEPT_STATE_TABLES: Final[tuple[str, ...]] = ("batches", "batch_rows", "proposals")
SUFFIX: Final = "-sim"


class CopyRecord(BaseModel):
    copied_from: str
    copied_at: datetime


@dataclass(frozen=True)
class Prepared:
    root: Path
    record: CopyRecord
    copied: bool
    """True when this call made the copy; False when it reused one."""


def default_copy(live: Path) -> Path:
    return live.with_name(live.name + SUFFIX)


def marker(root: Path) -> Path:
    return root / layout.SIMULATOR_DIR / layout.SIMULATOR_MARKER_FILE


def read_record(root: Path) -> CopyRecord | None:
    try:
        return CopyRecord.model_validate_json(read_bytes_retrying(marker(root)))
    except (OSError, ValueError):
        return None


def prepare(live: Path, copy: Path, *, reset: bool, now: datetime) -> Prepared:
    """The simulator's workspace at ``copy``: made from ``live`` when missing or when
    ``reset``, otherwise the one already there. A folder that exists but was not made here
    is never deleted or written to."""
    live, copy = live.resolve(), copy.resolve()
    if copy == live or copy.is_relative_to(live) or live.is_relative_to(copy):
        raise RefusedError(
            f"the simulator's workspace {copy} must be outside the live workspace {live}"
        )
    if copy.exists():
        record = read_record(copy)
        if record is None:
            raise RefusedError(
                f"{copy} exists but is not a simulator workspace; choose another --workspace"
            )
        if not reset:
            return Prepared(copy, record, copied=False)
        close_workspace_dbs(copy)
        remove_tree(copy)
    if not (live / layout.SHOP_FILE).is_file():
        raise RefusedError(f"{live} is not a workspace: it has no {layout.SHOP_FILE}")
    shutil.copytree(live, copy, ignore=_ignored(live))
    _copy_cache_db(live, copy)
    _copy_kept_records(live, copy)
    _drop_backups(copy / layout.SETTINGS_FILE)
    _drop_secrets(copy / layout.ENV_FILE)
    record = CopyRecord(copied_from=str(live), copied_at=now)
    write_json_atomic(marker(copy), record.model_dump(mode="json"))
    return Prepared(copy, record, copied=True)


def _copy_cache_db(live: Path, copy: Path) -> None:
    source = live / layout.CACHE_DIR / layout.CACHE_DB_FILE
    if source.is_file():
        backup_sqlite(source, copy / layout.CACHE_DIR / layout.CACHE_DB_FILE)


def _copy_kept_records(live: Path, copy: Path) -> None:
    """Keep batch asset folders and non-buyer SQLite tables (batches, batch_rows, proposals)
    while leaving out orders, conversations, push records, watermarks and legacy JSON (ADR-0078)."""
    batches_dir = live / layout.STATE_DIR / layout.BATCHES_DIR
    if batches_dir.is_dir():
        for entry in batches_dir.iterdir():
            if entry.is_dir():
                shutil.copytree(
                    entry,
                    copy / layout.STATE_DIR / layout.BATCHES_DIR / entry.name,
                )
    source_db = live / layout.STATE_DIR / layout.STATE_DB_FILE
    if source_db.is_file():
        export_state_tables(
            source_db,
            copy / layout.STATE_DIR / layout.STATE_DB_FILE,
            _KEPT_STATE_TABLES,
            meta={"legacy_imported": "1"},
        )


def _ignored(live: Path) -> Callable[[str, list[str]], set[str]]:
    live_cache = live / layout.CACHE_DIR

    def ignore(folder: str, names: list[str]) -> set[str]:
        current = Path(folder)
        if current == live:
            return set(names) & LEFT_OUT
        if current == live_cache:
            return set(names) & _LIVE_CACHE_DB_FILES
        return set()

    return ignore


def _drop_backups(settings: Path) -> None:
    """A copy that kept ``backup:`` would back itself up into the live repository."""
    if not settings.is_file():
        return
    document = yaml.safe_load(settings.read_text(encoding="utf-8")) or {}
    if isinstance(document, dict) and document.pop("backup", None) is not None:
        settings.write_text(yaml.safe_dump(document, sort_keys=False), encoding="utf-8")


def _drop_secrets(env: Path) -> None:
    if not env.is_file():
        return
    lines = env.read_text(encoding="utf-8").splitlines(keepends=True)
    kept = [line for line in lines if line.split("=", 1)[0].strip() not in DROPPED_SECRETS]
    env.write_text("".join(kept), encoding="utf-8")
