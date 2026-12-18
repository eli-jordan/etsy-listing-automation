"""Canvas images through the listings API (layer editor spec, *Canvas images*): a gallery entry
drawn only by its layers on a blank 2048 square, with no template, colour or sample. The worker
is the fake (P6), filling the picture it is given."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample
from tests.support.layer_doubles import FILLED
from tests.support.workspace_files import read_workspace_yaml

URL = f"/api/listings/{LISTING}"
FILL = tuple(FILLED["fill"][:3])
LAYERS = {"layers": [{"id": "el_1", "type": "text", "text": "Hi"}], "version": "absent"}


def _patch(client: TestClient, patch: dict[str, Any]) -> dict[str, Any]:
    response = client.patch(URL, json=patch)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    assert body["field_errors"] == {}, body["field_errors"]
    return body


def _gallery_issues(body: dict[str, Any]) -> list[str]:
    return [issue["message"] for issue in body["issues"] if issue["where"] == "Listing Images"]


def _written_media(root: Path) -> list[Any]:
    media: list[Any] = read_workspace_yaml(root / "listings" / LISTING / "listing.yaml")["media"]
    return media


def _draw(client: TestClient, entry: str) -> None:
    response = client.put(f"{URL}/layers/{entry}", json=LAYERS)
    assert response.status_code in (200, 204), response.text


def _picture(client: TestClient, entry: str, **params: str) -> Image.Image:
    response = client.get(f"{URL}/canvas-preview", params={"entry": entry, **params})
    assert response.status_code == 200, response.text
    return Image.open(BytesIO(response.content)).convert("RGB")


def test_a_new_canvas_gets_an_id_and_blocks_deploy_until_it_has_layers(
    client: TestClient, workspace_root: Path
) -> None:
    body = _patch(client, {"media": ["./front.png", {"canvas": "square"}]})

    assert _written_media(workspace_root) == ["./front.png", {"id": "canvas", "canvas": "square"}]
    assert _gallery_issues(body) == [
        "Image 2 is a blank canvas. Open it in the image editor and add layers, or remove it."
    ]
    blank = _picture(client, "canvas")
    assert blank.size == (2048, 2048)
    assert blank.getpixel((5, 5)) == (255, 255, 255)


def test_a_canvas_with_layers_is_drawn_and_deploys(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [{"canvas": "square"}]})

    _draw(client, "canvas")

    assert _written_media(workspace_root) == [
        {"id": "canvas", "canvas": "square", "layers": "./layers/canvas.yaml"}
    ]
    assert _gallery_issues(client.get(URL).json()) == []
    drawn = _picture(client, "canvas")
    assert drawn.size == (2048, 2048)
    assert drawn.getpixel((5, 5)) == FILL
    versions = client.get(URL).json()["picture_versions"]["canvas"]
    assert versions["layered"]
    # What the image editor draws the layers over: the canvas without them.
    assert _picture(client, "canvas", layers="0").getpixel((5, 5)) == (255, 255, 255)


def test_the_layer_editor_reads_a_canvas_as_a_square_with_no_colour(client: TestClient) -> None:
    _patch(client, {"media": [{"canvas": "square"}]})

    context = client.get(f"{URL}/layers/canvas/context").json()

    assert context["context"]["image"] == {"width": 2048, "height": 2048}


def test_a_custom_listing_s_canvas_needs_no_sample(
    client: TestClient, workspace_root: Path
) -> None:
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01T10:00:00Z", (9, 9, 9))})
    edit_listing(workspace_root, kind="custom", custom={"brief": "A {subject}."})
    _patch(client, {"media": [{"canvas": "square"}]})
    _draw(client, "canvas")

    assert _gallery_issues(client.get(URL).json()) == []


@pytest.mark.parametrize("colour", ["black", "ivory"])
def test_removing_a_colour_keeps_every_canvas(
    client: TestClient, workspace_root: Path, colour: str
) -> None:
    _patch(client, {"media": [{"canvas": "square"}]})

    _patch(client, {"colors": [c for c in ("black", "ivory") if c != colour]})

    assert _written_media(workspace_root) == [{"id": "canvas", "canvas": "square"}]


def test_a_canvas_preview_for_a_mockup_entry_is_missing(client: TestClient) -> None:
    _patch(client, {"media": [{"template": "flat-lay-01", "colour": "black"}]})

    response = client.get(f"{URL}/canvas-preview", params={"entry": "flat-lay-01-black"})

    assert response.status_code == 404
