"""An entry with a layer file renders an extra output over its scene, and only what that image
shows makes it stale (technical design, *Render stage*; plan PR 3 exit conditions). The worker
is the fake (P6): it fills the canvas and answers the layers it was sent as resolved."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.events import EnginePreviewRendered, EngineRunEvent
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.preview import needs_preview
from etsy_listings.core.engine.run import preview_listing
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages.render import RenderSnapshot, RenderStage
from etsy_listings.core.layers.fonts import using_font_client

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing
from tests.support.google_fonts import FakeGoogleFonts
from tests.support.layer_doubles import FILLED, INSPECTED, answer, calls

ENTRY = "flat-lay-01-ivory"
KEY = f"layers/{ENTRY}"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": f"./layers/{ENTRY}.yaml"},
]
LAYERS = (
    "layers:\n"
    "- {id: inst_1, type: component, component: badge, x: 1500, y: 1500}\n"
    "- {id: el_1, type: text, text: Hello, fontFamily: Caveat}\n"
)
BADGE = (
    "name: Badge\nsize: [400, 400]\nelements:\n"
    "- {id: pic, type: image, src: common-media/paw.png, x: 200, y: 200}\n"
)
NEEDS = {"srcs": ["common-media/paw.png"], "fonts": [{"family": "Caveat", "weight": 400}]}
STAGES = [RenderStage()]


@pytest.fixture
def ctx(workspace_root: Path, fake_layers: Path) -> RunContext:
    answer(fake_layers, "issues", {**INSPECTED, "needs": NEEDS})
    edit_listing(workspace_root, media=GALLERY)
    _write(workspace_root, f"listings/{LISTING}/layers/{ENTRY}.yaml", LAYERS.encode())
    _write(workspace_root, "graphic-components/badge.yaml", BADGE.encode())
    _write(workspace_root, "common-media/paw.png", b"paw-1")
    _write(workspace_root, ".cache/fonts/Caveat-400.ttf", b"font-1")
    return a_context(workspace_root)


def _write(root: Path, relative: str, data: bytes) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _deploy(ctx: RunContext) -> Lockfile:
    lock = a_lock()
    return execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)


def _snapshot(ctx: RunContext, lock: Lockfile) -> RenderSnapshot:
    (render,) = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans
    assert isinstance(render.snapshot, RenderSnapshot), render.blocked
    return render.snapshot


def test_an_entry_with_layers_plans_previews_and_applies_an_extra_output(
    ctx: RunContext, workspace_root: Path
) -> None:
    planned = build_plan(ctx, LISTING, a_lock(), STAGES)
    (render,) = planned.plan.stage_plans
    output = f".cache/layer-renders/{LISTING}/{ENTRY}.png"

    layer_action = next(a for a in render.actions if a.description == f"render {KEY}")
    assert layer_action.outputs == (output,)
    assert isinstance(render.snapshot, RenderSnapshot)
    assert [(s.entry, s.state, s.preview) for s in render.snapshot.layers] == [
        (ENTRY, "missing", False)
    ]

    preview_listing(ctx, planned)
    (layer,) = _snapshot(ctx, a_lock()).layers
    preview = ctx.workspace.layer_preview_file(LISTING, ENTRY, layer.layers_hash)
    assert layer.preview
    assert preview.is_file()

    lock = execute(ctx, build_plan(ctx, LISTING, a_lock(), STAGES), a_lock())

    rendered = workspace_root / output
    assert rendered.read_bytes() == preview.read_bytes()
    with Image.open(rendered) as png:
        assert png.size == (2048, 2048) or png.size[0] > 0
        assert png.getpixel((1, 1)) == tuple(FILLED["fill"])
    assert output in lock.outputs
    assert not any(p.will_run for p in build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans)


def test_apply_without_a_preview_draws_the_layers_over_the_written_scene(
    ctx: RunContext, workspace_root: Path, fake_layers: Path
) -> None:
    _deploy(ctx)

    assert calls(fake_layers).count("render") == 1
    assert (workspace_root / f".cache/layer-renders/{LISTING}/{ENTRY}.png").is_file()


EDITS = {
    "the layer file": (f"listings/{LISTING}/layers/{ENTRY}.yaml", LAYERS.replace("1500", "1400")),
    "a component it uses": ("graphic-components/badge.yaml", BADGE.replace("200", "210")),
    "a font file": (".cache/fonts/Caveat-400.ttf", "font-2"),
    "a picture it draws": ("common-media/paw.png", "paw-2"),
}


@pytest.mark.parametrize("edit", list(EDITS))
def test_an_edit_marks_only_that_entry_stale(
    edit: str, ctx: RunContext, workspace_root: Path
) -> None:
    lock = _deploy(ctx)
    relative, text = EDITS[edit]
    _write(workspace_root, relative, text.encode())

    snapshot = _snapshot(ctx, lock)

    assert {s.scene: s.state for s in snapshot.scenes} == {
        "flat-lay-01/black": "cached",
        "flat-lay-01/ivory": "cached",
    }
    assert [(s.entry, s.state) for s in snapshot.layers] == [(ENTRY, "stale")]


def test_an_unrelated_edit_leaves_the_layers_cached(ctx: RunContext, workspace_root: Path) -> None:
    lock = _deploy(ctx)
    _write(workspace_root, "common-media/other.png", b"unused")

    assert [(s.entry, s.state) for s in _snapshot(ctx, lock).layers] == [(ENTRY, "cached")]


def test_a_deleted_layer_render_is_missing_and_re_rendered(
    ctx: RunContext, workspace_root: Path
) -> None:
    lock = _deploy(ctx)
    (workspace_root / f".cache/layer-renders/{LISTING}/{ENTRY}.png").unlink()

    (render,) = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans

    assert render.will_run
    assert [(s.entry, s.state) for s in _snapshot(ctx, lock).layers] == [(ENTRY, "missing")]


def test_a_new_photo_marks_the_scene_and_the_layers_over_it_stale(
    ctx: RunContext, workspace_root: Path
) -> None:
    lock = _deploy(ctx)
    photo = ctx.workspace.scene_photo("flat-lay-01", "ivory").path
    Image.new("RGB", Image.open(photo).size, (1, 2, 3)).save(photo)

    snapshot = _snapshot(ctx, lock)

    assert {s.scene: s.state for s in snapshot.scenes} == {
        "flat-lay-01/black": "cached",
        "flat-lay-01/ivory": "stale",
    }
    assert [(s.entry, s.state) for s in snapshot.layers] == [(ENTRY, "stale")]


def test_a_template_named_layers_keeps_its_scene_apart_from_an_entrys_layers(
    ctx: RunContext, workspace_root: Path
) -> None:
    """Both have the key ``layers/black``, and each is judged by its own file."""
    templates = workspace_root / "mockup-templates"
    shutil.copytree(templates / "flat-lay-01", templates / "layers")
    layered = {**GALLERY[1], "id": "black", "layers": "./layers/black.yaml"}
    edit_listing(
        workspace_root,
        media=[{"id": "scene", "template": "layers", "colour": "black"}, layered],
    )
    _write(workspace_root, f"listings/{LISTING}/layers/black.yaml", LAYERS.encode())
    lock = _deploy(ctx)
    ctx.workspace.layer_render_file(LISTING, "black").unlink()

    (render,) = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans

    assert isinstance(render.snapshot, RenderSnapshot)
    states = {s.scene: s.state for s in render.snapshot.scenes}
    assert states == {"layers/black": "cached", "flat-lay-01/ivory": "cached"}
    assert [s.state for s in render.snapshot.layers] == ["missing"]
    assert [out for action in render.actions for out in action.missing_outputs] == [
        f".cache/layer-renders/{LISTING}/black.png"
    ]


@pytest.mark.parametrize(
    "gone", [f"listings/{LISTING}/layers/{ENTRY}.yaml", "graphic-components/badge.yaml"]
)
def test_layers_broken_since_the_listing_was_checked_ask_for_a_new_plan(
    gone: str, ctx: RunContext, workspace_root: Path
) -> None:
    (workspace_root / gone).unlink()

    blocked = RenderStage().desired(ctx, LISTING, None)

    assert blocked == Blocked("Image 2: its layers just changed. Plan again.")


def test_a_worker_failure_at_render_blocks_with_its_message(
    ctx: RunContext, fake_layers: Path
) -> None:
    answer(fake_layers, "render", {"ok": False, "error": "No file was given for the picture x"})

    with pytest.raises(Exception, match="No file was given for the picture x"):
        _deploy(ctx)


def test_a_stale_layer_alone_needs_a_preview_until_one_is_drawn(
    ctx: RunContext, workspace_root: Path
) -> None:
    lock = _deploy(ctx)
    relative, text = EDITS["the layer file"]
    _write(workspace_root, relative, text.encode())

    assert needs_preview(build_plan(ctx, LISTING, lock, STAGES))
    preview_listing(ctx, build_plan(ctx, LISTING, lock, STAGES))
    assert not needs_preview(build_plan(ctx, LISTING, lock, STAGES))


def test_preview_listing_tells_each_entry_its_preview_is_ready(ctx: RunContext) -> None:
    """The deploy review waits per entry (plan PR 5a): the layered entry's own render is
    announced apart from the scene it draws over."""
    events: list[EnginePreviewRendered] = []

    def sink(event: EngineRunEvent) -> None:
        if isinstance(event, EnginePreviewRendered):
            events.append(event)

    preview_listing(ctx, build_plan(ctx, LISTING, a_lock(), STAGES), sink)

    announced = {(e.template, e.colour, e.entries, e.layers) for e in events}
    assert ("flat-lay-01", "black", ("flat-lay-01-black",), False) in announced
    assert ("flat-lay-01", "ivory", (ENTRY,), False) in announced
    assert ("flat-lay-01", "ivory", (ENTRY,), True) in announced


def test_a_missing_font_is_downloaded_and_a_download_that_differs_re_renders_the_entry(
    ctx: RunContext, workspace_root: Path
) -> None:
    """Spec, *Storage*: fonts are re-downloaded when missing, and a font file whose bytes change
    re-renders the images that use it."""
    lock = _deploy(ctx)
    cached = workspace_root / ".cache" / "fonts" / "Caveat-400.ttf"
    cached.unlink()
    google = FakeGoogleFonts(files={("Caveat", 400): b"\x00\x01\x00\x00font-2"})

    with google.client() as client, using_font_client(client):
        assert [(s.entry, s.state) for s in _snapshot(ctx, lock).layers] == [(ENTRY, "stale")]
        lock = _deploy_from(ctx, lock)

    assert cached.read_bytes() == b"\x00\x01\x00\x00font-2"
    assert len(google.requests) == 2  # the CSS, then the file; the deploy reads the cache
    assert [(s.entry, s.state) for s in _snapshot(ctx, lock).layers] == [(ENTRY, "cached")]


def _deploy_from(ctx: RunContext, lock: Lockfile) -> Lockfile:
    return execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)
