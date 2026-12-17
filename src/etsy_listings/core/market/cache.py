"""The 7-day market caches in `.cache/cache.db` (ADR-0076), wrapping any
:class:`~etsy_listings.core.clients.etsy.market.EtsyMarketClient`.

Research calls from several threads, so each SQLite write runs in ``BEGIN IMMEDIATE`` while
Etsy HTTP calls stay outside any transaction."""

from __future__ import annotations

import contextlib
import enum
import hashlib
import json
import sqlite3
import time
from collections.abc import Callable, Sequence
from datetime import timedelta
from typing import Any, Final, Literal

from pydantic import JsonValue, TypeAdapter, ValidationError

from etsy_listings.core.clients.etsy.market import EtsyMarketClient, search_params
from etsy_listings.core.clients.etsy.models import ALREADY_DECODED, MarketCandidate, MarketListing
from etsy_listings.core.workspace.sqlite import WorkspaceDb, cache_db
from etsy_listings.core.workspace.workspace import Workspace

DEFAULT_TTL = timedelta(days=7)

CACHE_SCHEMA = 1
"""Bumped whenever a cached shape changes, so an entry an older build wrote is
refetched rather than decoded into something wrong (the Printify cache's
rule)."""

_CANDIDATES = TypeAdapter(list[MarketCandidate])
_SQL_CHUNK = 500


class _Gone(enum.Enum):
    GONE = enum.auto()


_GONE: Final = _Gone.GONE

_StatsPart = Literal["listing", "reviews"]


