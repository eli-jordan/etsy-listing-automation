"""The shape a custom listing's Etsy stages share: read the listing by its id, write
what changed, and say why."""

from __future__ import annotations

from abc import abstractmethod
from typing import override

from pydantic import BaseModel

from etsy_listings.core.engine.change import Change, Drift, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Stage, StageApplyResult
from etsy_listings.core.engine.stages import etsy_target


class EtsyWriteStage[D, A: BaseModel, L](Stage[D, A, L]):
    """``plan`` writes on the first run, then when ``changes`` finds an edit, then when
    ``drift`` finds Etsy no longer holding what was written."""

    local = False
    group: str | None = None
    writing: str
    """``plan``'s reason on the first run."""
    changed: str
    drifted: str
    to: str
    """What ``apply`` cannot do without a listing id, for the wiring error."""

    @abstractmethod
    def read(self, ctx: RunContext, listing_id: int) -> L: ...

    @abstractmethod
    def to_apply(self, desired: D) -> A:
        """The document ``apply`` writes and records."""

    @abstractmethod
    def changes(self, wanted: A, was: A) -> tuple[Change, ...]: ...

    @abstractmethod
    def drift(self, was: A, live: L | None) -> tuple[Drift, ...]: ...

    @abstractmethod
    def write(self, ctx: RunContext, desired: D, listing_id: int) -> None: ...

    def needs_first_write(self, wanted: A) -> bool:
        del wanted
        return True

    @override
    def read_live(
        self, ctx: RunContext, listing: str, lock: Lockfile, applied: A | None
    ) -> L | None:
        del listing, applied
        listing_id = etsy_target.etsy_listing_id(lock)
        return None if listing_id is None else self.read(ctx, listing_id)

    @override
    def plan(self, desired: D, applied: A | None, live: L | None) -> Verdict:
        wanted = self.to_apply(desired)
        if applied is None:
            return (
                Verdict.work(self.writing) if self.needs_first_write(wanted) else Verdict.no_work()
            )
        changes = self.changes(wanted, applied)
        if changes:
            return Verdict.work(self.changed, changes=changes)
        found = self.drift(applied, live)
        if found:
            return Verdict.work(self.drifted, drift=found)
        return Verdict.no_work()

    @override
    def apply(
        self, ctx: RunContext, desired: D, applied: A | None, live: L | None, lock: Lockfile
    ) -> StageApplyResult:
        del applied, live
        self.write(ctx, desired, etsy_target.require_etsy_listing_id(lock, to=self.to))
        return StageApplyResult(applied=self.to_apply(desired).model_dump(mode="json"))
