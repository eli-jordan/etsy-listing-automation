"""What the deploy pages read off a run view: each listing's group, status and waiting
previews, and the run's stage, counts, stage progress, result and remaining work."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, Field

from etsy_listings.core.application.deploy.events import (
    TERMINAL_PHASES,
    PlanDTO,
    RenderStagePlanDTO,
    StagePlanDTO,
)
from etsy_listings.core.engine.stages.render import RenderSceneSnapshot
from etsy_listings.core.wire import WIRE

if TYPE_CHECKING:
    from etsy_listings.core.application.deploy.run_view import (
        ListingRunView,
        RunView,
        StageRuntime,
    )

ListingGroup = Literal["add", "change", "remove", "attention"]
RunStage = Literal["planning", "applying", "applied", "review"]
StageState = Literal["queued", "running", "done", "failed"]

_PLANNING_PHASES = frozenset({"queued", "planning", "planned", "previewing"})
_RESULT_PHASES = frozenset({"applied", "failed", "stale", "cancelled"})


class GroupCounts(BaseModel):
    model_config = WIRE
    add: int = 0
    edit: int = 0
    remove: int = 0


class PreviewCounts(BaseModel):
    model_config = WIRE
    required: int = 0
    """Scenes the reviewed plans re-render that had no preview when planned."""
    ready: int = 0


class StageOverview(BaseModel):
    """One stage across the reviewed listings."""

    model_config = WIRE
    stage: str
    total: int
    """Reviewed listings this stage will run for."""
    completed: int
    state: StageState
    running_listing: str | None = None
    attention_listing: str | None = None
    """The first listing this stage failed or went stale for, while none is running."""


class RunResult(BaseModel):
    model_config = WIRE
    succeeded: int = 0
    failed: int = 0
    stale: int = 0
    blocked: int = 0
    partial: bool = False
    """A finished apply that changed some listings and failed or went stale on others."""


class Work(BaseModel):
    model_config = WIRE
    listings: int = 0
    """Reviewed listings an apply would change."""
    nothing_to_do: bool = False
    """A finished review that planned no change and no failure."""


class RunOverview(BaseModel):
    model_config = WIRE
    stage: RunStage = "planning"
    finished: bool = False
    """The run will send no more events."""
    counts: GroupCounts = Field(default_factory=GroupCounts)
    previews: PreviewCounts = Field(default_factory=PreviewCounts)
    stages: tuple[StageOverview, ...] = ()
    result: RunResult = Field(default_factory=RunResult)
    work: Work = Field(default_factory=Work)
    work_publishing: Work = Field(default_factory=Work)
    """``work`` for an apply that also publishes the listings going live."""
    going_live: tuple[str, ...] = ()
    """Reviewed listings an apply that publishes would make live."""


def _will_run(stage: StagePlanDTO) -> bool:
    return stage.outcome.type == "work"


def _is_blocked(stage: StagePlanDTO) -> bool:
    return stage.outcome.type == "blocked"


def _only_blocked(plan: PlanDTO) -> bool:
    stages = plan.stage_plans
    return not any(_will_run(s) for s in stages) and any(_is_blocked(s) for s in stages)


def _is_clean(plan: PlanDTO) -> bool:
    return not any(_will_run(s) or _is_blocked(s) for s in plan.stage_plans)


def shown_plan(view: ListingRunView) -> PlanDTO | None:
    """The plan a listing's row shows: its latest, or the reviewed one until it re-plans."""
    return view.plan if view.plan is not None else view.reviewed_plan


def listing_group(view: ListingRunView) -> ListingGroup:
    plan = shown_plan(view)
    if plan is None or view.plan_failure is not None or _only_blocked(plan):
        return "attention"
    if any(stage.stage == "retract" for stage in plan.stage_plans):
        return "remove"
    return "add" if plan.etsy_listing_id is None else "change"


def _runtime_kind(view: ListingRunView, stage: str) -> str | None:
    runtime = view.stage_runtime.get(stage)
    return runtime.kind if runtime is not None else None


def _progress_status(view: ListingRunView, runnable: Sequence[str]) -> str:
    kinds = [_runtime_kind(view, stage) for stage in runnable]
    done = kinds.count("applied")
    if "failed" in kinds:
        return "Failed"
    if "applying" in kinds:
        return "Running"
    if done == len(runnable):
        return "Done"
    if done > 0:
        return f"{done}/{len(runnable)}"
    return f"{len(runnable)} stage{'' if len(runnable) == 1 else 's'}"


def listing_status(view: ListingRunView) -> str:
    plan = shown_plan(view)
    if view.stale:
        return "Stale"
    if view.failure_message is not None:
        return "Failed"
    if view.plan_failure is not None:
        return view.plan_failure
    if plan is None:
        return "Needs attention"
    runnable = [stage.stage for stage in plan.stage_plans if _will_run(stage)]
    if runnable:
        return _progress_status(view, runnable)
    return "Blocked" if any(_is_blocked(s) for s in plan.stage_plans) else "No changes"


def _required_previews(view: ListingRunView) -> list[RenderSceneSnapshot]:
    plan = shown_plan(view)
    renders = [s for s in plan.stage_plans if isinstance(s, RenderStagePlanDTO)] if plan else []
    snapshot = renders[0].snapshot if renders else None
    if snapshot is None:
        return []
    return [scene for scene in snapshot.scenes if scene.state != "cached" and not scene.preview]