class CachedEtsyMarketClient:
    def __init__(
        self,
        inner: EtsyMarketClient,
        *,
        db: WorkspaceDb,
        ttl: timedelta = DEFAULT_TTL,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._inner = inner
        self._db = db
        self._ttl_seconds = ttl.total_seconds()
        self._clock = clock

    @classmethod
    def in_workspace(
        cls,
        inner: EtsyMarketClient,
        workspace: Workspace,
        *,
        ttl: timedelta = DEFAULT_TTL,
        clock: Callable[[], float] = time.time,
    ) -> CachedEtsyMarketClient:
        return cls(inner, db=cache_db(workspace), ttl=ttl, clock=clock)

    def search_active(self, query: str, *, limit: int = 25) -> list[MarketCandidate]:
        params = search_params(query, limit=limit)
        query_key = _key(params)
        cached = self._read_search(query_key, params)
        if cached is not None:
            return cached
        found = self._inner.search_active(query, limit=limit)
        self._write_search(query_key, params, found)
        return found

    def listings_by_ids(self, ids: Sequence[int]) -> list[MarketListing]:
        """Each listing's batch fields, in the order asked, asking Etsy only
        about those with no live entry; one Etsy left out is cached as gone."""
        wanted = list(dict.fromkeys(ids))
        known = self._cached_listings(wanted)
        missing = [listing_id for listing_id in wanted if listing_id not in known]
        if missing:
            known |= self._fetch_listings(missing)
        return [
            listing
            for listing_id in ids
            if isinstance(listing := known.get(listing_id), MarketListing)
        ]

    def review_count(self, listing_id: int) -> int:
        entry = self._read_stats_part(listing_id, "reviews")
        if entry is not None and self._entry_live(entry):
            data = entry.get("data")
            if isinstance(data, int) and not isinstance(data, bool):
                return data
        count = self._inner.review_count(listing_id)
        now = self._clock()
        self._write_stats_updates([(listing_id, "reviews", {"fetched_at": now, "data": count})])
        return count

    def _read_search(
        self, query_key: str, params: dict[str, str | int]
    ) -> list[MarketCandidate] | None:
        def query(conn: sqlite3.Connection) -> tuple[float, str] | None:
            row = conn.execute(
                "SELECT fetched_at, payload_json FROM market_search WHERE query_key = ?",
                (query_key,),
            ).fetchone()
            return (float(row[0]), str(row[1])) if row is not None else None

        with contextlib.suppress(OSError, sqlite3.Error):
            found = self._db.read_with_recovery(query)
            if found is None or not self._is_live(found[0]):
                return None
            payload = _parse_payload(found[1])
            if payload is None or payload.get("params") != params:
                return None
            with contextlib.suppress(ValidationError):
                return _CANDIDATES.validate_python(payload.get("data"), context=ALREADY_DECODED)
        return None

    def _write_search(
        self, query_key: str, params: dict[str, str | int], found: list[MarketCandidate]
    ) -> None:
        fetched_at = self._clock()
        payload_json = json.dumps(
            {
                "schema": CACHE_SCHEMA,
                "params": params,
                "data": _CANDIDATES.dump_python(found, mode="json"),
            }
        )

        def persist(conn: sqlite3.Connection) -> None:
            conn.execute(
                "INSERT OR REPLACE INTO market_search (query_key, fetched_at, payload_json) "
                "VALUES (?, ?, ?)",
                (query_key, fetched_at, payload_json),
            )

        with contextlib.suppress(OSError, sqlite3.Error):
            self._db.write_with_recovery(persist)

    def _cached_listings(self, wanted: list[int]) -> dict[int, MarketListing | _Gone]:
        if not wanted:
            return {}
        rows = self._read_stats_rows(wanted)
        known: dict[int, MarketListing | _Gone] = {}
        for listing_id, payload in rows.items():
            entry = payload.get("listing")
            if isinstance(entry, dict) and self._entry_live(entry):
                with contextlib.suppress(ValidationError):
                    known[listing_id] = _decoded_listing(entry.get("data"))
        return known

    def _fetch_listings(self, missing: list[int]) -> dict[int, MarketListing | _Gone]:
        fetched = {listing.listing_id: listing for listing in self._inner.listings_by_ids(missing)}
        now = self._clock()
        known: dict[int, MarketListing | _Gone] = {}
        updates: list[tuple[int, _StatsPart, dict[str, Any]]] = []
        for listing_id in missing:
            listing = fetched.get(listing_id)
            data = None if listing is None else listing.model_dump(mode="json")
            updates.append((listing_id, "listing", {"fetched_at": now, "data": data}))
            known[listing_id] = _GONE if listing is None else listing
        self._write_stats_updates(updates)
        return known

    def _read_stats_rows(self, listing_ids: list[int]) -> dict[int, dict[str, Any]]:
        def query(conn: sqlite3.Connection) -> dict[int, dict[str, Any]]:
            found: dict[int, dict[str, Any]] = {}
            for offset in range(0, len(listing_ids), _SQL_CHUNK):
                found |= _query_stats_chunk(conn, listing_ids[offset : offset + _SQL_CHUNK])
            return found

        with contextlib.suppress(OSError, sqlite3.Error):
            return self._db.read_with_recovery(query)
        return {}

    def _read_stats_part(self, listing_id: int, part: _StatsPart) -> dict[str, Any] | None:
        payload = self._read_stats_rows([listing_id]).get(listing_id)
        if payload is None:
            return None
        entry = payload.get(part)
        return entry if isinstance(entry, dict) else None

    def _write_stats_updates(self, updates: list[tuple[int, _StatsPart, dict[str, Any]]]) -> None:
        now = self._clock()

        def persist(conn: sqlite3.Connection) -> None:
            for listing_id, part, value in updates:
                row = conn.execute(
                    "SELECT payload_json FROM market_stats WHERE listing_id = ?",
                    (listing_id,),
                ).fetchone()
                entry = (_parse_payload(str(row[0])) or {}) if row is not None else {}
                entry.update({"schema": CACHE_SCHEMA, part: value})
                conn.execute(
                    "INSERT OR REPLACE INTO market_stats (listing_id, fetched_at, payload_json) "
                    "VALUES (?, ?, ?)",
                    (listing_id, now, json.dumps(entry)),
                )

        with contextlib.suppress(OSError, sqlite3.Error):
            self._db.write_with_recovery(persist)

    def _is_live(self, fetched_at: float) -> bool:
        return self._clock() - fetched_at < self._ttl_seconds

    def _entry_live(self, entry: dict[str, Any]) -> bool:
        fetched_at = entry.get("fetched_at")
        return isinstance(fetched_at, int | float) and self._is_live(fetched_at)


def _query_stats_chunk(conn: sqlite3.Connection, chunk: list[int]) -> dict[int, dict[str, Any]]:
    placeholders = ",".join("?" for _ in chunk)
    rows = conn.execute(
        f"SELECT listing_id, payload_json FROM market_stats WHERE listing_id IN ({placeholders})",
        chunk,
    ).fetchall()
    found: dict[int, dict[str, Any]] = {}
    for row_id, raw in rows:
        parsed = _parse_payload(str(raw))
        if parsed is not None:
            found[int(row_id)] = parsed
    return found


def _decoded_listing(data: JsonValue) -> MarketListing | _Gone:
    if data is None:
        return _GONE
    return MarketListing.model_validate(data, context=ALREADY_DECODED)


def _key(params: dict[str, str | int]) -> str:
    """The cache key for one search: a digest of every parameter sent."""
    canonical = json.dumps(params, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]


def _parse_payload(raw: str) -> dict[str, Any] | None:
    """The decoded JSON payload, or ``None`` for invalid JSON or an older schema."""
    try:
        payload = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(payload, dict) or payload.get("schema") != CACHE_SCHEMA:
        return None
    return payload
