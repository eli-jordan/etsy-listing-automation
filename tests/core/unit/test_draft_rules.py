"""``core/application/preparation/draft_rules.py``: which renderer a prepared preview may use."""

from __future__ import annotations

import pytest

from etsy_listings.core.application.preparation.draft_rules import prepared_renderer
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.render.config import (
    MultipleTemplate,
    Point,
    PreparationRequiredError,
    SingleTemplate,
)

BOX = (Point(x=0, y=0), Point(x=100, y=0), Point(x=100, y=100), Point(x=0, y=100))
WARP = SingleTemplate(renderer={"type": "photo-warp"}, bounding_box=BOX)
MARIGOLD = SingleTemplate(renderer={"type": "marigold", "config": {}}, bounding_box=BOX)


def test_a_saved_marigold_template_renders_the_requested_marigold_settings() -> None:
    assert prepared_renderer(MARIGOLD, MARIGOLD) is MARIGOLD.renderer


@pytest.mark.parametrize(
    ("saved", "requested", "refusal"),
    [
        (
            MARIGOLD,
            MultipleTemplate(renderer={"type": "marigold", "config": {}}, placements=[]),
            RefusedError,
        ),
        (WARP, MARIGOLD, PreparationRequiredError),
        (MARIGOLD, WARP, PreparationRequiredError),
    ],
    ids=["another-kind", "unsaved-marigold-over-photo-warp", "photo-warp-requested"],
)
def test_a_preview_needs_the_saved_kind_and_a_saved_marigold_renderer(
    saved: SingleTemplate, requested: SingleTemplate | MultipleTemplate, refusal: type[Exception]
) -> None:
    with pytest.raises(refusal):
        prepared_renderer(saved, requested)
