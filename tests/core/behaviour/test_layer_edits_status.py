"""Editing an image's layers, or a graphic component an image uses, marks a deployed listing as
changed wherever the status is read: the listings table, the listing itself and batch deploy."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from etsy_listings.core.application.listing_reads import list_listings, read_listing
from etsy_listings.core.engine.status import has_undeployed_changes
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_lock, edit_listing

ENTRY = "flat-lay-01-ivory"
LAYERS = f"listings/{LISTING}/layers/{ENTRY}.yaml"
USED = "graphic-components/badge.yaml"
UNUSED = "graphic-components/ribbon.yaml"
COMPONENT = "name: A component\nsize: [400, 400]\nelements: []\n"
ETSY_ID = 4572550919


def _write(root: Path, relative: str, text: str, *, age: float) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode())
    _age(path, age)


def _age(path: Path, seconds: float) -> None:
    stamp = time.time() - seconds
    os.utime(path, (stamp, stamp))


@pytest.fixture
def deployed(workspace_root: Path) -> Path:
    entry = {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory"}
    edit_listing(workspace_root, media=[{**entry, "layers": f"./layers/{ENTRY}.yaml"}])
    copy = "{id: inst_1, type: component, component: badge, x: 1, y: 1}"
    _age(workspace_root / "listings" / LISTING / "listing.yaml", 60)
    _write(workspace_root, LAYERS, f"layers:\n- {copy}\n", age=60)
    _write(workspace_root, USED, COMPONENT, age=60)
    _write(workspace_root, UNUSED, COMPONENT, age=60)
    lock = workspace_root / "listings" / LISTING / "state.lock.json"
    a_lock(remote={"etsy_listing_id": ETSY_ID}, stages_completed=["render"]).write(lock)
    _age(lock, 30)
    return workspace_root


def _statuses(root: Path) -> tuple[str, str, bool]:
    workspace = Workspace.discover(root_override=root)
    states = {ETSY_ID: "active"}
    (row,) = list_listings(workspace, etsy_states=lambda ids: states)
    view = read_listing(workspace, LISTING, etsy_states=lambda ids: states)
    return row.status, view.status, has_undeployed_changes(workspace, LISTING)


def test_a_deployed_listing_with_layers_is_unchanged(deployed: Path) -> None:
    assert _statuses(deployed) == ("live", "live", False)


@pytest.mark.parametrize("edited", [LAYERS, USED])
def test_editing_its_layers_or_a_component_it_uses_changes_it(deployed: Path, edited: str) -> None:
    _age(deployed / edited, 0)

    assert _statuses(deployed) == ("dirty", "dirty", True)


@pytest.mark.parametrize(
    "layers", ["layers: [{component: badge\n", "layers:\n- {id: a, type: nope, component: badge}\n"]
)
def test_editing_a_component_an_unreadable_layer_file_names_changes_it(
    deployed: Path, layers: str
) -> None:
    _write(deployed, LAYERS, layers, age=60)
    assert _statuses(deployed) == ("live", "live", False)

    _age(deployed / UNUSED, 0)
    assert _statuses(deployed) == ("live", "live", False)

    _age(deployed / USED, 0)
    assert _statuses(deployed) == ("dirty", "dirty", True)


def test_a_layer_file_no_image_names_counts(deployed: Path) -> None:
    edit_listing(deployed, media=[])
    _age(deployed / "listings" / LISTING / "listing.yaml", 60)
    _age(deployed / USED, 0)

    assert _statuses(deployed) == ("dirty", "dirty", True)


def test_editing_a_component_it_does_not_use_leaves_it_unchanged(deployed: Path) -> None:
    _age(deployed / UNUSED, 0)

    assert _statuses(deployed) == ("live", "live", False)
