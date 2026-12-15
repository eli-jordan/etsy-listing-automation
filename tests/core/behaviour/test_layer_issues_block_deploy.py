"""One image whose layers have a problem blocks its listing's whole deploy (spec, *References*;
P7), never the rest of the batch, and never deleting or retiring the listing. The wording of
each problem is ``test_layer_validation.py``'s and ``test_layer_reference_issues.py``'s."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.listing_reads import read_listing
from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.run import apply_listings, plan_listings
from etsy_listings.core.engine.stages import STAGES

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_lock, copy_listing, edit_listing
from tests.support.layer_doubles import INSPECTED, answer
from tests.support.pipeline import ETSY_LISTING_ID, a_deployable_context, real_stages

ENTRY = "flat-lay-01-ivory"
OWN = f"./layers/{ENTRY}.yaml"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": OWN},
]
TEXT = "layers:\n- {id: el_1, type: text, text: Hi}\n"
BADGE = "layers:\n- {id: inst_1, type: component, component: badge, x: 1, y: 1}\n"
CASES = {
    "a layer file that is gone": (
        {},
        f"Image 2: its layer file {OWN} can't be read: it is missing.",
    ),
    "a missing value": (
        {f"listings/{LISTING}/layers/{ENTRY}.yaml": TEXT},
        "Image 2: Pet name has no value on this listing.",
    ),
    "a component that can't be read": (
        {
            f"listings/{LISTING}/layers/{ENTRY}.yaml": BADGE,
            "graphic-components/badge.yaml": "name: [",
        },
        "Image 2: graphic component badge can't be read:",
    ),
}


@pytest.fixture
def ctx(workspace_root: Path) -> RunContext:
    return a_deployable_context(workspace_root)


@pytest.fixture(params=list(CASES))
def broken(
    request: pytest.FixtureRequest, ctx: RunContext, workspace_root: Path, fake_layers: Path
) -> str:
    files, message = CASES[request.param]
    copy_listing(workspace_root, "sound")
    edit_listing(workspace_root, media=GALLERY)
    for relative, text in files.items():
        path = workspace_root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
    if request.param == "a missing value":
        issue = {"level": "warning", "message": "Pet name has no value on this listing"}
        answer(fake_layers, "issues", {**INSPECTED, "issues": [issue]})
    return message


def _etsy(ctx: RunContext) -> FakeEtsyListingClient:
    assert isinstance(ctx.etsy, FakeEtsyListingClient)
    return ctx.etsy


def _deployed(root: Path, lifecycle: str, **remote: object) -> None:
    edit_listing(root, lifecycle=lifecycle)
    a_lock(remote=remote).write(root / "listings" / LISTING / "state.lock.json")


def test_the_problem_is_a_block_issue_on_the_images_tab(ctx: RunContext, broken: str) -> None:
    view = read_listing(ctx.workspace, LISTING, etsy_states=lambda ids: {})

    blocking = [i.message for i in view.issues if (i.severity, i.tab) == ("block", "images")]
    assert [message for message in blocking if message.startswith(broken)], blocking


def test_the_problem_blocks_every_stage_and_only_that_listing(ctx: RunContext, broken: str) -> None:
    report = apply_listings(ctx, [LISTING, "sound"], real_stages())

    blocked, sound = report.outcomes
    assert blocked.planned is not None
    stage_plans = blocked.planned.plan.stage_plans
    assert [sp.stage for sp in stage_plans] == [stage.name for stage in STAGES]
    assert all(str(sp.blocked).startswith(broken) for sp in stage_plans)
    assert not ctx.workspace.lock_file(LISTING).exists()
    assert sound.ok
    assert ctx.workspace.lock_file("sound").is_file()


def test_the_problem_does_not_stop_deleting_the_listing(
    ctx: RunContext, broken: str, workspace_root: Path
) -> None:
    _deployed(workspace_root, "deleted", printify_product_id="product-1")

    report = apply_listings(ctx, [LISTING], real_stages())

    assert report.outcomes[0].ok
    assert not (workspace_root / "listings" / LISTING).exists()


def test_the_problem_does_not_stop_retiring_the_listing(
    ctx: RunContext, broken: str, workspace_root: Path
) -> None:
    _etsy(ctx).seed_listing(ETSY_LISTING_ID, state="active")
    _deployed(workspace_root, "retired", etsy_listing_id=ETSY_LISTING_ID)

    report = apply_listings(ctx, [LISTING], real_stages())

    assert report.outcomes[0].ok, report.outcomes[0]
    assert _etsy(ctx).updated[-1]["state"] == "inactive"
    assert _etsy(ctx).uploads == []


def test_sound_layers_do_not_block(ctx: RunContext, workspace_root: Path) -> None:
    edit_listing(workspace_root, media=GALLERY)
    path = ctx.workspace.layer_file(LISTING, ENTRY)
    path.parent.mkdir(parents=True)
    path.write_bytes(TEXT.encode())

    planned = plan_listings(ctx, [LISTING], STAGES).outcomes[0].planned

    assert planned is not None
    assert [sp.blocked for sp in planned.plan.stage_plans if sp.stage == "render"] == [None]
