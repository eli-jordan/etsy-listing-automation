"""A listing with no colours on sale -- how every new one starts -- is refused at its
Printify product, naming Variants › Colours' issue, rather than deploying a product with
no variants or failing to plan."""

from __future__ import annotations

from pathlib import Path

from etsy_listings.core.clients.printify.fakes import FakePrintifyClient
from etsy_listings.core.engine.run import apply_listings, plan_listings
from etsy_listings.core.engine.stages import STAGES
from etsy_listings.core.engine.stages.publish import PublishWithoutProductError

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.pipeline import a_deployable_context, real_stages

NO_COLOURS = "No colours enabled -- the product would have no variants to sell."


def _no_colours(workspace_root: Path) -> None:
    edit_listing(workspace_root, colors=[], media=[{"template": "colour-chart-01"}])


def test_the_printify_product_is_blocked(workspace_root: Path) -> None:
    ctx = a_deployable_context(workspace_root)
    _no_colours(workspace_root)

    planned = plan_listings(ctx, [LISTING], STAGES).outcomes[0].planned

    assert planned is not None
    blocked = {sp.stage: sp.blocked for sp in planned.plan.stage_plans}
    assert str(blocked["printify_product"]) == NO_COLOURS


def test_a_deploy_stops_there_and_writes_no_product(workspace_root: Path) -> None:
    ctx = a_deployable_context(workspace_root)
    _no_colours(workspace_root)

    outcome = apply_listings(ctx, [LISTING], real_stages()).outcomes[0]

    assert isinstance(outcome.error, PublishWithoutProductError)
    assert isinstance(ctx.printify, FakePrintifyClient)
    assert ctx.printify.created == []
