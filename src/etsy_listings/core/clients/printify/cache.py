"""TTL cache wrapping any :class:`CatalogClient`, stored in `.cache/cache.db` (ADR-0078)."""

from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta
from typing import Any

from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.clients.printify.models import (
    Blueprint,
    PrintProvider,
    ShippingRates,
    VariantSet,
)
from etsy_listings.core.clients.printify.protocol import CatalogClient
from etsy_listings.core.workspace.sqlite import JsonTtlCache, WorkspaceDb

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


class CachedCatalogClient(CatalogClient):
    def __init__(
        self,
        inner: CatalogClient,
        db: WorkspaceDb,
        *,
        ttl: timedelta = DEFAULT_TTL,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._catalog = inner
        self._cache = JsonTtlCache(db, schema=CACHE_SCHEMA, ttl=ttl, clock=clock)

    def _read(self, cache_key: str) -> Any | None:
        def query(conn: sqlite3.Connection) -> tuple[float, str] | None:
            row = conn.execute(
                "SELECT fetched_at, payload_json FROM printify_catalog WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            return (float(row[0]), str(row[1])) if row is not None else None

        with suppress(OSError, sqlite3.Error):
            found = self._cache.db.read_with_recovery(query)
            if found is None or self._cache.age(found[0]) > self._cache.ttl_seconds:
                return None
            payload = self._cache.decode(found[1])
            return None if payload is None else payload.get("data")
        return None

    def _write(self, cache_key: str, data: Any) -> None:
        fetched_at = self._cache.now()
        payload_json = json.dumps({"schema": CACHE_SCHEMA, "data": data})

        def persist(conn: sqlite3.Connection) -> None:
            conn.execute(
                "INSERT OR REPLACE INTO printify_catalog (cache_key, fetched_at, payload_json) "
                "VALUES (?, ?, ?)",
                (cache_key, fetched_at, payload_json),
            )

        with suppress(OSError, sqlite3.Error):
            self._cache.db.write_with_recovery(persist)

    def _cached[T](self, cache_key: str, adapter: TypeAdapter[T], fetch: Callable[[], T]) -> T:
        cached = self._read(cache_key)
        if cached is not None:
            with suppress(ValidationError):
                return adapter.validate_python(cached)
        value = fetch()
        self._write(cache_key, adapter.dump_python(value, mode="json"))
        return value

    def blueprints(self) -> list[Blueprint]:
        return self._cached("blueprints", _BLUEPRINTS, self._catalog.blueprints)

    def print_providers(self, blueprint_id: int) -> list[PrintProvider]:
        return self._cached(
            f"blueprint:{blueprint_id}:providers",
            _PROVIDERS,
            lambda: self._catalog.print_providers(blueprint_id),
        )

    def all_print_providers(self) -> list[PrintProvider]:
        return self._cached("providers", _PROVIDERS, self._catalog.all_print_providers)

    def variants(self, blueprint_id: int, provider_id: int) -> VariantSet:
        return self._cached(
            f"variants:{blueprint_id}:{provider_id}",
            _VARIANTS,
            lambda: self._catalog.variants(blueprint_id, provider_id),
        )

    def shipping(self, blueprint_id: int, provider_id: int) -> ShippingRates:
        return self._cached(
            f"shipping:{blueprint_id}:{provider_id}",
            _SHIPPING,
            lambda: self._catalog.shipping(blueprint_id, provider_id),
        )
