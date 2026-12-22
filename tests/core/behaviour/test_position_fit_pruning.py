"""Pruning position fits (spec *Rendering → Marigold (option B)*: "Fits no
listing references are pruned with the cache"). A fit survives while some
listing's current position, against its template's current evidence,
produces it, or while a scene holds it; every other one is removed."""

from __future__ import annotations

from datetime import UTC, datetime

from etsy_listings.core.application.orders.seller_actions import set_mockup
from etsy_listings.core.application.position_fit_pruning import prune_position_fits
from etsy_listings.core.application.scene_warming import warm_version
from etsy_listings.core.orders import OrderMockup, OrderStore, transitions
from etsy_listings.core.preparation.position_fits import PositionFits
from etsy_listings.core.render.positions import Pose

from tests.core.behaviour.test_marigold_positions import plan, position
from tests.support.builders import FIXTURE_LISTING, copy_listing, edit_listing
from tests.support.marigold import (
    listing_with_prepared_marigold,
    marigold_template,
    prepare_template,
)
from tests.support.orders import PICK, PROOF_SENT, seed_custom_orders

OLD = Pose(rotation=8)
NEW = Pose(scale=0.9, rotation=-6)


def fitted(workspace, pose: Pose, listing: str | None = None) -> str:
    """Save ``pose`` on the listing and plan it; the key of the fit it made."""
    before = set(workspace.position_fits())
    if listing is None:
        edit_listing(workspace.root, template_positions=position(workspace, pose))
        plan(workspace.root)
    else:
        edit_listing(workspace.root, listing, template_positions=position(workspace, pose))
        plan(workspace.root, listing)
    (key,) = set(workspace.position_fits()) - before
    return key


def test_prune_removes_only_fits_no_current_position_produces(workspace_root):
    workspace = listing_with_prepared_marigold(workspace_root)
    old = fitted(workspace, OLD)
    shared = "second-listing"
    copy_listing(workspace_root, shared)
    new = fitted(workspace, NEW)
    kept_by_other = fitted(workspace, Pose(rotation=-12), shared)

    assert prune_position_fits(workspace) == [old]
    assert sorted(workspace.position_fits()) == sorted([new, kept_by_other])


def test_prune_spares_a_fit_a_scene_still_holds(workspace_root):
    workspace = listing_with_prepared_marigold(workspace_root)
    old = fitted(workspace, OLD)
    fitted(workspace, NEW)

    with PositionFits(workspace).lease([old]):
        assert prune_position_fits(workspace) == []
    assert prune_position_fits(workspace) == [old]


def test_prune_removes_nothing_when_the_listings_cannot_be_read(workspace_root, monkeypatch):
    workspace = listing_with_prepared_marigold(workspace_root)
    old = fitted(workspace, OLD)
    fitted(workspace, NEW)

    def unreadable() -> list[str]:
        raise OSError("listings/ is offline")

    monkeypatch.setattr(workspace, "listing_names", unreadable)

    assert prune_position_fits(workspace) == []
    assert old in workspace.position_fits()


def test_prune_spares_a_fit_stored_at_or_after_its_keep_was_computed(workspace_root):
    workspace = listing_with_prepared_marigold(workspace_root)
    old = fitted(workspace, OLD)
    stored = workspace.position_fit(old).stat().st_mtime

    assert PositionFits(workspace).prune([], since=stored) == []
    assert PositionFits(workspace).prune([], since=stored + 1) == [old]


def _drawn_on(workspace, receipt: int) -> str:
    """Draw the order's first version; the key of the fit that made."""
    before = set(workspace.position_fits())
    warm_version(workspace, receipt, "v1")
    (key,) = set(workspace.position_fits()) - before
    return key


def _orders_on_marigold(workspace_root):
    workspace = seed_custom_orders(workspace_root)
    marigold_template(workspace_root)
    prepare_template(workspace)
    return workspace


def _move(workspace, receipt: int, pose: Pose) -> None:
    moved = position(workspace, pose)["shirt"]
    mockup = OrderMockup.model_validate({"template": "shirt", "position": moved})
    set_mockup(OrderStore(workspace), receipt, mockup, at=datetime.now(UTC))


def test_prune_keeps_the_fit_an_open_orders_own_mockup_is_drawn_with(workspace_root):
    workspace = _orders_on_marigold(workspace_root)
    _move(workspace, PICK, OLD)
    old = _drawn_on(workspace, PICK)
    _move(workspace, PICK, NEW)
    new = _drawn_on(workspace, PICK)

    assert prune_position_fits(workspace) == [old]

    transitions.cancelled(OrderStore(workspace), PICK, at=datetime.now(UTC))
    assert prune_position_fits(workspace) == [new]


def test_prune_keeps_the_fit_a_listings_proof_mockup_is_drawn_with(workspace_root):
    workspace = _orders_on_marigold(workspace_root)
    moved = position(workspace, NEW)["shirt"]
    custom = workspace.load_listing(FIXTURE_LISTING).custom.model_dump(mode="json")
    custom["proof_mockup"] = {"template": "shirt", "position": moved}
    edit_listing(workspace_root, custom=custom)
    fit = _drawn_on(workspace, PROOF_SENT)

    assert prune_position_fits(workspace) == []
    assert workspace.position_fits() == [fit]
