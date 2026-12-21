"""The month's Kittl AI scenes (technical design, *The scene budget*; spec, *What a pin looks
like*): ``KV_PINTEREST_SCENES`` in ``kv_state``, ``{month, used}``, one used by each AI scene
``pin add`` or ``pin replace`` accepts. A new month starts the count again, on the PC's clock
as the build's prepare time is. A remake on its way holds one back, so the seller can't ask
for more scenes than are left. When none are left, AI-scene slots get app-made pins (plan,
P2): there is no Kie fallback."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.sqlite import KV_PINTEREST_SCENES
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace


class SceneUse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    month: str
    """``2026-12``."""
    used: int = 0


_STORE = KvStore(KV_PINTEREST_SCENES, SceneUse, warn="counting from 0 this month")


@dataclass(frozen=True)
class SceneBudget:
    month: str
    budget: int
    used: int
    remaking: int
    """Remakes asked for whose scenes haven't arrived."""
    resets_on: date

    @property
    def left(self) -> int:
        return max(0, self.budget - self.used - self.remaking)


def month_of(now: datetime) -> str:
    return now.astimezone().strftime("%Y-%m")


def _next_month(now: datetime) -> date:
    today = now.astimezone().date()
    return date(today.year + today.month // 12, today.month % 12 + 1, 1)


def scenes_used(workspace: Workspace, *, now: datetime) -> int:
    found = _STORE.read_or_none(workspace)
    return found.used if found is not None and found.month == month_of(now) else 0


def scene_budget(workspace: Workspace, budget: int, *, now: datetime) -> SceneBudget:
    """``budget`` is ``pinterest.yaml``'s ``scenes.monthly_budget``."""
    return SceneBudget(
        month=month_of(now),
        budget=budget,
        used=scenes_used(workspace, now=now),
        remaking=len(PinterestStore(workspace).remaking()),
        resets_on=_next_month(now),
    )


def use_scene(workspace: Workspace, *, now: datetime) -> int:
    """Counts one scene this month and answers how many are used."""
    month = month_of(now)

    def counted(found: SceneUse) -> SceneUse:
        used = found.used if found.month == month else 0
        return SceneUse(month=month, used=used + 1)

    return _STORE.update(workspace, lambda: SceneUse(month=month), counted, updated_at=now).used
