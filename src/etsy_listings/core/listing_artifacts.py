from __future__ import annotations

import sqlite3
from collections.abc import Callable
from contextlib import suppress
from pathlib import Path

from etsy_listings.core.ai import ProposalStore
from etsy_listings.core.market import snapshot as market_snapshot
from etsy_listings.core.workspace.listing_documents import (
    ListingDocuments,
    ListingMissingError,
    ListingNameTakenError,
)
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace


def move_listing(workspace: Workspace, old: str, new: str) -> None:
    """Move listing ``old``, whole, to ``new``: the directory, its caches and its proposal.
    Caches already at ``new`` belong to no listing, so they are replaced. The lockfile's
    ``outputs`` keys keep the old path: nothing reads them, the next apply rewrites them, and
    only the lockfile merges a lockfile.

    Raises :class:`ListingMissingError`, also after waiting for the lock, and
    :class:`ListingNameTakenError` when ``new`` is not free."""
    documents = ListingDocuments(workspace)
    with documents.lock(old, new):
        if not documents.exists(old):
            raise ListingMissingError(old)
        if not documents.is_free(new):
            raise ListingNameTakenError(new)
        for path_of in _KEYED_PATHS:
            source, target = path_of(workspace, old), path_of(workspace, new)
            if not source.exists():
                continue
            if target.is_dir():
                remove_tree(target)
            source.replace(target)
        market_snapshot.move(workspace, old, new)
        ProposalStore(workspace).move(old, new)
        _remove_listing_index(workspace, old, new)


def remove_listing(workspace: Workspace, name: str) -> None:
    with ListingDocuments(workspace).lock(name):
        for path_of in _KEYED_PATHS:
            path = path_of(workspace, name)
            if path.is_dir():
                remove_tree(path)
        market_snapshot.remove(workspace, name)
        ProposalStore(workspace).remove(name)
        _remove_listing_index(workspace, name)


def _remove_listing_index(workspace: Workspace, *names: str) -> None:
    if not names or not workspace.cache_db_file().is_file():
        return

    def persist(conn: sqlite3.Connection) -> None:
        conn.executemany(
            "DELETE FROM listing_index WHERE listing_name = ?",
            [(name,) for name in names],
        )

    with suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(persist)


def discard_research(workspace: Workspace, name: str) -> None:
    with ListingDocuments(workspace).lock(name):
        market_snapshot.remove(workspace, name)
        ProposalStore(workspace).remove(name)


_KEYED_PATHS: tuple[Callable[[Workspace, str], Path], ...] = (
    Workspace.listing_dir,
    Workspace.renders_dir,
    Workspace.preview_dir,
    Workspace.layer_renders_dir,
    Workspace.layer_previews_dir,
)
"""The listing's own directories. Market snapshots live in ``cache.db`` and proposals in
``state.db`` via :class:`ProposalStore`, which move and delete them by listing name."""
