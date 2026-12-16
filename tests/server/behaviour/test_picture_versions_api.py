"""``picture_versions`` in a listing's answer: each gallery mockup's, bare and with its layers.
A page puts one in the picture's address, so it changes with everything the picture shows and
with nothing else."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.render.positions import Pose, compose
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, listing_file, set_copy, write_design, write_sample
from tests.support.layer_doubles import INSPECTED, answer, calls

PLAIN, LAYERED = "flat-lay-01-black", "flat-lay-01-ivory"
GALLERY: list[dict[str, Any]] = [
    {"id": PLAIN, "template": "flat-lay-01", "colour": "black"},
    {
        "id": LAYERED,
        "template": "flat-lay-01",
        "colour": "ivory",
        "layers": f"./layers/{LAYERED}.yaml",
    },
]
TEXT = b"layers:\n- {id: el_1, type: text, text: Hi}\n"
BADGED = TEXT + b"- {id: inst_1, type: component, component: badge, x: 1, y: 1}\n"
TEMPLATE = "mockup-templates/flat-lay-01"
Versions = dict[str, dict[str, str | None]]


def _write(root: Path, relative: str, data: bytes) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _append(root: Path, relative: str, data: bytes) -> None:
    _write(root, relative, (root / relative).read_bytes() + data)


def _layers(root: Path, data: bytes) -> None:
    _write(root, f"listings/{LISTING}/layers/{LAYERED}.yaml", data)


def _component(root: Path, name: str) -> None:
    badge = f"name: {name}\nsize: [400, 400]\nelements: []\n"
    _write(root, "graphic-components/badge.yaml", badge.encode())


def _move(root: Path) -> None:
    workspace = Workspace.discover(root_override=root)
    box = template_state(workspace, "flat-lay-01").require().bounding_box
    moved = [point.model_dump() for point in compose(box, Pose(scale=0.9))]
    edit_listing(root, template_positions={"flat-lay-01": {"bounding_box": moved}})


@pytest.fixture
def root(workspace_root: Path, fake_layers: Path) -> Path:
    edit_listing(workspace_root, media=GALLERY)
    _layers(workspace_root, BADGED)
    _component(workspace_root, "Badge")
    _write(workspace_root, "common-media/paw.png", b"paw")
    _write(workspace_root, ".cache/fonts/Caveat-400.ttf", b"font")
    needs = {"srcs": ["common-media/paw.png"], "fonts": [{"family": "Caveat", "weight": 400}]}
    answer(fake_layers, "issues", {**INSPECTED, "needs": needs})
    return workspace_root


def _versions(client: TestClient) -> Versions:
    response = client.get(f"/api/listings/{LISTING}")
    assert response.status_code == 200, response.text
    found: Versions = response.json()["picture_versions"]
    return found


def _changed(before: Versions, after: Versions) -> set[tuple[str, str]]:
    return {(e, of) for e in before for of in before[e] if before[e][of] != after[e][of]}


PLAIN_SCENE, SCENE, WITH_LAYERS = (PLAIN, "scene"), (LAYERED, "scene"), (LAYERED, "layered")
EVERY = {PLAIN_SCENE, SCENE, WITH_LAYERS}

EDITS: dict[str, tuple[Callable[[Path], object], set[tuple[str, str]]]] = {
    "the design": (lambda root: write_design(root, (40, 40)), EVERY),
    "the design's position": (_move, EVERY),
    "the template": (lambda root: _append(root, f"{TEMPLATE}/template.yaml", b"\n"), EVERY),
    "one colour's photo": (
        lambda root: _append(root, f"{TEMPLATE}/ivory.png", b"\n"),
        {SCENE, WITH_LAYERS},
    ),
    "the layer file": (lambda root: _layers(root, BADGED.replace(b"Hi", b"Bye")), {WITH_LAYERS}),
    "a component": (lambda root: _component(root, "Five-point star"), {WITH_LAYERS}),
    "a picture": (lambda root: _write(root, "common-media/paw.png", b"paw-2"), {WITH_LAYERS}),
    "a font": (lambda root: _write(root, ".cache/fonts/Caveat-400.ttf", b"font-2"), {WITH_LAYERS}),
    "layers that broke": (lambda root: _layers(root, b"layers: ["), {WITH_LAYERS}),
    "the title": (lambda root: set_copy(root, title="New", description="Words"), set()),
    "the brief": (lambda root: edit_listing(root, brief="Another"), set()),
    "another template": (
        lambda root: _append(root, "mockup-templates/colour-chart-01/template.yaml", b"\n"),
        set(),
    ),
    "listing.yaml written again": (lambda root: listing_file(root).touch(), set()),
    "an unused picture": (lambda root: _write(root, "common-media/cat.png", b"cat"), set()),
}


@pytest.mark.parametrize("edited", list(EDITS))
def test_a_version_changes_with_what_its_picture_shows(
    client: TestClient, root: Path, edited: str
) -> None:
    edit, changed = EDITS[edited]
    before = _versions(client)

    edit(root)

    assert _changed(before, _versions(client)) == changed


def test_only_an_image_with_layers_has_a_layered_version_and_none_is_drawn(
    client: TestClient, root: Path, fake_layers: Path
) -> None:
    edit_listing(root, media=[*GALLERY, "common-media/paw.png"])

    versions = _versions(client)

    assert set(versions) == {PLAIN, LAYERED}
    assert versions[PLAIN]["layered"] is None
    assert versions[LAYERED]["layered"] is not None
    assert "render" not in calls(fake_layers)


def test_a_sample_whose_proof_was_made_again_under_the_same_id_is_a_new_picture(
    client: TestClient, workspace_root: Path
) -> None:
    def make(size: int) -> None:
        folder = write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01", (200, 40, 40))})
        _append(folder, "proofs/v1.png", b"\0" * size)

    make(1)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-01", (40, 200, 40))})
    entry = {"id": PLAIN, "template": "flat-lay-01", "colour": "black"}
    edit_listing(
        workspace_root,
        kind="custom",
        design={},
        media=[{**entry, "sample": {"id": "s1", "proof": "v1"}}],
    )
    first = _versions(client)
    assert _versions(client) == first

    make(2)
    again = _versions(client)
    edit_listing(workspace_root, media=[{**entry, "sample": {"id": "s2", "proof": "v1"}}])
    other = _versions(client)

    assert len({versions[PLAIN]["scene"] for versions in (first, again, other)}) == 3
