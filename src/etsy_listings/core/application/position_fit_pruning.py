from __future__ import annotations

import logging
from collections.abc import Iterator

from etsy_listings.core.config.custom_listing import ProofMockup
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.template_positions import TemplatePositions, layer_boxes
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.orders import OrderMockup, OrderStore, transitions
from etsy_listings.core.preparation.artifacts import Artifacts, PreparationInputs
from etsy_listings.core.preparation.position_fits import (
    PositionFits,
    positioned_quads,
    scan_started,
)
from etsy_listings.core.render.config import AnyTemplate, MarigoldRenderer
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)


def prune_position_fits(workspace: Workspace) -> list[str]:
    if not workspace.position_fits():
        return []
    fits = PositionFits(workspace)
    since = scan_started()
    try:
        keep = _referenced(workspace, fits)
    except OSError as exc:
        logger.warning("not pruning position fits: %s", exc)
        return []
    return fits.prune(keep, since=since)


def _referenced(workspace: Workspace, fits: PositionFits) -> set[str]:
    templates = _Templates(workspace)
    keep: set[str] = set()
    for positions in (*_listing_positions(workspace), *_order_positions(workspace)):
        for template in positions:
            keep.update(_keys(fits, templates, positions, template))
    return keep


def _listing_positions(workspace: Workspace) -> Iterator[TemplatePositions]:
    for name in workspace.listing_names():
        try:
            listing = workspace.load_listing(name)
        except ConfigLoadError:
            continue
        yield listing.template_positions or {}
        if listing.custom is not None:
            yield _mockup_positions(listing.custom.proof_mockup)


def _order_positions(workspace: Workspace) -> Iterator[TemplatePositions]:
    """The own mockup of each order still being made; a finished one's page fits its again."""
    for order in OrderStore(workspace).all_custom():
        if not (transitions.was_cancelled(order) or transitions.after_shipping(order)):
            yield _mockup_positions(order.mockup)


def _mockup_positions(mockup: ProofMockup | OrderMockup | None) -> TemplatePositions:
    if mockup is None or mockup.position is None:
        return {}
    return {mockup.template: mockup.position}


def _keys(
    fits: PositionFits, templates: _Templates, positions: TemplatePositions, template: str
) -> set[str]:
    loaded = templates.get(template)
    if loaded is None:
        return set()
    config, inputs = loaded
    quads = positioned_quads(config, layer_boxes(positions, template))
    try:
        requests = fits.requests(template, inputs, quads)
    except (UserFacingError, ValueError) as exc:
        # Uncovered evidence: no current fit exists to keep.
        logger.debug("no current fit on %r: %s", template, exc)
        return set()
    return {request.key for request in requests.values()}


class _Templates:
    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace
        self._loaded: dict[str, tuple[AnyTemplate, PreparationInputs] | None] = {}

    def get(self, name: str) -> tuple[AnyTemplate, PreparationInputs] | None:
        if name not in self._loaded:
            self._loaded[name] = _template(self._workspace, name)
        return self._loaded[name]


def _template(workspace: Workspace, name: str) -> tuple[AnyTemplate, PreparationInputs] | None:
    try:
        config = template_state(workspace, name).require()
        if not isinstance(config.renderer, MarigoldRenderer):
            return None
        return config, Artifacts(workspace).saved_inputs(name)
    except (UserFacingError, ValueError) as exc:
        logger.debug("template %r keeps no fits: %s", name, exc)
        return None
