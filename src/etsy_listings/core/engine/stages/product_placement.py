"""Which placement each print area gets, and where Printify moved a pinned one (ADR-0062)."""

from __future__ import annotations

from dataclasses import dataclass

from etsy_listings.core.clients.printify.models import Placeholder, Product
from etsy_listings.core.config.printify_placement import CENTRED, PrintifyPlacement
from etsy_listings.core.engine.stages.product_document import (
    AppliedProduct,
    ArtworkGroup,
    PrintifyProductDesired,
)

__all__ = ["PlacementConflict", "conflicts", "live_placement", "sent_placements"]


@dataclass(frozen=True)
class PlacementConflict:
    """A pinned placement someone moved away from in Printify."""

    group: ArtworkGroup
    pinned: PrintifyPlacement
    live: PrintifyPlacement
    last_applied: PrintifyPlacement


def live_placement(
    desired: PrintifyProductDesired, group: ArtworkGroup, live: Product | None
) -> PrintifyPlacement | None:
    """Matched by shared variants, not design hash, so a revised design keeps
    the placement its print area was given in Printify."""
    if live is None:
        return None
    ids = set(desired.variant_ids(group))
    best: PrintifyPlacement | None = None
    best_overlap = 0
    for area in live.print_areas:
        overlap = len(ids & set(area.variant_ids))
        placement = _area_placement(area.placeholders, desired.position)
        if placement is not None and overlap > best_overlap:
            best, best_overlap = placement, overlap
    return best


def _area_placement(
    placeholders: tuple[Placeholder, ...], position: str
) -> PrintifyPlacement | None:
    for placeholder in placeholders:
        if placeholder.position != position or not placeholder.images:
            continue
        image = placeholder.images[0]
        if image.scale <= 0:
            return None
        return PrintifyPlacement(x=image.x, y=image.y, scale=image.scale, angle=image.angle)
    return None


def sent_placements(
    desired: PrintifyProductDesired, was: AppliedProduct | None, live: Product | None
) -> dict[str, PrintifyPlacement]:
    """Design hash -> placement to send: the pinned one, else Printify's, else
    the last one sent, else centred."""
    previous = {area.design_hash: area.placement for area in was.print_areas} if was else {}
    return {
        group.design_hash: group.placement
        or live_placement(desired, group, live)
        or previous.get(group.design_hash, CENTRED)
        for group in desired.groups
    }


def conflicts(
    desired: PrintifyProductDesired, was: AppliedProduct | None, live: Product | None
) -> tuple[PlacementConflict, ...]:
    """A pinned group whose Printify placement differs from both the pin and
    what was last sent: moved in Printify, not by editing the listing."""
    previous = {area.design_hash: area.placement for area in was.print_areas} if was else {}
    found: list[PlacementConflict] = []
    for group in desired.groups:
        if group.placement is None:
            continue
        current = live_placement(desired, group, live)
        last_applied = previous.get(group.design_hash, CENTRED)
        if current is None or current.matches(group.placement) or current.matches(last_applied):
            continue
        found.append(PlacementConflict(group, group.placement, current, last_applied))
    return tuple(found)
