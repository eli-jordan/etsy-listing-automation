"""The render stage's preview questions, answered in one place."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import PlannedRun
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages.render import (
    LayerWork,
    RenderApplied,
    RenderLayerSnapshot,
    RenderSceneSnapshot,
    RenderSnapshot,
    RenderStage,
    SceneWork,
    preview_path,
)


def _never_stop() -> bool:
    return False


def needs_preview(planned: PlannedRun) -> bool:
    render_state = next((s for s in planned.states if s.stage.name == RenderStage.name), None)
    if render_state is None or isinstance(render_state.desired, Blocked):
        return False
    snapshot = render_state.stage_plan.snapshot
    if not isinstance(snapshot, RenderSnapshot):
        return False
    items: tuple[RenderSceneSnapshot | RenderLayerSnapshot, ...] = (
        *snapshot.scenes,
        *snapshot.layers,
    )
    return any(item.state in ("stale", "missing") and not item.preview for item in items)


def render_pending(
    ctx: RunContext,
    planned: PlannedRun,
    *,
    should_stop: Callable[[], bool] = _never_stop,
    on_ready: Callable[[SceneWork | LayerWork], None] | None = None,
) -> tuple[SceneWork, ...]:
    render_state = next((s for s in planned.states if s.stage.name == RenderStage.name), None)
    if render_state is None or isinstance(render_state.desired, Blocked):
        return ()
    if not isinstance(render_state.stage, RenderStage):
        return ()
    return render_state.stage.preview(
        ctx,
        render_state.desired,
        render_state.live,
        should_stop=should_stop,
        on_ready=on_ready,
    )


@dataclass(frozen=True)
class PreviewLookup:
    path: Path | None = None
    miss: Literal["blocked", "no_scene", "missing_file"] | None = None


def lookup_preview(
    ctx: RunContext, listing: str, template: str, colour: str | None
) -> PreviewLookup:
    """``template`` and ``colour`` come from a URL: they only select one of
    the plan's own scenes, never build a path."""
    lock = Lockfile.read(ctx.workspace.lock_file(listing))
    applied = lock.parse_applied_for("render", RenderApplied) if lock is not None else None
    desired = RenderStage().desired(ctx, listing, applied)
    if isinstance(desired, Blocked):
        return PreviewLookup(miss="blocked")
    work = next((w for w in desired.works if w.template == template and w.colour == colour), None)
    if work is None:
        return PreviewLookup(miss="no_scene")
    path = preview_path(ctx.workspace, desired, work)
    if not path.is_file():
        return PreviewLookup(path=path, miss="missing_file")
    return PreviewLookup(path=path)
