"""When each image's preview is made: a layered image as soon as its own scene's picture is
ready, scenes two at a time, layers one at a time, and what a stop or a failure leaves."""

from __future__ import annotations

import re
import threading
from collections import Counter
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path

import pytest

import etsy_listings.core.engine.stages.render as render_module
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.events import EnginePreviewRendered, EngineRunEvent
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.run import preview_listing
from etsy_listings.core.engine.stage import StageBlockedError
from etsy_listings.core.engine.stages.render import PREVIEW_WORKERS, RenderStage
from etsy_listings.core.layers.images import DrawableLayers

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing
from tests.support.layer_doubles import answer

WAIT = 20.0
"""How long a held step waits for what should happen meanwhile, before the test fails."""

Hook = Callable[[str], None]


def _gallery(root: Path, *entries: str, layered: tuple[str, ...]) -> RunContext:
    """One image per entry id: its colour, with ``-1`` after it when two show one scene."""
    media = []
    for entry in entries:
        image = {"id": entry, "template": "flat-lay-01", "colour": re.sub(r"-\d$", "", entry)}
        if entry in layered:
            path = root / "listings" / LISTING / "layers" / f"{entry}.yaml"
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"layers:\n- {id: t, type: text, text: Hello}\n")
            image["layers"] = f"./layers/{entry}.yaml"
        media.append(image)
    edit_listing(root, media=media)
    return a_context(root)


