"""The Pricing section on a phone, as the seller's review of the prototype asked: a plan picker
by file name and price range, over a row per size."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml

from tests.support.browser import origin, wait_for_listing
from tests.support.builders import edit_listing
from tests.support.mobile import assert_mobile_page_fits

pytestmark = pytest.mark.browser

GARMENT = "comfort-colors-1717"
PLANS = {
    "break-even": ("282 NOK", "336 NOK"),
    "medium-profit": ("349 NOK", "402 NOK"),
}


def _on_a_plan(root: Path) -> None:
    """Two plans for the fixture's garment, the listing on the medium one with no prices of its
    own."""
    plans = root / "pricing-plans"
    plans.mkdir()
    for name, (low, high) in PLANS.items():
        prices = {"S": low, "M": low, "L": low, "XL": low, "XXL": low, "XXXL": high}
        document = {"garment_profile": GARMENT, "prices": prices}
        (plans / f"{name}-{GARMENT}.yaml").write_text(yaml.safe_dump(document), encoding="utf-8")
    edit_listing(root, pricing_plan=f"pricing-plans/medium-profit-{GARMENT}.yaml", prices={})


def test_pricing_picks_a_plan_by_name_over_a_row_per_size(
    phone_page: Any, workspace_root: Path, expect: Any
) -> None:
    page = phone_page
    _on_a_plan(workspace_root)
    page.goto(f"{origin(page)}/listings/take-a-hike/pricing")
    page.get_by_role("heading", name="Pricing").wait_for(state="visible")

    plan = page.get_by_label("Pricing plan")
    chosen = f"medium-profit-{GARMENT} · 349–402 NOK"
    expect(plan.locator("option:checked")).to_have_text(chosen)
    assert f"break-even-{GARMENT} · 282–336 NOK" in plan.inner_text()

    prices = page.get_by_role("group", name="Prices")
    assert "from Medium profit" in prices.inner_text()
    rows = [prices.get_by_label(f"Price for size {size}") for size in ("S", "M", "XXXL")]
    boxes = [row.bounding_box() for row in rows]
    # One size under another, each field the same width at the same place.
    assert boxes[0]["y"] < boxes[1]["y"] < boxes[2]["y"]
    assert {round(box["x"]) for box in boxes} == {round(boxes[0]["x"])}
    assert boxes[0]["width"] > 150
    assert page.get_by_text("Typing a price makes it this listing").is_visible()

    rows[0].fill("355")
    rows[0].blur()
    wait_for_listing(page, workspace_root, lambda doc: doc.get("prices", {}).get("S") == "355 NOK")
    assert_mobile_page_fits(page)
