"""Typed Pydantic model persistence over ``state.db``'s ``kv_state`` table (ADR-0078)."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime

from pydantic import BaseModel, ValidationError

from etsy_listings.core.workspace.sqlite import kv_get, kv_set, state_db
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)


class KvStore[M: BaseModel]:
    """Read, write and atomically update one Pydantic record in ``kv_state``."""

    def __init__(self, key: str, model: type[M], *, warn: str = "") -> None:
        self.key = key
        self._model = model
        self._warn = warn

    def read(self, workspace: Workspace, default: M) -> M:
        found = self.read_or_none(workspace)
        return default if found is None else found

    def read_or_none(self, workspace: Workspace) -> M | None:
        with state_db(workspace).read() as conn:
            raw = kv_get(conn, self.key)
        return self._decode(raw)

    def write(self, workspace: Workspace, record: M, *, updated_at: datetime | None = None) -> None:
        stamp = None if updated_at is None else updated_at.isoformat()
        with state_db(workspace).write() as conn:
            kv_set(conn, self.key, record.model_dump_json(), updated_at=stamp)

    def update(
        self,
        workspace: Workspace,
        default: Callable[[], M],
        transform: Callable[[M], M],
        *,
        updated_at: datetime | None = None,
    ) -> M:
        """Read, transform and persist under one ``BEGIN IMMEDIATE`` write transaction."""
        stamp = None if updated_at is None else updated_at.isoformat()
        with state_db(workspace).write() as conn:
            decoded = self._decode(kv_get(conn, self.key))
            updated = transform(default() if decoded is None else decoded)
            kv_set(conn, self.key, updated.model_dump_json(), updated_at=stamp)
        return updated

    def _decode(self, raw: str | None) -> M | None:
        if raw is None:
            return None
        try:
            return self._model.model_validate_json(raw)
        except ValidationError as exc:
            suffix = f"; {self._warn}" if self._warn else ""
            _log.warning("kv_state[%r] is unreadable%s: %s", self.key, suffix, exc)
            return None
