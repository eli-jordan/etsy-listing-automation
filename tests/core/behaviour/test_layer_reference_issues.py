"""Reference problems the core finds block deploy, worded as the spec's *References* messages
with the gallery position (technical design, *Validation*; P7: warnings block like errors).
The worker is the fake replaying the core's recorded answers (P6)."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.listing_reads import read_listing
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages import STAGES
from etsy_listings.core.layers.renderer import LayerRenderer
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing
from tests.support.layer_doubles import INSPECTED, answer, calls

ENTRY = "flat-lay-01-ivory"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": f"./layers/{ENTRY}.yaml"},
]
MISSING = {
    "level": "warning",
    "node": "el_1",
    "code": "missing",
    "path": "listing.sample.answer.name",
    "label": "Pet name",
    "message": "Pet name has no value on this listing",
}
UNKNOWN = {
    "level": "error",
    "node": "el_1",
    "code": "unknown",
    "path": "listing.nope",
    "label": "listing.nope",
    "message": "Unknown reference {listing.nope}",
}
NAMES = {"el_1": "Hi Pet name", "el_2": "Caption", "inst_1": "Round badge"}
SHOWING = [{"id": "el_2", "src": "common-media/gone.png"}]
SHOWING += [{"id": "inst_1", "children": [{"id": "inst_1/icon", "src": "common-media/gone.png"}]}]
CASES = {
    "a missing value (warning)": (
        {**INSPECTED, "issues": [MISSING]},
        "Image 2: Pet name has no value on this listing (layer “Hi Pet name”).",
    ),
    "one problem in two layers": (
        {**INSPECTED, "issues": [MISSING, {**MISSING, "node": "inst_1"}, MISSING]},
        "Image 2: Pet name has no value on this listing (layers “Hi Pet name” and “Round badge”).",
    ),
    "an unknown reference (error)": (
        {**INSPECTED, "issues": [UNKNOWN]},
        "Image 2: Unknown reference {listing.nope} (layer “Hi Pet name”).",
    ),
    "a font not in the cache that can't be downloaded": (
        {**INSPECTED, "needs": {"srcs": [], "fonts": [{"family": "Caveat", "weight": 400}]}},
        "Image 2: The font Caveat (weight 400) isn't in the font cache: Google Fonts couldn't be"
        " reached",
    ),
    "a picture not in the workspace": (
        {
            "ok": True,
            "issues": [],
            "needs": {"srcs": ["common-media/gone.png"], "fonts": []},
            "resolved": SHOWING,
        },
        "Image 2: the picture common-media/gone.png isn't in the workspace "
        "(layers “Caption” and “Round badge”).",
    ),
    "a sticker the app doesn't bundle": (
        {**INSPECTED, "needs": {"srcs": ["sticker:fluent/nope"], "fonts": []}},
        "Image 2: the sticker sticker:fluent/nope isn't bundled with the app.",
    ),
    "a worker that fails": (
        {"crash": "konva exploded"},
        "Image 2: The layer renderer stopped unexpectedly: konva exploded.",
    ),
}


def _layered(root: Path) -> None:
    edit_listing(root, media=GALLERY)
    path = root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        b"layers:\n- {id: el_1, type: text, text: 'Hi {listing.sample.answer.name}'}\n"
    )


def _blocking(root: Path) -> list[str]:
    view = read_listing(Workspace.discover(root_override=root), LISTING, etsy_states=lambda ids: {})
    return [i.message for i in view.issues if (i.severity, i.tab) == ("block", "images")]


def _render_blocked(root: Path) -> str:
    planned = build_plan(a_context(root), LISTING, a_lock(), STAGES)
    render = next(stage for stage in planned.plan.stage_plans if stage.stage == "render")
    return str(render.blocked)


@pytest.mark.parametrize("case", list(CASES))
def test_each_reference_problem_blocks_deploy_with_the_specs_message(
    case: str, workspace_root: Path, fake_layers: Path
) -> None:
    reply, message = CASES[case]
    answer(fake_layers, "issues", {**reply, "names": NAMES})
    _layered(workspace_root)

    (found,) = _blocking(workspace_root)
    assert found.startswith(message), found
    assert _render_blocked(workspace_root).startswith(message)


def test_an_unchanged_listing_validates_again_without_asking_the_worker(
    workspace_root: Path, fake_layers: Path
) -> None:
    _layered(workspace_root)
    _blocking(workspace_root)
    asked = calls(fake_layers).count("issues")

    _blocking(workspace_root)
    _render_blocked(workspace_root)

    assert asked == 1
    assert calls(fake_layers).count("issues") == 1


def test_a_listing_without_layers_never_starts_the_worker(
    workspace_root: Path, fake_layers: Path
) -> None:
    def refuse() -> list[str]:
        raise AssertionError("the layer renderer started")

    from etsy_listings.core.layers.renderer import using_renderer

    with LayerRenderer(refuse, identity=refuse) as renderer, using_renderer(renderer):
        assert _blocking(workspace_root) == []
        planned = build_plan(a_context(workspace_root), LISTING, a_lock(), STAGES)

    assert all(not stage.blocked for stage in planned.plan.stage_plans if stage.stage == "render")


def test_a_bundled_sticker_resolves_without_a_problem(
    workspace_root: Path, fake_layers: Path
) -> None:
    """``sticker:fluent/<name>`` is drawn from the app's own Fluent Emoji set, not the workspace."""
    answer(
        fake_layers,
        "issues",
        {**INSPECTED, "needs": {"srcs": ["sticker:fluent/red_heart"], "fonts": []}},
    )
    _layered(workspace_root)

    assert _blocking(workspace_root) == []
