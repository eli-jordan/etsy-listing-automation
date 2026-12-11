"""The scene preview drawing a gallery entry's overlays (technical design, *Preview*)."""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample

URL = f"/api/listings/{LISTING}"
PET_PHOTO = Path(__file__).parents[2] / "fixtures" / "render" / "pet-photo.png"
CUSTOM: dict[str, Any] = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
}
SAMPLE = {"id": "s2", "proof": "v1"}
SCENE = {"template": "flat-lay-01", "colour": "black"}


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))})
    write_sample(
        workspace_root,
        "s2",
        proofs={"v1": ("2026-12-02T10:00:00Z", (40, 40, 200))},
        photo=PET_PHOTO,
    )
    edit_listing(workspace_root, kind="custom", custom=CUSTOM, media=[_mockup()])
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _polaroid(image: dict[str, Any], **fields: Any) -> dict[str, Any]:
    return {"type": "polaroid", "image": image, **fields}


def _mockup(*overlays: dict[str, Any]) -> dict[str, Any]:
    entry: dict[str, Any] = {"id": "flat-lay-01-black", **SCENE, "sample": SAMPLE}
    if overlays:
        entry["overlays"] = list(overlays)
    return entry


def _entry(*overlays: dict[str, Any]) -> str:
    return json.dumps({"sample": SAMPLE, "overlays": list(overlays)})


def _preview(client: TestClient, entry: str, **headers: str) -> Any:
    return client.get(f"{URL}/scene-preview", params={**SCENE, "entry": entry}, headers=headers)


def _pixels(png: bytes) -> bytes:
    with Image.open(io.BytesIO(png)) as image:
        return image.convert("RGB").tobytes()


def test_the_scene_preview_draws_the_entrys_overlays(client: TestClient) -> None:
    plain = _preview(client, _entry())
    overlaid = _preview(client, _entry(_polaroid({"sample_photo": "s2"}, caption="your photo")))

    assert overlaid.status_code == 200, overlaid.text
    assert _pixels(overlaid.content) != _pixels(plain.content)
    assert overlaid.headers["etag"] != plain.headers["etag"]


def test_an_overlaid_preview_honours_its_etag(client: TestClient) -> None:
    entry = _entry(_polaroid({"sample_photo": "s2"}))
    first = _preview(client, entry)

    again = _preview(client, entry, **{"If-None-Match": first.headers["etag"]})

    assert again.status_code == 304


def test_a_changed_caption_is_a_new_etag(client: TestClient) -> None:
    one = _preview(client, _entry(_polaroid({"sample_photo": "s2"}, caption="one")))
    two = _preview(client, _entry(_polaroid({"sample_photo": "s2"}, caption="two")))

    assert one.headers["etag"] != two.headers["etag"]


def test_a_removed_samples_photo_answers_422(client: TestClient) -> None:
    response = _preview(client, _entry(_polaroid({"sample_photo": "s8"})))

    assert response.status_code == 422
    assert "sample s8, which was removed" in response.json()["detail"]


def test_the_editor_scale_draws_the_overlays_too(client: TestClient) -> None:
    def editor(entry: str) -> bytes:
        response = client.get(
            f"{URL}/scene-preview", params={**SCENE, "entry": entry, "scale": "editor"}
        )
        assert response.status_code == 200, response.text
        return _pixels(response.content)

    assert editor(_entry(_polaroid({"sample_photo": "s2"}))) != editor(_entry())
