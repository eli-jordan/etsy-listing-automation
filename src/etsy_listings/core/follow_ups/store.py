"""Follow-ups on disk: one snapshot per Etsy receipt, written atomically under the receipt's
lock (``locks.hold``), which is per process; the UI server is the only writer (ADR-0065)."""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from pydantic import ValidationError

from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.follow_ups.model import SCHEMA, FollowUp
from etsy_listings.core.workspace import locks
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)


class FollowUpNotFoundError(MissingError):
    def __init__(self, receipt: int) -> None:
        super().__init__(f"no follow-up for order {receipt}")
        self.receipt = receipt


class UnreadableFollowUpError(RefusedError):
    def __init__(self, receipt: int) -> None:
        super().__init__(
            f"follow-ups/{receipt}.json doesn't read as schema {SCHEMA}, so it is left as it is; "
            "an older workspace needs `etsy-listings migrate conversations`"
        )


@dataclass(frozen=True)
class FollowUpStore:
    workspace: Workspace

    @contextmanager
    def lock(self, receipt: int) -> Iterator[None]:
        """Re-entrant, so an update holding it can save."""
        with locks.hold(self.workspace, "follow-up", str(receipt)):
            yield

    def receipts(self) -> list[int]:
        parent = self.workspace.follow_ups_dir()
        if not parent.is_dir():
            return []
        return sorted(
            int(p.stem) for p in parent.glob("*.json") if p.is_file() and p.stem.isdigit()
        )

    def all(self) -> list[FollowUp]:
        return [found for receipt in self.receipts() if (found := self.load(receipt))]

    def load(self, receipt: int) -> FollowUp | None:
        """``None`` for no snapshot, and for one that doesn't read, which is logged."""
        try:
            data = read_bytes_retrying(self.workspace.follow_up_file(receipt))
            found = FollowUp.model_validate_json(data)
        except FileNotFoundError:
            return None
        except (OSError, ValidationError) as exc:
            _log.warning("follow-up %s doesn't read: %s", receipt, exc)
            return None
        if found.schema_version != SCHEMA:
            _log.warning("follow-up %s isn't schema %s", receipt, SCHEMA)
            return None
        return found

    def require(self, receipt: int) -> FollowUp:
        found = self.load(receipt)
        if found is None:
            raise FollowUpNotFoundError(receipt)
        return found

    def save(self, follow_up: FollowUp) -> None:
        with self.lock(follow_up.receipt):
            self._save_locked(follow_up)

    def update(self, receipt: int, change: Callable[[FollowUp], FollowUp]) -> FollowUp:
        with self.lock(receipt):
            after = change(self.require(receipt))
            self._save_locked(after)
            return after

    def upsert(
        self, receipt: int, create: Callable[[], FollowUp], change: Callable[[FollowUp], FollowUp]
    ) -> FollowUp:
        """``change`` applied to the snapshot, or to ``create()`` when there is none; written only
        when it differs, so a sync that learns nothing new writes nothing. A snapshot that is
        there but doesn't read is refused, never written over."""
        with self.lock(receipt):
            before = self.load(receipt)
            if before is None and self.workspace.follow_up_file(receipt).exists():
                raise UnreadableFollowUpError(receipt)
            after = change(before if before is not None else create())
            if after != before:
                self._save_locked(after)
            return after

    def _save_locked(self, follow_up: FollowUp) -> None:
        write_json_atomic(
            self.workspace.follow_up_file(follow_up.receipt),
            follow_up.model_dump(mode="json", by_alias=True),
        )
