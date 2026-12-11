"""What the deploy pages read off a run view (``run_overview.py``), against the YAML golden
``presentation/run_overview.yaml``: each listing's group, row status and waiting previews,
and the run's stage, counts, preview counts, stage progress, result and remaining work.

Each scenario is one view; the golden holds every listing's derived fields and the overview
(defaults left out). Regenerate with ``--update-goldens`` after reading the diff.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from etsy_listings.core.application.deploy.events import (
    BlockedOutcomeDTO,
    EtsyListingStagePlanDTO,
    IdleOutcomeDTO,
    PlanDTO,
    PublishStagePlanDTO,
    RenderStagePlanDTO,
    RetractStagePlanDTO,
    RunPhase,
    WorkOutcomeDTO,
)
from etsy_listings.core.application.deploy.run_overview import run_overview
from etsy_listings.core.application.deploy.run_view import (
    Applied,
    Applying,
    Failed,
    ListingRunView,
    RunView,
    StageRuntime,
)
from etsy_listings.core.engine.stages.render import RenderSceneSnapshot, RenderSnapshot

from tests.support.goldens import check_scenarios

GOLDEN = Path(__file__).parent / "presentation" / "run_overview.yaml"
AT = datetime(2026, 9, 21, 10, 0, tzinfo=UTC)

WORK = WorkOutcomeDTO(reason="changed")
IDLE = IdleOutcomeDTO()
BLOCKED = BlockedOutcomeDTO(message="bad price")
RENDER = RenderStagePlanDTO(outcome=WORK)
LISTING = EtsyListingStagePlanDTO(outcome=WORK)
PUBLISH = PublishStagePlanDTO(outcome=WORK)
RETRACT = RetractStagePlanDTO(outcome=WORK)

APPLYING = Applying(started_at=AT)
APPLIED = Applied(started_at=AT, finished_at=AT)
FAILED = Failed(message="nope", started_at=AT, finished_at=AT)


def _plan(
    listing: str, *stages: Any, etsy_id: int | None = 1, publishable: bool = False
) -> PlanDTO:
    return PlanDTO(
        listing=listing,
        is_live=etsy_id is not None,
        etsy_listing_id=etsy_id,
        stage_plans=stages,
        publishable=publishable,
    )


def _listing(plan: PlanDTO | None, **fields: Any) -> ListingRunView:
    return ListingRunView(**({"reviewed_plan": plan, "plan": plan, "fingerprint": "fp"} | fields))


def _ran(plan: PlanDTO, **runtime: StageRuntime) -> ListingRunView:
    return _listing(plan, stage_runtime=runtime)


def _view(
    phase: RunPhase = "ready", *, apply_started: bool = False, **listings: ListingRunView
) -> RunView:
    view = RunView(
        phase=phase,
        apply_started=apply_started,
        reviewed_listing_order=tuple(listings),
        listings=listings,
    )
    return view.model_copy(update={"overview": run_overview(view)})


def _scene(template: str, colour: str | None, state: str, *, preview: bool) -> RenderSceneSnapshot:
    return RenderSceneSnapshot.model_validate(
        {
            "scene": f"{template}/{colour}",
            "template": template,
            "colour": colour,
            "state": state,
            "preview": preview,
            "scene_hash": "abc",
        }
    )


def _rendering(*scenes: RenderSceneSnapshot) -> RenderStagePlanDTO:
    return RenderStagePlanDTO(outcome=WORK, snapshot=RenderSnapshot(scenes=scenes))


def _shown(view: RunView) -> dict[str, Any]:
    return {
        "listings": {
            name: {
                "group": listing.group,
                "status": listing.status,
                **({"previews_waiting": list(w)} if (w := listing.previews_waiting) else {}),
            }
            for name, listing in view.listings.items()
        },
        "overview": view.overview.model_dump(mode="json", exclude_defaults=True),
    }


def _stage_of(phase: RunPhase, *, apply_started: bool) -> Callable[[], Any]:
    return lambda: _view(phase, apply_started=apply_started).overview.model_dump(
        mode="json", include={"stage", "finished"}
    )


PHASES: tuple[tuple[bool, tuple[RunPhase, ...]], ...] = (
    (False, ("queued", "planning", "planned", "previewing", "ready", "failed", "cancelled")),
    (True, ("queued", "applying", "applied", "failed", "stale")),
)

SCENARIOS: dict[str, Callable[[], Any]] = {
    "groups": lambda: _shown(
        _view(
            add=_listing(_plan("add", RENDER, etsy_id=None)),
            change=_listing(_plan("change", PUBLISH)),
            remove=_listing(_plan("remove", RETRACT)),
            blocked=_listing(_plan("blocked", PublishStagePlanDTO(outcome=BLOCKED))),
            idle=_listing(_plan("idle", PublishStagePlanDTO(outcome=IDLE))),
            unplanned=_listing(None, plan_failure="missing title", failure_message="missing"),
            replanning=ListingRunView(reviewed_plan=_plan("replanning", PUBLISH)),
        )
    ),
    "row statuses while applying": lambda: _shown(
        _view(
            "applying",
            apply_started=True,
            queued_one=_ran(_plan("queued_one", RENDER)),
            queued_two=_ran(_plan("queued_two", RENDER, PUBLISH)),
            halfway=_ran(_plan("halfway", RENDER, PUBLISH), render=APPLIED),
            running=_ran(_plan("running", RENDER, PUBLISH), render=APPLIED, publish=APPLYING),
            stage_failed=_ran(_plan("stage_failed", RENDER), render=FAILED),
            done=_ran(_plan("done", RENDER, PUBLISH), render=APPLIED, publish=APPLIED),
            failed=_listing(_plan("failed", RENDER), failure_message="Printify said no"),
            stale=_listing(_plan("stale", RENDER), stale=True, failure_message="changed"),
            no_plan=ListingRunView(),
        )
    ),
    "stage progress": lambda: _shown(
        _view(
            "applying",
            apply_started=True,
            alpha=_ran(_plan("alpha", RENDER, PublishStagePlanDTO(outcome=IDLE)), render=APPLIED),
            bravo=_ran(_plan("bravo", RENDER, PUBLISH, RETRACT), publish=APPLYING),
            charlie=_ran(_plan("charlie", LISTING, RenderStagePlanDTO(outcome=IDLE))),
        )
    ),
    "a failed stage needs attention": lambda: _shown(
        _view("applying", apply_started=True, alpha=_ran(_plan("alpha", RENDER), render=FAILED))
    ),
    "a stale listing needs attention on the stages it would run": lambda: _shown(
        _view(
            "applying",
            apply_started=True,
            alpha=_listing(_plan("alpha", RENDER, PublishStagePlanDTO(outcome=IDLE)), stale=True),
        )
    ),
    "a clean plan runs nothing": lambda: _shown(
        _view(clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))))
    ),
    "a partly applied batch": lambda: _shown(
        _view(
            "failed",
            apply_started=True,
            success=_ran(_plan("success", RENDER), render=APPLIED),
            failed=_listing(_plan("failed", RENDER), failure_message="nope"),
            stale=_listing(
                _plan("stale", RenderStagePlanDTO(outcome=IDLE)),
                stale=True,
                failure_message="changed",
                fingerprint=None,
            ),
        )
    ),
    "clean, blocked, attention and pending stay distinct": lambda: _shown(
        _view(
            "applying",
            apply_started=True,
            clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))),
            blocked=_listing(_plan("blocked", PublishStagePlanDTO(outcome=BLOCKED))),
            pending=_listing(_plan("pending", RENDER)),
            attention=ListingRunView(plan_failure="invalid", failure_message="invalid"),
        )
    ),
    "a finished apply counts clean listings as succeeded": lambda: _shown(
        _view(
            "applied",
            apply_started=True,
            clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))),
            done=_ran(_plan("done", RENDER), render=APPLIED),
        )
    ),
    "previews waiting and ready": lambda: _shown(
        _view(
            "previewing",
            tee=_listing(
                _plan(
                    "tee",
                    _rendering(
                        _scene("flat-lay", "black", "stale", preview=False),
                        _scene("flat-lay", None, "missing", preview=False),
                        _scene("model", "moss", "stale", preview=True),
                        _scene("model", "sand", "cached", preview=False),
                    ),
                ),
                previews_rendered=("flat-lay/black",),
            ),
        )
    ),
    "nothing to do": lambda: _shown(
        _view(clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))))
    ),
    "only publishing would change anything": lambda: _shown(
        _view(
            draft=_listing(_plan("draft", RenderStagePlanDTO(outcome=IDLE), publishable=True)),
            live=_listing(_plan("live", RENDER)),
        )
    ),
    "a planning failure is never nothing to do": lambda: _shown(
        _view(
            clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))),
            unreviewed=ListingRunView(plan_failure="missing title"),
        )
    ),
    "a review not ready yet has nothing to do decided": lambda: _shown(
        _view("planned", clean=_listing(_plan("clean", RenderStagePlanDTO(outcome=IDLE))))
    ),
    **{
        f"stage when {'applying' if started else 'planning'} and {phase}": _stage_of(
            phase, apply_started=started
        )
        for started, phases in PHASES
        for phase in phases
    },
}


def test_each_run_view_reads_as_the_golden(*, update_goldens: bool) -> None:
    actual = {name: scenario() for name, scenario in SCENARIOS.items()}
    check_scenarios(GOLDEN, actual, update=update_goldens)


def test_an_overlay_waits_for_its_own_preview_after_its_scenes() -> None:
    """An overlay's row shares its scene's template and colour, so a preview is counted ready
    by its row's scene key, not by the picture's name."""
    scene = _scene("flat-lay", "black", "stale", preview=False)
    overlay = scene.model_copy(update={"scene": "flat-lay/black+0123456789ab"})
    view = _view(
        "previewing",
        tee=_listing(
            _plan("tee", _rendering(scene, overlay)), previews_rendered=("flat-lay/black",)
        ),
    )

    assert view.listings["tee"].previews_waiting == ("flat-lay|black",)
    assert (view.overview.previews.required, view.overview.previews.ready) == (2, 1)
