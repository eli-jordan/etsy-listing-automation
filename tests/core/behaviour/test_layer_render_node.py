"""A listing entry's layers rendered end to end by the real Node renderer (P6, ``layers_node``):
the image draws its sample's answer over its scene, and only an edit to a value it shows makes it
stale (technical design, *Tests* -> *Render stage*)."""

from __future__ import annotations

import json
import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest
from PIL import Image, ImageChops

from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages.render import RenderSnapshot, RenderStage
from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import LayerRenderer, using_renderer

from tests.support.browser import listing_yaml
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing, write_sample
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts
from tests.support.layer_scenes import FIXTURES

pytestmark = pytest.mark.layers_node

NAME = {"id": "name", "type": "text", "label": "Pet name", "fills": "name"}
ENTRY = "fl-ivory"
TEXT = (
    "layers:\n- {id: el_1, type: text, text: '{listing.sample.answer.name}', x: 240, y: 280,"
    " fontFamily: Pacifico, fontSize: 90, fill: '#d0103a'}\n"
)
STAGES = [RenderStage()]


@pytest.fixture
def ctx(workspace_root: Path, layer_renderer: LayerRenderer) -> Iterator[RunContext]:
    for sample, name in (("s1", "Rocky"), ("s2", "Bella")):
        _answer(workspace_root, sample, name)
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A pet called {name}.", "questions": [NAME]},
        media=[
            {
                "id": ENTRY,
                "template": "flat-lay-01",
                "colour": "ivory",
                "sample": {"id": "s1", "proof": "v1"},
                "layers": f"./layers/{ENTRY}.yaml",
            },
            {
                "id": "fl-black",
                "template": "flat-lay-01",
                "colour": "black",
                "sample": {"id": "s2", "proof": "v1"},
            },
        ],
    )
    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.parent.mkdir(parents=True)
    layers.write_bytes(TEXT.encode())
    fonts = workspace_root / ".cache" / "fonts"
    fonts.mkdir(parents=True)
    shutil.copyfile(FIXTURES / "Pacifico-Regular.ttf", fonts / "Pacifico-400.ttf")
    with using_renderer(layer_renderer):
        yield a_context(workspace_root)


def _answer(root: Path, sample: str, name: str) -> None:
    folder = root / "listings" / LISTING / "samples" / sample
    if not folder.is_dir():
        write_sample(root, sample, proofs={"v1": ("2026-12-01", (9, 9, 9))})
    record = json.loads((folder / "sample.json").read_bytes())
    record["answers"] = {"name": name}
    (folder / "sample.json").write_bytes(json.dumps(record).encode())


def _layer_states(ctx: RunContext, lock: Lockfile) -> list[str]:
    (render,) = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans
    assert isinstance(render.snapshot, RenderSnapshot), render.blocked
    return [layer.state for layer in render.snapshot.layers]


def test_the_entry_draws_its_samples_answer_over_its_scene(
    ctx: RunContext, workspace_root: Path
) -> None:
    lock = a_lock()
    execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    cache = workspace_root / ".cache"
    with (
        Image.open(cache / "layer-renders" / LISTING / f"{ENTRY}.png") as layered,
        Image.open(cache / "renders" / LISTING / "flat-lay-01" / "ivory" / "s1-v1.png") as scene,
    ):
        assert layered.size == scene.size
        changed = ImageChops.difference(layered.convert("RGB"), scene.convert("RGB")).getbbox()
    assert changed is not None
    left, top, right, bottom = changed
    assert (right - left, bottom - top) < scene.size  # only the text, not the whole picture


def test_only_an_edit_to_the_answer_it_shows_makes_it_stale(
    ctx: RunContext, workspace_root: Path
) -> None:
    lock = a_lock()
    lock = execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    _answer(workspace_root, "s2", "Daisy")
    assert _layer_states(ctx, lock) == ["cached"]

    _answer(workspace_root, "s1", "Max")
    assert _layer_states(ctx, lock) == ["stale"]


def test_an_image_showing_a_named_samples_proof_follows_the_gallery_entry_printing_it(
    ctx: RunContext, workspace_root: Path
) -> None:
    proofs = {"v1": ("2026-12-01", (200, 9, 9)), "v2": ("2026-12-02", (9, 9, 200))}
    write_sample(workspace_root, "s2", proofs=proofs)
    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.write_bytes(b'layers:\n- {id: el_1, type: image, src: "{listing.samples.s2.proof}"}\n')
    lock = a_lock()
    lock = execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)
    assert _layer_states(ctx, lock) == ["cached"]

    # Preferring v2 moves the entry to it, which is all that prints.
    write_sample(workspace_root, "s2", proofs=proofs, preferred="v2")
    media = listing_yaml(workspace_root)["media"]
    media[1]["sample"]["proof"] = "v2"
    edit_listing(workspace_root, media=media)

    assert _layer_states(ctx, lock) == ["stale"]


def test_locking_a_layer_leaves_the_image_as_it_is(ctx: RunContext, workspace_root: Path) -> None:
    lock = a_lock()
    lock = execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.write_bytes(TEXT.replace("id: el_1,", "id: el_1, locked: true,").encode())

    assert _layer_states(ctx, lock) == ["cached"]


def test_an_edit_to_a_hidden_layer_leaves_the_image_as_it_is(
    ctx: RunContext, workspace_root: Path
) -> None:
    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    hidden = TEXT + "- {id: el_2, type: text, text: Draft, fontFamily: Pacifico, visible: false}\n"
    layers.write_bytes(hidden.encode())
    lock = a_lock()
    lock = execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    layers.write_bytes(hidden.replace("Draft", "Another draft").encode())
    assert _layer_states(ctx, lock) == ["cached"]

    layers.write_bytes(hidden.replace("visible: false", "x: 300").encode())
    assert _layer_states(ctx, lock) == ["stale"]


def test_a_text_without_a_family_renders_in_montserrat_once_its_file_is_fetched(
    ctx: RunContext, workspace_root: Path
) -> None:
    """The core's default family is Montserrat: the render stage fetches its file (Google faked,
    serving the fixture TTF under that name) rather than refusing."""
    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.write_bytes(TEXT.replace(" fontFamily: Pacifico,", "").encode())
    google = FakeGoogleFonts(files={("Montserrat", 400): PACIFICO.read_bytes()})

    with google.client() as client, using_font_client(client):
        lock = a_lock()
        execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    fetched = workspace_root / ".cache" / "fonts" / "Montserrat-400.ttf"
    assert fetched.read_bytes() == PACIFICO.read_bytes()
    assert (workspace_root / ".cache" / "layer-renders" / LISTING / f"{ENTRY}.png").is_file()


def test_a_fluent_sticker_is_drawn_from_the_bundled_set(
    ctx: RunContext, workspace_root: Path
) -> None:
    layers = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.write_bytes(
        b"layers:\n- {id: el_1, type: art, src: 'sticker:fluent/red_heart', x: 400, y: 400,"
        b" width: 300, height: 300}\n"
    )
    lock = a_lock()
    execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)

    cache = workspace_root / ".cache"
    with (
        Image.open(cache / "layer-renders" / LISTING / f"{ENTRY}.png") as layered,
        Image.open(cache / "renders" / LISTING / "flat-lay-01" / "ivory" / "s1-v1.png") as scene,
    ):
        red, green, blue = layered.convert("RGB").getpixel((400, 400))
        assert scene.convert("RGB").getpixel((400, 400)) != (red, green, blue)
    assert red > 150  # the heart's red, at its centre
    assert green < 100
    assert blue < 120
