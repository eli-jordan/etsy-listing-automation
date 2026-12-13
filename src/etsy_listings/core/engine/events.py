"""The closed event vocabulary the engine emits: domain values that adapters render
or serialise."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from etsy_listings.core.engine.change import Plan, StagePlan
from etsy_listings.core.engine.context import Swatch
from etsy_listings.core.errors import UserFacingError


@dataclass(frozen=True)
class EngineStageChecking:
    listing: str
    stage: str


@dataclass(frozen=True)
class EngineStagePlanned:
    listing: str
    stage_plan: StagePlan


@dataclass(frozen=True)
class EngineListingPlanned:
    listing: str
    plan: Plan


@dataclass(frozen=True)
class EngineListingFailed:
    listing: str
    error: UserFacingError


@dataclass(frozen=True)
class EnginePreviewRendered:
    listing: str
    template: str
    colour: str | None
    entries: tuple[str, ...] = ()
    """The gallery entries whose preview this is."""
    layers: bool = False
    """The entries' layers drawn over the scene, not the bare scene."""


@dataclass(frozen=True)
class EngineStageApplying:
    listing: str
    stage: str


@dataclass(frozen=True)
class EngineProgress:
    listing: str
    stage: str
    message: str
    swatches: tuple[Swatch, ...] = ()


@dataclass(frozen=True)
class EngineStageApplied:
    listing: str
    stage: str


@dataclass(frozen=True)
class EngineStageFailed:
    listing: str
    stage: str
    message: str


EngineRunEvent = (
    EngineStageChecking
    | EngineStagePlanned
    | EngineListingPlanned
    | EngineListingFailed
    | EnginePreviewRendered
    | EngineStageApplying
    | EngineProgress
    | EngineStageApplied
    | EngineStageFailed
)
EngineEventSink = Callable[[EngineRunEvent], None]


def ignore_engine_event(event: EngineRunEvent) -> None:
    del event


def never_stop() -> bool:
    return False


@dataclass(frozen=True)
class RunHooks:
    """``should_stop`` is asked between listings, and between stages while
    applying."""

    on_event: EngineEventSink = ignore_engine_event
    should_stop: Callable[[], bool] = never_stop
