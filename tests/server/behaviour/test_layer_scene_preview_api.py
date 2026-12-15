"""``GET /api/listings/{name}/scene-preview?entry=…&layers=1`` composites the entry's layers over
its scene (technical design, *API*). The worker is the fake, filling the canvas (P6)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.layer_doubles import FILLED, INSPECTED, answer

ENTRY = "flat-lay-01-ivory"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": f"./layers/{ENTRY}.yaml"},
]
FILL = tuple(FILLED["fill"][:3])


@pytest.fixture(autouse=True)
def _layered(workspace_root: Path) -> None:
    edit_listing(workspace_root, media=GALLERY)
    path = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    path.parent.mkdir(parents=True)
    path.write_bytes(b"layers:\n- {id: el_1, type: text, text: Hi}\n")


def _ask(client: TestClient, **params: str) -> Response:
    return client.get(f"/api/listings/{LISTING}/scene-preview", params=params)


def _picture(client: TestClient, **params: str) -> Image.Image:
    response = _ask(client, **params)
    assert response.status_code == 200, response.text
    return Image.open(BytesIO(response.content)).convert("RGB")


def test_layers_1_draws_the_entrys_layers_over_its_scene(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}

    bare = _picture(client, **scene)
    layered = _picture(client, **scene, layers="1")

    assert layered.size == bare.size
    assert layered.getpixel((3, 3)) == FILL
    assert bare.getpixel((3, 3)) != FILL


def test_the_editor_scale_draws_at_full_size_then_shrinks(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "scale": "editor"}

    picture = _picture(client, **scene, layers="1")

    assert max(abs(a - b) for a, b in zip(picture.getpixel((3, 3)), FILL, strict=True)) <= 3


def test_an_entry_without_layers_is_its_scene(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"}

    assert _picture(client, **scene, layers="1").tobytes() == _picture(client, **scene).tobytes()


@pytest.mark.parametrize(
    ("op", "reply"),
    [
        pytest.param("render", {"ok": False, "error": "no canvas"}, id="the renderer fails"),
        pytest.param(
            "issues",
            {**INSPECTED, "issues": [{"level": "error", "message": "no canvas", "node": "el_1"}]},
            id="the layers have a problem",
        ),
    ],
)
def test_layers_that_cannot_be_drawn_are_refused_and_not_passed_off_as_drawn(
    client: TestClient, fake_layers: Path, op: str, reply: dict[str, Any]
) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}
    answer(fake_layers, op, reply)

    refused = _ask(client, **scene, layers="1")

    assert refused.status_code == 422, refused.text
    assert "no canvas" in refused.json()["detail"]
    assert "etag" not in refused.headers
    assert _picture(client, **scene).size


def test_layers_are_drawn_again_once_the_renderer_works(
    client: TestClient, fake_layers: Path
) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "layers": "1"}
    answer(fake_layers, "render", {"ok": False, "error": "no canvas"})
    assert _ask(client, **scene).status_code == 422

    answer(fake_layers, "render", FILLED)

    assert _picture(client, **scene).getpixel((3, 3)) == FILL