class Steps:
    """Runs ``on_scene``/``on_layers`` with the photo's or the entry's name as each starts, and
    keeps what was drawn and how many were in progress at once. ``layers_over`` is set when a
    layer drawing ends, however it ends."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.on_scene: Hook = lambda _name: None
        self.on_layers: Hook = lambda _name: None
        self.layers_over = threading.Event()
        self.drawn: list[str] = []
        self.most: Counter[str] = Counter()
        self._active: Counter[str] = Counter()
        self._lock = threading.Lock()
        load, draw = render_module.load_template_base, DrawableLayers.draw

        def loading(path: Path) -> object:
            with self._step("scene", path.stem):
                self.on_scene(path.stem)
                return load(path)

        def drawing(layers: DrawableLayers, base: Path, target: Path) -> None:
            entry = layers.layer_file.stem
            with self._step("layers", entry):
                self.on_layers(entry)
                try:
                    draw(layers, base, target)
                finally:
                    self.layers_over.set()

        monkeypatch.setattr(render_module, "load_template_base", loading)
        monkeypatch.setattr(DrawableLayers, "draw", drawing)

    @contextmanager
    def _step(self, kind: str, name: str) -> Iterator[None]:
        with self._lock:
            self._active[kind] += 1
            self.most[kind] = max(self.most[kind], self._active[kind])
            self.drawn.append(f"{kind} {name}")
        try:
            yield
        finally:
            with self._lock:
                self._active[kind] -= 1


@pytest.fixture
def steps(monkeypatch: pytest.MonkeyPatch) -> Steps:
    return Steps(monkeypatch)


def _happens(event: threading.Event, what: str) -> None:
    assert event.wait(WAIT), f"{what} never happened"


class Announced:
    """The sink of one preview run: which previews it was told of, and on which threads."""

    def __init__(self) -> None:
        self.names: list[str] = []
        self.threads: set[int] = set()

    def __call__(self, event: EngineRunEvent) -> None:
        if isinstance(event, EnginePreviewRendered):
            kind = "layers" if event.layers else "scene"
            self.names.append(f"{kind} {'+'.join(event.entries)}")
            self.threads.add(threading.get_ident())


def _preview(
    ctx: RunContext, sink: Announced, should_stop: Callable[[], bool] = lambda: False
) -> None:
    planned = build_plan(ctx, LISTING, a_lock(), [RenderStage()])
    preview_listing(ctx, planned, sink, should_stop=should_stop)


def test_a_layered_image_is_drawn_while_another_scene_is_still_rendering(
    workspace_root: Path, steps: Steps
) -> None:
    ctx = _gallery(workspace_root, "black", "ivory", layered=("ivory",))
    layers_drawn = threading.Event()
    steps.on_layers = lambda _entry: layers_drawn.set()
    steps.on_scene = lambda photo: (
        _happens(layers_drawn, "drawing the ivory layers") if photo == "black" else None
    )
    announced = Announced()

    _preview(ctx, announced)

    assert sorted(announced.names) == ["layers ivory", "scene black", "scene ivory"]
    assert announced.threads == {threading.get_ident()}


def test_a_slow_layer_drawing_does_not_hold_back_the_scenes(
    workspace_root: Path, steps: Steps
) -> None:
    ctx = _gallery(
        workspace_root, "ivory", "black", "blue-jean", "moss", layered=("ivory", "black")
    )
    last_scene = threading.Event()
    steps.on_scene = lambda photo: last_scene.set() if photo == "moss" else None
    steps.on_layers = lambda _entry: _happens(last_scene, "rendering the last scene")
    announced = Announced()

    _preview(ctx, announced)

    assert len(announced.names) == 6
    assert steps.most["scene"] <= PREVIEW_WORKERS
    assert steps.most["layers"] == 1


def test_a_scene_shared_by_a_layered_and_a_plain_image_is_rendered_once(
    workspace_root: Path, steps: Steps
) -> None:
    ctx = _gallery(workspace_root, "ivory-1", "ivory-2", layered=("ivory-1",))
    announced = Announced()

    _preview(ctx, announced)

    assert steps.drawn == ["scene ivory", "layers ivory-1"]
    assert announced.names == ["scene ivory-1+ivory-2", "layers ivory-1"]


def test_a_stop_once_a_scene_is_ready_leaves_its_layers_undrawn(
    workspace_root: Path, steps: Steps
) -> None:
    ctx = _gallery(workspace_root, "ivory", layered=("ivory",))
    announced = Announced()

    _preview(ctx, announced, should_stop=lambda: bool(announced.names))

    assert announced.names == ["scene ivory"]
    assert steps.drawn == ["scene ivory"]
    assert not list((workspace_root / ".cache" / "layer-previews").glob("**/*.png"))


def test_layers_that_fail_to_draw_leave_every_scene_previewed(
    workspace_root: Path, steps: Steps, fake_layers: Path
) -> None:
    """``ivory``'s layers fail while two scenes render and before the last starts."""
    answer(fake_layers, "render", {"ok": False, "error": "no picture x"})
    ctx = _gallery(workspace_root, "ivory", "black", "blue-jean", "moss", layered=("ivory", "moss"))
    steps.on_scene = lambda photo: (
        _happens(steps.layers_over, "drawing the ivory layers") if photo != "ivory" else None
    )
    announced = Announced()

    with pytest.raises(StageBlockedError, match=r"^Image 1: .*no picture x"):
        _preview(ctx, announced)

    assert sorted(announced.names) == [
        "scene black",
        "scene blue-jean",
        "scene ivory",
        "scene moss",
    ]
    assert [step for step in steps.drawn if step.startswith("layers")] == ["layers ivory"]
    assert len(list((workspace_root / ".cache" / "previews").glob("**/*.png"))) == 4


def test_each_rewrite_names_its_own_preview_whatever_order_the_images_are_in(
    workspace_root: Path,
) -> None:
    ctx = _gallery(workspace_root, "ivory", "black", "moss", layered=("ivory", "moss"))
    _preview(ctx, Announced())
    stage = RenderStage()
    (state,) = build_plan(ctx, LISTING, a_lock(), [stage]).states
    desired = state.desired
    turned = replace(desired, works=desired.works[::-1], layers=desired.layers[::-1])

    rewrites = stage.rewrites(ctx, turned, None)

    assert rewrites == stage.rewrites(ctx, desired, None)
    kinds = {"renders": "previews", "layer-renders": "layer-previews"}
    cache = workspace_root / ".cache"
    assert len(rewrites) == 5
    for output, preview in rewrites.items():
        assert preview is not None
        kind, *folders = output.relative_to(cache).parent.parts
        assert preview.relative_to(cache).parent.parts == (kinds[kind], *folders)
        assert preview.name.startswith(f"{output.stem}-")
