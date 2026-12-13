"""Structural layer problems reach the listing's issues and block its deploy (spec,
*References*: both kinds of problem block deploying; P7). Each case's wording is
``test_layer_validation.py``'s; this proves the gallery and the render stage both ask."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.listing_reads import read_listing
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages import STAGES
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing

ENTRY = "flat-lay-01-ivory"
OWN = f"./layers/{ENTRY}.yaml"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": OWN},
]
COPY = "layers:\n- {id: inst_1, type: component, component: ribbon, x: 1, y: 1}\n"
VAR = "layers:\n- {id: el_1, type: text, text: 'Hi {var.name}'}\n"


def _write_layers(root: Path, text: str) -> None:
    path = root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode())


CASES = {
    "missing": (None, f"Image 2: its layer file {OWN} can't be read: it is missing."),
    "unknown component": (COPY, "Image 2: uses the graphic component ribbon"),
    "variable outside a component": (VAR, "Image 2: layer el_1 uses {var.name}"),
}


@pytest.fixture(params=list(CASES))
def broken(request: pytest.FixtureRequest, workspace_root: Path) -> str:
    layers, message = CASES[request.param]
    edit_listing(workspace_root, media=GALLERY)
    if layers is not None:
        _write_layers(workspace_root, layers)
    return message


def test_the_problem_is_a_block_issue_on_the_images_tab(workspace_root: Path, broken: str) -> None:
    view = read_listing(
        Workspace.discover(root_override=workspace_root), LISTING, etsy_states=lambda ids: {}
    )

    blocking = [i.message for i in view.issues if (i.severity, i.tab) == ("block", "images")]
    assert any(message.startswith(broken) for message in blocking), blocking


def test_the_problem_blocks_the_render_stage(workspace_root: Path, broken: str) -> None:
    planned = build_plan(a_context(workspace_root), LISTING, a_lock(), STAGES)

    render = next(stage for stage in planned.plan.stage_plans if stage.stage == "render")
    assert str(render.blocked).startswith(broken)


def test_sound_layers_do_not_block(workspace_root: Path) -> None:
    edit_listing(workspace_root, media=GALLERY)
    _write_layers(workspace_root, "layers:\n- {id: el_1, type: text, text: Hi}\n")

    planned = build_plan(a_context(workspace_root), LISTING, a_lock(), STAGES)

    render = next(stage for stage in planned.plan.stage_plans if stage.stage == "render")
    assert render.blocked is None
