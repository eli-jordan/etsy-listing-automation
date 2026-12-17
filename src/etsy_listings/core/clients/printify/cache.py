"""TTL cache wrapping any :class:`CatalogClient`, stored in `.cache/cache.db` (ADR-0076)."""

from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.clients.printify.models import (
    Blueprint,
    PrintProvider,
    ShippingRates,
    VariantSet,
)
from etsy_listings.core.clients.printify.protocol import CatalogClient
from etsy_listings.core.workspace.sqlite import WorkspaceDb, cache_db

if TYPE_CHECKING:
    from etsy_listings.core.workspace.workspace import Workspace

DEFAULT_TTL = timedelta(days=1)

CACHE_SCHEMA = 2
"""Bump whenever a cached model's shape changes, so entries written by an
older build are ignored rather than decoded into something wrong."""


_BLUEPRINTS = TypeAdapter(list[Blueprint])
_PROVIDERS = TypeAdapter(list[PrintProvider])
_VARIANTS = TypeAdapter(VariantSet)
_SHIPPING = TypeAdapter(ShippingRates)
"""One adapter per cached shape, built once at import: constructing a
``TypeAdapter`` compiles a validator, and doing that per cache hit would cost
more than the read it is wrapping."""


def _parse_payload(raw: str) -> Any | None:
    try:
        payload = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(payload, dict) or payload.get("schema") != CACHE_SCHEMA:
        return None
    return payload.get("data")


class CachedCatalogClient(CatalogClient):
    def __init__(
        self,
        inner: CatalogClient,
        db: WorkspaceDb,
        *,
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
        inner: CatalogClient,
        workspace: Workspace,
        *,
        ttl: timedelta = DEFAULT_TTL,
        clock: Callable[[], float] = time.time,
    ) -> CachedCatalogClient:
        return cls(inner, cache_db(workspace), ttl=ttl, clock=clock)

    def _read(self, cache_key: str) -> Any | None:
        def query(conn: sqlite3.Connection) -> tuple[float, str] | None:
            row = conn.execute(
                "SELECT fetched_at, payload_json FROM printify_catalog WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            if row is None:
                return None
            return (float(row[0]), str(row[1]))

        with suppress(OSError, sqlite3.Error):
            found = self._db.read_with_recovery(query)
            if found is None:
                return None
            fetched_at, payload_json = found
            if self._clock() - fetched_at > self._ttl_seconds:
                return None
            return _parse_payload(payload_json)
        return None

    def _write(self, cache_key: str, data: Any) -> None:
        fetched_at = self._clock()
        payload_json = json.dumps({"schema": CACHE_SCHEMA, "data": data})

        def persist(conn: sqlite3.Connection) -> None:
            conn.execute(
                "INSERT OR REPLACE INTO printify_catalog (cache_key, fetched_at, payload_json) "
                "VALUES (?, ?, ?)",
                (cache_key, fetched_at, payload_json),
            )

        with suppress(OSError, sqlite3.Error):
            self._db.write_with_recovery(persist)

    def _cached[T](self, cache_key: str, adapter: TypeAdapter[T], fetch: Callable[[], T]) -> T:
        cached = self._read(cache_key)
        if cached is not None:
            with suppress(ValidationError):
                return adapter.validate_python(cached)
        value = fetch()
        self._write(cache_key, adapter.dump_python(value, mode="json"))
        return value

    def blueprints(self) -> list[Blueprint]:
        return self._cached("blueprints", _BLUEPRINTS, self._inner.blueprints)

    def print_providers(self, blueprint_id: int) -> list[PrintProvider]:
        return self._cached(
            f"blueprint:{blueprint_id}:providers",
            _PROVIDERS,
            lambda: self._inner.print_providers(blueprint_id),
        )

    def all_print_providers(self) -> list[PrintProvider]:
        return self._cached("providers", _PROVIDERS, self._inner.all_print_providers)

    def variants(self, blueprint_id: int, provider_id: int) -> VariantSet:
        return self._cached(
            f"variants:{blueprint_id}:{provider_id}",
            _VARIANTS,
            lambda: self._inner.variants(blueprint_id, provider_id),
        )

    def shipping(self, blueprint_id: int, provider_id: int) -> ShippingRates:
        return self._cached(
            f"shipping:{blueprint_id}:{provider_id}",
            _SHIPPING,
            lambda: self._inner.shipping(blueprint_id, provider_id),
        )
