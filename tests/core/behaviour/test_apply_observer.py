"""ADR-0041: the engine reports one typed event stream around stage application."""

from __future__ import annotations

import contextlib
from pathlib import Path

import pytest

from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.events import (
    EngineProgress,
    EngineRunEvent,
    EngineStageApplied,
    EngineStageApplying,
    EngineStageFailed,
    RunHooks,
)
from etsy_listings.core.engine.run import apply_listings
from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.errors import INTERNAL_ERROR_MESSAGE, UserFacingError

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock
from tests.support.stages import ScriptedStage, planned_run


def test_stage_events_and_progress_are_one_ordered_stream(workspace_root: Path) -> None:
    events: list[EngineRunEvent] = []

    execute(
        a_context(workspace_root),
        planned_run(ScriptedStage("render"), ScriptedStage("printify_product")),
        a_lock(),
        hooks=RunHooks(on_event=events.append),
    )

    assert [
        (type(event), event.listing, event.stage)
        for event in events
        if isinstance(event, EngineStageApplying | EngineStageApplied)
    ] == [
        (EngineStageApplying, LISTING, "render"),
        (EngineStageApplied, LISTING, "render"),
        (EngineStageApplying, LISTING, "printify_product"),
        (EngineStageApplied, LISTING, "printify_product"),
    ]
    assert [
        (event.stage, event.message) for event in events if isinstance(event, EngineProgress)
    ] == [
        ("render", "applying render"),
        ("printify_product", "applying printify_product"),
    ]


def test_stage_failed_carries_a_safe_message_before_reraising(workspace_root: Path) -> None:
    events: list[EngineRunEvent] = []

    with contextlib.suppress(UserFacingError):
        execute(
            a_context(workspace_root),
            planned_run(ScriptedStage("render"), ScriptedStage("etsy_listing", fails=True)),
            a_lock(),
            hooks=RunHooks(on_event=events.append),
        )

    assert [event.stage for event in events if isinstance(event, EngineStageApplied)] == ["render"]
    assert [
        (event.stage, event.message) for event in events if isinstance(event, EngineStageFailed)
    ] == [("etsy_listing", "etsy_listing refused")]


def test_a_bare_defect_is_masked_on_the_event_stream(workspace_root: Path) -> None:
    events: list[EngineRunEvent] = []

    with pytest.raises(RuntimeError, match="internal-db-host") as excinfo:
        execute(
            a_context(workspace_root),
            planned_run(ScriptedStage("etsy_listing", defect=True)),
            a_lock(),
            hooks=RunHooks(on_event=events.append),
        )

    failed = [event for event in events if isinstance(event, EngineStageFailed)]
    assert [(event.stage, event.message) for event in failed] == [
        ("etsy_listing", INTERNAL_ERROR_MESSAGE)
    ]
    assert "internal-db-host" not in failed[0].message
    assert "internal-db-host" in str(excinfo.value)


def test_a_stage_that_never_runs_emits_no_apply_event(workspace_root: Path) -> None:
    planned = planned_run(ScriptedStage("render"), idle=True)
    events: list[EngineRunEvent] = []

    execute(a_context(workspace_root), planned, a_lock(), hooks=RunHooks(on_event=events.append))

    assert events == []


def test_execute_without_an_event_sink_still_runs(workspace_root: Path) -> None:
    result = execute(a_context(workspace_root), planned_run(ScriptedStage("render")), a_lock())

    assert result.stages_completed == ["render"]


def test_apply_listings_threads_the_event_sink_into_execute(workspace_root: Path) -> None:
    events: list[EngineRunEvent] = []
    apply_listings(
        a_context(workspace_root),
        [LISTING],
        [RenderStage()],
        hooks=RunHooks(on_event=events.append),
    )

    assert [event.stage for event in events if isinstance(event, EngineStageApplying)] == ["render"]
