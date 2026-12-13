"""``core/application/deploy/run_view.py``: the view each deploy run keeps of itself, folded
from its events as they are appended, and the delta each event streams. Driven through
:class:`RunRegistry`, which seeds an apply from the run its page showed."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from etsy_listings.core.application.deploy.events import (
    AnyRunEvent,
    BlockedOutcomeDTO,
    EtsyActivateStagePlanDTO,
    IdleOutcomeDTO,
    ListingFailedEvent,
    ListingPlannedEvent,
    PhaseEvent,
    PlanDTO,
    PreviewRenderedEvent,
    ProgressEvent,
    PublishStagePlanDTO,
    RenderStagePlanDTO,
    StageAppliedEvent,
    StageApplyingEvent,
    StageCheckingEvent,
    StageFailedEvent,
    StagePlannedEvent,
    WorkOutcomeDTO,
)
from etsy_listings.core.application.deploy.registry import (
    BatchApply,
    BatchPlan,
    Conflict,
    ListingApply,
    ListingPlan,
    Run,
    RunCommand,
    RunRegistry,
)
from etsy_listings.core.application.deploy.run_view import Applied, Applying, Failed
from etsy_listings.core.engine.stages.render import (
    RenderLayerSnapshot,
    RenderSceneSnapshot,
    RenderSnapshot,
)

RENDER = RenderStagePlanDTO(outcome=WorkOutcomeDTO(reason="artwork changed"))
PUBLISH = PublishStagePlanDTO(outcome=IdleOutcomeDTO())
ACTIVATE = EtsyActivateStagePlanDTO(outcome=WorkOutcomeDTO(reason="still a draft"))


def _plan(listing: str, *stages: Any) -> PlanDTO:
    return PlanDTO(
        listing=listing, is_live=True, etsy_listing_id=42, stage_plans=stages or (RENDER, PUBLISH)
    )


def _at(seconds: float) -> datetime:
    return datetime(2026, 9, 21, 10, 0, tzinfo=UTC) + timedelta(seconds=seconds)


def _create(registry: RunRegistry, command: RunCommand) -> Run:
    run = registry.create(command)
    assert not isinstance(run, Conflict)
    return run


def _feed(run: Run, *events: Any) -> None:
    """Append each event factory, ``make(id) -> event``, in order."""
    for make in events:
        run.append(make)


def _planned(listing: str, plan: PlanDTO, fingerprint: str) -> Any:
    return lambda i: ListingPlannedEvent(id=i, listing=listing, plan=plan, fingerprint=fingerprint)


def _preview(listing: str, template: str, colour: str | None) -> Any:
    return lambda i: PreviewRenderedEvent(id=i, listing=listing, template=template, colour=colour)


def _failed(listing: str, message: str, stale_plan: PlanDTO | None = None) -> Any:
    return lambda i: ListingFailedEvent(
        id=i, listing=listing, message=message, stale_plan=stale_plan
    )


def _reviewed(registry: RunRegistry) -> Run:
    """A batch review of ``alpha`` and ``bravo``, ready."""
    run = _create(registry, BatchPlan("b1", ("alpha", "bravo")))
    run.transition_plan("planning")
    _feed(
        run,
        lambda i: StageCheckingEvent(id=i, listing="alpha", stage="render"),
        _planned("alpha", _plan("alpha"), "fp-alpha"),
        _preview("alpha", "flat-lay", "black"),
        _planned("bravo", _plan("bravo"), "fp-bravo"),
        _preview("bravo", "flat-lay", None),
    )
    run.transition_plan("planned")
    run.transition_plan("ready")
    return run


def _reviewed_apply(registry: RunRegistry, reviewed: Run) -> Run:
    expect = {"alpha": "fp-alpha", "bravo": "fp-bravo"}
    return _create(registry, BatchApply("b1", ("alpha", "bravo"), expect, reviewed.id))


def _phase_at(run: Run, phase: str) -> datetime:
    """When ``run`` entered ``phase``, by its own phase event."""
    return next(e.occurred_at for e in run.events if isinstance(e, PhaseEvent) and e.phase == phase)


def _merged(run: Run) -> dict[str, Any]:
    """The view a page builds from the stream alone: each delta merged over the last."""
    view: dict[str, Any] = {"listings": {}}
    for delta in run.deltas:
        data = delta.model_dump(mode="json")
        view |= data["run"]
        for name, patch in data["listings"].items():
            view["listings"][name] = view["listings"].get(name, {}) | patch
    return view


def test_a_listing_plan_walks_to_ready_with_its_plan_and_previews() -> None:
    run = _create(RunRegistry(), ListingPlan(("tee",)))
    run.transition_plan("planning")
    _feed(run, lambda i: StageCheckingEvent(id=i, listing="tee", stage="render"))
    assert run.view.listings["tee"].checking_stage == "render"
    assert run.view.listings["tee"].plan is None

    _feed(
        run,
        lambda i: StagePlannedEvent(id=i, listing="tee", stage_plan=RENDER),
        _planned("tee", _plan("tee"), "fp-1"),
    )
    run.transition_plan("planned")
    run.transition_plan("previewing")
    _feed(run, _preview("tee", "lifestyle-02", "moss"), _preview("tee", "lifestyle-02", "moss"))
    run.transition_plan("ready")

    view = run.view
    listing = view.listings["tee"]
    assert (view.phase, view.version, view.apply_started) == ("ready", len(run.events), False)
    assert (listing.plan, listing.fingerprint) == (_plan("tee"), "fp-1")
    assert (listing.reviewed_plan, listing.checking_stage, listing.stale) == (
        _plan("tee"),
        None,
        False,
    )
    assert view.reviewed_listing_order == ("tee",)
    assert listing.previews_rendered == ("lifestyle-02|moss",)
    assert view.generated_at == _phase_at(run, "planned")
    assert view.phase_times["ready"] == _phase_at(run, "ready")
    assert view.result_at is None


def test_a_review_keeps_each_listing_plan_preview_and_order_to_itself() -> None:
    registry = RunRegistry()
    run = _create(registry, BatchPlan("b1", ("10", "2")))
    _feed(run, _planned("10", _plan("10"), "fp-10"), _planned("2", _plan("2"), "fp-2"))
    assert run.view.reviewed_listing_order == ("10", "2")

    view = _reviewed(registry).view
    assert view.listings["alpha"].reviewed_plan == view.listings["alpha"].plan == _plan("alpha")
    assert view.listings["bravo"].fingerprint == "fp-bravo"
    assert view.listings["alpha"].previews_rendered == ("flat-lay|black",)
    assert view.listings["bravo"].previews_rendered == ("flat-lay|",)
    assert (view.current_listing, view.current_stage) == ("alpha", "render")


def _with_scenes(listing: str) -> PlanDTO:
    scenes = (
        RenderSceneSnapshot(
            scene="flat-lay/black",
            template="flat-lay",
            colour="black",
            entries=("front", "back"),
            state="stale",
            preview=False,
            scene_hash="h1",
        ),
        RenderSceneSnapshot(
            scene="flat-lay/moss",
            template="flat-lay",
            colour="moss",
            entries=("moss",),
            state="stale",
            preview=False,
            scene_hash="h2",
        ),
    )
    layers = (
        RenderLayerSnapshot(
            entry="back", scene="flat-lay/black", state="missing", preview=False, layers_hash="l1"
        ),
    )
    render = RenderStagePlanDTO(
        outcome=WorkOutcomeDTO(reason="artwork changed"),
        snapshot=RenderSnapshot(scenes=scenes, layers=layers),
    )
    return _plan(listing, render, PUBLISH)


def test_previews_are_ready_per_entry_and_a_layered_entry_waits_for_its_layers() -> None:
    run = _create(RunRegistry(), ListingPlan(("tee",)))
    _feed(run, _planned("tee", _with_scenes("tee"), "fp"))
    assert run.view.listings["tee"].previews_waiting == ("front", "moss", "back+layers")

    _feed(
        run,
        lambda i: PreviewRenderedEvent(
            id=i, listing="tee", template="flat-lay", colour="black", entries=("front", "back")
        ),
        lambda i: PreviewRenderedEvent(
            id=i,
            listing="tee",
            template="flat-lay",
            colour="black",
            entries=("back",),
            layers=True,
        ),
    )
    assert run.view.listings["tee"].previews_waiting == ("moss",)


def test_an_old_preview_event_without_entries_readies_its_scene_entries() -> None:
    run = _create(RunRegistry(), ListingPlan(("tee",)))
    _feed(run, _planned("tee", _with_scenes("tee"), "fp"), _preview("tee", "flat-lay", "moss"))

    assert run.view.listings["tee"].previews_rendered == ("moss",)
    assert run.view.listings["tee"].previews_waiting == ("front", "back+layers")


def test_a_reviewed_apply_overlays_its_progress_on_the_review() -> None:
    registry = RunRegistry()
    reviewed = _reviewed(registry)
    run = _reviewed_apply(registry, reviewed)
    run.transition_apply("applying")
    _feed(
        run,
        _planned("alpha", _plan("alpha"), "fp-new-but-not-reviewed"),
        lambda i: StageApplyingEvent(id=i, listing="alpha", stage="render", occurred_at=_at(1)),
        lambda i: StageAppliedEvent(id=i, listing="alpha", stage="render", occurred_at=_at(3)),
        lambda i: StageApplyingEvent(id=i, listing="bravo", stage="render", occurred_at=_at(4)),
        lambda i: StageFailedEvent(
            id=i, listing="bravo", stage="render", message="render failed", occurred_at=_at(5)
        ),
        _failed("bravo", "render failed"),
    )
    run.transition_apply("failed")

    view = run.view
    alpha, bravo = view.listings["alpha"], view.listings["bravo"]
    assert (view.phase, view.apply_started) == ("failed", True)
    assert view.result_at == _phase_at(run, "failed")
    assert view.generated_at == reviewed.view.generated_at
    assert view.reviewed_listing_order == ("alpha", "bravo")
    assert alpha.plan == alpha.reviewed_plan == _plan("alpha")
    assert alpha.fingerprint == "fp-alpha"
    assert alpha.stage_runtime["render"] == Applied(started_at=_at(1), finished_at=_at(3))
    assert bravo.stage_runtime["render"] == Failed(
        message="render failed", started_at=_at(4), finished_at=_at(5)
    )
    assert (bravo.failure_message, bravo.plan_failure) == ("render failed", None)
    assert (view.current_listing, view.current_stage) == ("bravo", "render")
    assert reviewed.view.listings["alpha"].stage_runtime == {}


def test_a_reviewed_apply_adopts_only_the_publish_step_chosen_at_apply() -> None:
    registry = RunRegistry()
    run = _reviewed_apply(registry, _reviewed(registry))
    publishing = _plan("alpha", RENDER.model_copy(update={"outcome": IdleOutcomeDTO()}), ACTIVATE)
    _feed(run, _planned("alpha", publishing, "fp-alpha"))

    assert run.view.listings["alpha"].reviewed_plan == _plan("alpha")
    assert run.view.listings["alpha"].plan == _plan("alpha", RENDER, PUBLISH, ACTIVATE)


def test_an_apply_never_invents_a_reviewed_plan() -> None:
    registry = RunRegistry()
    review = _create(registry, BatchPlan("b1", ("alpha",)))
    review.transition_plan("ready")
    run = _create(registry, BatchApply("b1", ("alpha",), {"alpha": "fp"}, review.id))
    _feed(run, _planned("alpha", _plan("alpha"), "fp-alpha"))

    alpha = run.view.listings["alpha"]
    assert (alpha.reviewed_plan, alpha.plan, alpha.fingerprint) == (None, None, None)


def test_a_stale_plan_replaces_the_one_shown_but_not_the_review() -> None:
    registry = RunRegistry()
    run = _reviewed_apply(registry, _reviewed(registry))
    fresh = _plan("alpha", PUBLISH)
    _feed(run, _failed("alpha", "alpha changed since review", fresh))
    run.transition_apply("stale")

    alpha = run.view.listings["alpha"]
    assert (alpha.reviewed_plan, alpha.plan) == (_plan("alpha"), fresh)
    assert (alpha.fingerprint, alpha.stale, run.view.phase) == (None, True, "stale")


def test_a_listing_that_cannot_be_planned_keeps_its_failure() -> None:
    run = _create(RunRegistry(), BatchPlan("b1", ("missing",)))
    _feed(run, _failed("missing", "listing is invalid"))

    missing = run.view.listings["missing"]
    assert (missing.plan, missing.plan_failure) == (None, "listing is invalid")
    assert missing.failure_message == "listing is invalid"
    assert run.view.current_listing == "missing"


def test_stage_runtime_follows_progress_only_while_applying() -> None:
    run = _create(RunRegistry(), ListingApply(("tee",), {"tee": "fp"}))

    def progress(message: str) -> Any:
        return lambda i: ProgressEvent(id=i, listing="tee", stage="render", message=message)

    _feed(run, progress("ignored before applying"))
    assert run.view.listings["tee"].stage_runtime == {}
    assert (run.view.current_listing, run.view.current_stage) == ("tee", "render")

    _feed(
        run,
        lambda i: StageApplyingEvent(id=i, listing="tee", stage="render", occurred_at=_at(0)),
        progress("rendering 1 scene"),
    )
    assert run.view.listings["tee"].stage_runtime["render"] == Applying(
        log="rendering 1 scene", started_at=_at(0)
    )

    _feed(
        run,
        lambda i: StageFailedEvent(
            id=i, listing="tee", stage="publish", message="nope", occurred_at=_at(9)
        ),
    )
    assert run.view.listings["tee"].stage_runtime["publish"] == Failed(
        message="nope", started_at=_at(9), finished_at=_at(9)
    )
    assert run.view.current_stage == "publish"


def test_a_listing_apply_keeps_the_shown_plan_until_it_re_plans() -> None:
    registry = RunRegistry()
    plan = _create(registry, ListingPlan(("tee",)))
    _feed(plan, _planned("tee", _plan("tee"), "fp-1"))
    plan.transition_plan("ready")

    run = _create(registry, ListingApply(("tee",), {"tee": "fp-1"}))
    assert (run.view.listings["tee"].plan, run.view.listings["tee"].fingerprint) == (
        _plan("tee"),
        "fp-1",
    )
    assert (run.view.phase, run.view.apply_started) == ("queued", True)
    assert run.view.reviewed_listing_order == ("tee",)

    _feed(run, _failed("tee", "Printify rejected the request"))
    assert run.view.listings["tee"].plan_failure is None
    blocked = RENDER.model_copy(update={"outcome": BlockedOutcomeDTO(message="no art")})
    _feed(run, _planned("tee", _plan("tee", blocked), "fp-2"))
    assert run.view.listings["tee"].plan == _plan("tee", blocked)
    assert run.view.listings["tee"].fingerprint == "fp-2"
    assert run.view.listings["tee"].reviewed_plan == _plan("tee")


def test_the_merged_deltas_are_the_view() -> None:
    registry = RunRegistry()
    reviewed = _reviewed(registry)
    run = _reviewed_apply(registry, reviewed)
    _feed(
        run,
        lambda i: StageApplyingEvent(id=i, listing="alpha", stage="render"),
        lambda i: ProgressEvent(id=i, listing="alpha", stage="render", message="halfway"),
    )

    for each in (reviewed, run):
        assert [delta.id for delta in each.deltas] == [event.id for event in each.events]
        assert _merged(each) == each.view.model_dump(mode="json")
    assert set(run.deltas[0].listings) == {"alpha", "bravo"}
    progress = run.deltas[-1]
    assert set(progress.run) <= {"version", "current_listing", "current_stage"}
    assert set(progress.listings) == {"alpha"}
    assert set(progress.listings["alpha"]) == {
        "stage_runtime",
        "group",
        "status",
        "previews_waiting",
    }


def test_an_event_that_changes_nothing_sends_only_its_version() -> None:
    run = _create(RunRegistry(), ListingPlan(("tee",)))
    _feed(run, lambda i: StagePlannedEvent(id=i, listing="tee", stage_plan=RENDER))
    _feed(run, lambda i: StagePlannedEvent(id=i, listing="tee", stage_plan=RENDER))

    last: AnyRunEvent = run.events[-1]
    assert run.deltas[-1].model_dump() == {
        "type": "delta",
        "id": last.id,
        "run": {"version": last.id},
        "listings": {},
    }
