"""``GET /api/listings/{name}/scene-preview?entry=…&layers=1`` composites the entry's layers over
its scene (technical design, *API*). The worker is the fake, filling the canvas (P6)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.layer_doubles import FILLED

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


def _picture(client: TestClient, **params: str) -> Image.Image:
    response = client.get(f"/api/listings/{LISTING}/scene-preview", params=params)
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
