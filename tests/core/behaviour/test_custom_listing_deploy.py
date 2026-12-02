"""Until the custom stage set lands (customizable designs plan, PR 4), plan
and apply refuse a ``kind: custom`` listing instead of deploying it through
the stock stages, which would create a Printify product."""

from __future__ import annotations

from pathlib import Path

from etsy_listings.core.clients.printify.fakes import FakePrintifyClient
from etsy_listings.core.engine.lifecycle import CUSTOM_LISTINGS_NOT_DEPLOYABLE
from etsy_listings.core.engine.run import apply_listings, plan_listings

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.pipeline import a_deployable_context, real_stages

CUSTOM = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
}


def _printify(ctx: object) -> FakePrintifyClient:
    printify = ctx.printify
    assert isinstance(printify, FakePrintifyClient)
    return printify


def test_plan_blocks_every_stage_of_a_custom_listing(workspace_root: Path) -> None:
    ctx = a_deployable_context(workspace_root)
    edit_listing(workspace_root, kind="custom", custom=CUSTOM)

    outcome = plan_listings(ctx, [LISTING], real_stages()).outcomes[0]

    assert outcome.planned is not None
    blocked = {stage_plan.blocked for stage_plan in outcome.planned.plan.stage_plans}
    assert blocked == {CUSTOM_LISTINGS_NOT_DEPLOYABLE}
    assert CUSTOM_LISTINGS_NOT_DEPLOYABLE.startswith("Custom listings can't be deployed yet")


def test_apply_creates_no_printify_product_for_a_custom_listing(workspace_root: Path) -> None:
    ctx = a_deployable_context(workspace_root)
    edit_listing(workspace_root, kind="custom", custom=CUSTOM)

    planned = apply_listings(ctx, [LISTING], real_stages()).outcomes[0].planned

    assert planned is not None
    assert all(stage_plan.blocked for stage_plan in planned.plan.stage_plans)
    assert _printify(ctx).products == {}


def test_the_same_listing_as_stock_still_deploys(workspace_root: Path) -> None:
    """The control: the fixture is deployable, so the refusal above is the guard's."""
    ctx = a_deployable_context(workspace_root)

    report = apply_listings(ctx, [LISTING], real_stages())

    assert report.outcomes[0].ok
    assert len(_printify(ctx).products) == 1
