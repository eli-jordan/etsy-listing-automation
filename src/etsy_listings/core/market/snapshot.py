"""Latest market research snapshot per listing, stored in `.cache/cache.db` (ADR-0078)."""

from __future__ import annotations

import contextlib
import logging
import sqlite3
from datetime import datetime

from pydantic import BaseModel, ConfigDict, ValidationError

from etsy_listings.core.market.block import market_block
from etsy_listings.core.market.models import MarketResult, PhraseScore, ScoredListing
from etsy_listings.core.workspace.atomic import read_model
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

_ADOPTED_SUFFIX = "-imported"


class MarketSnapshot(BaseModel):
    """One listing's latest market research, as the top listings panel reads it back."""

    model_config = ConfigDict(frozen=True, use_attribute_docstrings=True)

    queries: tuple[str, ...]
    found: int
    scored: int
    searched_at: datetime
    listings: tuple[ScoredListing, ...]
    phrases: tuple[PhraseScore, ...]
    relaxed: bool
    empty: bool
    block: str
    """The market block the proposal was given; ``""`` for an empty result."""

    @classmethod
    def of(cls, result: MarketResult, *, searched_at: datetime) -> MarketSnapshot:
        return cls(
            queries=result.queries,
            found=result.found,
            scored=result.scored,
            searched_at=searched_at,
            listings=result.listings,
            phrases=result.phrases,
            relaxed=result.relaxed,
            empty=result.empty,
            block=market_block(result),
        )


def save(workspace: Workspace, name: str, snapshot: MarketSnapshot) -> None:
    updated_at = snapshot.searched_at.isoformat()
    payload_json = snapshot.model_dump_json()

    def persist(conn: sqlite3.Connection) -> None:
        conn.execute(
            "INSERT OR REPLACE INTO market_snapshots (listing_name, updated_at, payload_json) "
            "VALUES (?, ?, ?)",
            (name, updated_at, payload_json),
        )

    cache_db(workspace).write_with_recovery(persist)


def load(workspace: Workspace, name: str) -> MarketSnapshot | None:
    """``name``'s snapshot, or ``None`` when it has none or it is unreadable."""

    def query(conn: sqlite3.Connection) -> str | None:
        row = conn.execute(
            "SELECT payload_json FROM market_snapshots WHERE listing_name = ?",
            (name,),
        ).fetchone()
        return str(row[0]) if row is not None else None

    with contextlib.suppress(OSError, sqlite3.Error):
        raw = cache_db(workspace).read_with_recovery(query)
        if raw is None:
            return None
        with contextlib.suppress(ValidationError, ValueError):
            return MarketSnapshot.model_validate_json(raw)
    return None


def move(workspace: Workspace, old: str, new: str) -> None:
    """Rename ``old``'s snapshot row to ``new``, replacing any stale row at ``new``."""
    if old == new:
        return

    def persist(conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM market_snapshots WHERE listing_name = ?", (new,))
        conn.execute(
            "UPDATE market_snapshots SET listing_name = ? WHERE listing_name = ?",
            (new, old),
        )

    with contextlib.suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(persist)


def remove(workspace: Workspace, name: str) -> None:
    def persist(conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM market_snapshots WHERE listing_name = ?", (name,))

    with contextlib.suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(persist)


def adopt_files(workspace: Workspace) -> int:
    """Store the snapshots an app from before ``cache.db`` kept as files, and set their folder
    aside as ``snapshots-imported``. Unlike the other caches, nothing fetches these again until
    the seller asks for research. A listing researched since keeps its newer one."""
    folder = workspace.market_snapshots_dir()
    rows: list[tuple[str, str, str]] = []
    for path in sorted(folder.glob("*.json")):
        saved = read_model(path, MarketSnapshot, None)
        if saved is not None:
            rows.append((path.stem, saved.searched_at.isoformat(), saved.model_dump_json()))

    def persist(conn: sqlite3.Connection) -> int:
        before = conn.total_changes
        conn.executemany(
            "INSERT OR IGNORE INTO market_snapshots (listing_name, updated_at, payload_json) "
            "VALUES (?, ?, ?)",
            rows,
        )
        return conn.total_changes - before

    stored = cache_db(workspace).write_with_recovery(persist) if rows else 0
    if folder.is_dir():
        try:
            folder.replace(folder.with_name(folder.name + _ADOPTED_SUFFIX))
        except OSError as exc:
            _log.warning("%s: can't set it aside yet: %s", folder, exc)
    return stored