def _waiting(view: ListingRunView) -> list[RenderSceneSnapshot]:
    """By the row's scene key: an overlay's row shares its scene's template and colour, and
    its preview is drawn after the scene's."""
    return [
        scene for scene in _required_previews(view) if scene.scene not in view.previews_rendered
    ]


def previews_waiting(view: ListingRunView) -> tuple[str, ...]:
    """``template|colour`` of each scene the shown plan re-renders with no preview yet."""
    return tuple(dict.fromkeys(f"{s.template}|{s.colour or ''}" for s in _waiting(view)))


def _stage(view: RunView) -> RunStage:
    if not view.apply_started:
        return "planning" if view.phase in _PLANNING_PHASES else "review"
    return "applied" if view.phase in TERMINAL_PHASES else "applying"


def _counts(reviewed: Iterable[ListingRunView]) -> GroupCounts:
    groups = [listing_group(view) for view in reviewed]
    return GroupCounts(
        add=groups.count("add"), edit=groups.count("change"), remove=groups.count("remove")
    )


def _previews(reviewed: list[ListingRunView]) -> PreviewCounts:
    required = sum(len(_required_previews(view)) for view in reviewed)
    return PreviewCounts(
        required=required, ready=required - sum(len(_waiting(view)) for view in reviewed)
    )


def _stage_order(plans: Iterable[PlanDTO]) -> list[str]:
    order: list[str] = list(
        dict.fromkeys(stage.stage for plan in plans for stage in plan.stage_plans)
    )
    if "retract" in order:
        order.remove("retract")
        order.append("retract")
    return order


def _runs(view: ListingRunView, stage: str) -> bool:
    plan = shown_plan(view)
    planned = next((s for s in plan.stage_plans if s.stage == stage), None) if plan else None
    return planned is not None and _will_run(planned)


def _needs_attention(view: ListingRunView, stage: str) -> bool:
    return _runtime_kind(view, stage) == "failed" or (view.stale and _runs(view, stage))


def _state(kinds: list[str | None], total: int) -> StageState:
    if "failed" in kinds:
        return "failed"
    if "applying" in kinds:
        return "running"
    return "done" if total > 0 and kinds.count("applied") == total else "queued"


def _stage_overview(stage: str, reviewed: Mapping[str, ListingRunView]) -> StageOverview:
    kinds = [_runtime_kind(view, stage) for view in reviewed.values() if _runs(view, stage)]
    running = next((n for n, v in reviewed.items() if _runtime_kind(v, stage) == "applying"), None)
    attention = (
        next((n for n, v in reviewed.items() if _needs_attention(v, stage)), None)
        if running is None
        else None
    )
    return StageOverview(
        stage=stage,
        total=len(kinds),
        completed=kinds.count("applied"),
        state=_state(kinds, len(kinds)),
        running_listing=running,
        attention_listing=attention,
    )


def _all_applied(plan: PlanDTO, runtime: Mapping[str, StageRuntime]) -> bool:
    ran = (runtime.get(s.stage) for s in plan.stage_plans if _will_run(s))
    return all(r is not None and r.kind == "applied" for r in ran)


def _bucket(view: ListingRunView, *, finished: bool) -> str:
    plan = view.plan
    if view.stale:
        return "stale"
    if plan is None or view.plan_failure is not None:
        return "attention"
    if view.failure_message is not None:
        return "failed"
    if _only_blocked(plan):
        return "blocked"
    if _is_clean(plan):
        return "succeeded" if finished else "pending"
    return "succeeded" if _all_applied(plan, view.stage_runtime) else "pending"


def _result(view: RunView) -> RunResult:
    finished = view.apply_started and view.phase in _RESULT_PHASES
    buckets = [_bucket(listing, finished=finished) for listing in view.listings.values()]
    succeeded, failed, stale = (buckets.count(b) for b in ("succeeded", "failed", "stale"))
    return RunResult(
        succeeded=succeeded,
        failed=failed,
        stale=stale,
        blocked=buckets.count("blocked"),
        partial=finished and succeeded > 0 and (failed > 0 or stale > 0),
    )


def _work(view: RunView, plans: list[PlanDTO], *, publishing: bool) -> Work:
    changing = sum(
        1
        for plan in plans
        if any(map(_will_run, plan.stage_plans)) or (publishing and plan.publishable)
    )
    failed = any(
        listing.plan_failure is not None or listing.failure_message is not None
        for listing in view.listings.values()
    )
    return Work(
        listings=changing, nothing_to_do=view.phase == "ready" and not failed and not changing
    )


def run_overview(view: RunView) -> RunOverview:
    reviewed = {
        name: listing
        for name in view.reviewed_listing_order
        if (listing := view.listings.get(name)) is not None and listing.reviewed_plan is not None
    }
    plans = [plan for listing in reviewed.values() if (plan := shown_plan(listing)) is not None]
    return RunOverview(
        stage=_stage(view),
        finished=view.phase in TERMINAL_PHASES,
        counts=_counts(reviewed.values()),
        previews=_previews(list(reviewed.values())),
        stages=tuple(_stage_overview(stage, reviewed) for stage in _stage_order(plans)),
        result=_result(view),
        work=_work(view, plans, publishing=False),
        work_publishing=_work(view, plans, publishing=True),
        going_live=tuple(plan.listing for plan in plans if plan.publishable),
    )
