"""``POST /api/stickers``: the seller's own stickers (technical design, *Stickers*)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image


def _picture(colour: str, kind: str = "PNG") -> bytes:
    data = BytesIO()
    Image.new("RGB", (30, 10), colour).save(data, kind)
    return data.getvalue()


RED, BLUE = _picture("red"), _picture("blue")


def _upload(client: TestClient, name: str, data: bytes, **params: object) -> Any:
    return client.post("/api/stickers", params=params, files={"file": (name, data)})


def test_an_uploaded_sticker_is_listed_first_and_layers_can_draw_it(
    client: TestClient, workspace_root: Path
) -> None:
    response = _upload(client, "loop arrow.png", RED)

    arrow = {"src": "stickers/loop arrow.png", "label": "loop arrow", "uploaded": True}
    assert response.status_code == 200
    assert response.json() == arrow
    assert (workspace_root / "stickers" / "loop arrow.png").read_bytes() == RED
    listed = client.get("/api/stickers").json()
    assert listed[0] == arrow
    assert not any(sticker["uploaded"] for sticker in listed[1:])
    assert client.get("/api/layer-picture", params={"src": arrow["src"]}).content == RED


def test_a_sticker_is_never_offered_to_a_gallery(client: TestClient) -> None:
    _upload(client, "arrow.png", RED)

    assert client.get("/api/common-media").json() == []


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("arrow.svg", b"<svg/>"),
        ("arrow.png", b"<svg/>"),
        ("arrow.png", _picture("red", "JPEG")),
        ("..\\arrow.png", RED),
        ("", RED),
    ],
)
def test_anything_but_a_plainly_named_png_is_refused(
    client: TestClient, workspace_root: Path, name: str, data: bytes
) -> None:
    assert _upload(client, name, data).status_code == 422
    assert not (workspace_root / "stickers").exists()


def test_a_taken_name_asks_before_replacing(client: TestClient, workspace_root: Path) -> None:
    _upload(client, "arrow.png", RED)
    components = workspace_root / "graphic-components"
    components.mkdir(exist_ok=True)
    (components / "badge.yaml").write_bytes(
        b"name: Badge\nsize: [400, 400]\nvariables:\n"
        b"  icon: {label: Icon, kind: image, default: stickers/arrow.png}\nelements: []\n"
    )

    assert _upload(client, "arrow.png", RED).status_code == 200
    assert _upload(client, "arrow.png", BLUE).json() == {
        "detail": "stickers/arrow.png already holds another file",
        "name": "arrow.png",
        "suggestion": "arrow-2.png",
        "used_by": [],
        "components": ["badge"],
    }
    assert _upload(client, "arrow.png", BLUE, overwrite=True).status_code == 200
    assert (workspace_root / "stickers" / "arrow.png").read_bytes() == BLUE
