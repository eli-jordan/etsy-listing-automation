"""A canvas image is its layers drawn over a blank white square, with no template, colour or
scene of its own (layer editor spec, *Canvas images*). The worker is the fake (P6): it fills the
picture it is given."""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.config.media import CanvasMediaEntry
from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.run import preview_listing
from etsy_listings.core.engine.stages.render import RenderSnapshot, RenderStage, entry_image

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing
from tests.support.layer_doubles import FILLED

CANVAS = "canvas-1"
LAYERS = b"layers:\n- {id: el_1, type: text, text: Hi}\n"
STAGES = [RenderStage()]


@pytest.fixture
def ctx(workspace_root: Path, fake_layers: Path) -> RunContext:
    del fake_layers
    edit_listing(
        workspace_root,
        media=[
            {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
            {"id": CANVAS, "canvas": "square", "layers": f"./layers/{CANVAS}.yaml"},
        ],
    )
    path = workspace_root / "listings" / LISTING / "layers" / f"{CANVAS}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(LAYERS)
    return a_context(workspace_root)


def test_a_canvas_renders_its_layers_at_its_own_size_with_no_scene(
    ctx: RunContext, workspace_root: Path
) -> None:
    planned = build_plan(ctx, LISTING, a_lock(), STAGES)
    (render,) = planned.plan.stage_plans
    assert isinstance(render.snapshot, RenderSnapshot), render.blocked
    assert [s.template for s in render.snapshot.scenes] == ["flat-lay-01"]
    assert [(layer.entry, layer.scene) for layer in render.snapshot.layers] == [
        (CANVAS, "canvas/square")
    ]

    preview_listing(ctx, planned)
    lock = execute(ctx, build_plan(ctx, LISTING, a_lock(), STAGES), a_lock())

    listing = ctx.workspace.load_listing(LISTING)
    canvas = listing.media[1]
    assert isinstance(canvas, CanvasMediaEntry)
    rendered = entry_image(ctx.workspace, LISTING, listing, canvas)
    assert rendered == workspace_root / f".cache/layer-renders/{LISTING}/{CANVAS}.png"
    with Image.open(rendered) as png:
        assert png.size == (2048, 2048)
        assert png.getpixel((1, 1)) == tuple(FILLED["fill"])
    assert not any(p.will_run for p in build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans)


def test_editing_a_canvas_s_layers_renders_it_again(ctx: RunContext, workspace_root: Path) -> None:
    lock = execute(ctx, build_plan(ctx, LISTING, a_lock(), STAGES), a_lock())
    path = workspace_root / "listings" / LISTING / "layers" / f"{CANVAS}.yaml"
    path.write_bytes(b"layers:\n- {id: el_1, type: text, text: Bye}\n")

    (render,) = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans

    assert render.will_run
    assert f"render layers/{CANVAS}" in [a.description for a in render.actions]
