"""``/api/listings/{name}/layers/{entry}``: an image's layer file, saved with versions
(technical design, *API*; spec, *Lifecycle*). Real files in the fixture workspace."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from tests.support.builders import edit_listing, write_sample

LISTING = "take-a-hike"
ENTRY = "flat-lay-01-black"
URL = f"/api/listings/{LISTING}/layers/{ENTRY}"
TEXT = {"id": "el_1", "type": "text", "text": "Hi {listing.name}", "x": 1024, "y": 180}


@pytest.fixture
def listing_dir(workspace_root: Path) -> Path:
    return workspace_root / "listings" / LISTING


def _media(listing_dir: Path) -> list[Any]:
    document = yaml.safe_load((listing_dir / "listing.yaml").read_text(encoding="utf-8"))
    media: list[Any] = document["media"]
    return media


def _save(client: TestClient, layers: list[dict[str, Any]], version: str) -> Any:
    return client.put(URL, json={"layers": layers, "version": version})


def test_an_image_without_layers_reads_as_an_empty_list_with_the_absent_version(
    client: TestClient,
) -> None:
    response = client.get(URL)

    assert response.status_code == 200
    assert response.json() == {"layers": [], "version": "absent"}


def test_the_first_save_creates_the_file_and_names_it_on_the_entry(
    client: TestClient, listing_dir: Path
) -> None:
    response = _save(client, [TEXT], "absent")

    assert response.status_code == 200
    saved = response.json()
    assert saved["layers"] == [TEXT]
    assert saved["version"] != "absent"
    on_disk = yaml.safe_load((listing_dir / "layers" / f"{ENTRY}.yaml").read_text("utf-8"))
    assert on_disk == {"layers": [TEXT]}
    assert _media(listing_dir)[0]["layers"] == f"./layers/{ENTRY}.yaml"
    assert client.get(URL).json() == saved


def test_a_save_writes_attributes_equal_to_their_defaults_out(
    client: TestClient, listing_dir: Path
) -> None:
    _save(client, [{**TEXT, "opacity": 1, "fontSize": 100}], "absent")

    on_disk = yaml.safe_load((listing_dir / "layers" / f"{ENTRY}.yaml").read_text("utf-8"))
    assert on_disk == {"layers": [TEXT]}


def test_a_save_against_an_older_version_is_refused_and_writes_nothing(
    client: TestClient, listing_dir: Path
) -> None:
    first = _save(client, [TEXT], "absent").json()
    _save(client, [{**TEXT, "text": "Second"}], first["version"])

    response = _save(client, [{**TEXT, "text": "Stale"}], first["version"])

    assert response.status_code == 412
    assert client.get(URL).json()["layers"][0]["text"] == "Second"


def test_saving_an_empty_list_deletes_the_file_and_the_entry_key(
    client: TestClient, listing_dir: Path
) -> None:
    first = _save(client, [TEXT], "absent").json()

    response = _save(client, [], first["version"])

    assert response.json() == {"layers": [], "version": "absent"}
    assert not (listing_dir / "layers" / f"{ENTRY}.yaml").exists()
    assert "layers" not in _media(listing_dir)[0]


def test_a_listing_patch_with_media_read_before_the_first_save_keeps_the_layers(
    client: TestClient, listing_dir: Path
) -> None:
    """Only the layer routes set or clear ``layers:``; a gallery the page read before the first
    layer save has no ``layers:`` key and must not delete the file it names."""
    stale_media = client.get(f"/api/listings/{LISTING}").json()["media"]
    saved = _save(client, [TEXT], "absent").json()

    response = client.patch(f"/api/listings/{LISTING}", json={"media": stale_media})

    assert response.status_code == 200
    assert response.json()["field_errors"] == {}
    assert _media(listing_dir)[0]["layers"] == f"./layers/{ENTRY}.yaml"
    assert client.get(URL).json() == saved


def test_a_listing_patch_with_media_read_before_the_layers_went_does_not_bring_them_back(
    client: TestClient, listing_dir: Path
) -> None:
    saved = _save(client, [TEXT], "absent").json()
    stale_media = client.get(f"/api/listings/{LISTING}").json()["media"]
    assert stale_media[0]["layers"] == f"./layers/{ENTRY}.yaml"
    _save(client, [], saved["version"])

    response = client.patch(f"/api/listings/{LISTING}", json={"media": stale_media})

    assert response.status_code == 200
    assert "layers" not in _media(listing_dir)[0]
    assert "layers" not in response.json()["media"][0]


def test_a_listing_patch_that_removes_the_image_deletes_its_layer_file(
    client: TestClient, listing_dir: Path
) -> None:
    _save(client, [TEXT], "absent")
    media = client.get(f"/api/listings/{LISTING}").json()["media"]

    client.patch(f"/api/listings/{LISTING}", json={"media": media[1:]})

    assert not (listing_dir / "layers" / f"{ENTRY}.yaml").exists()


def test_a_layer_the_schema_refuses_is_a_422(client: TestClient) -> None:
    response = _save(client, [{**TEXT, "fontSize": "big"}], "absent")

    assert response.status_code == 422


@pytest.mark.parametrize(
    "url",
    [f"/api/listings/{LISTING}/layers/no-such-entry", f"/api/listings/nope/layers/{ENTRY}"],
)
def test_an_unknown_listing_or_entry_is_a_404(client: TestClient, url: str) -> None:
    assert client.get(url).status_code == 404
    assert client.put(url, json={"layers": [TEXT], "version": "absent"}).status_code == 404


def test_the_context_names_each_picture_by_asset_id_with_a_url(client: TestClient) -> None:
    response = client.get(f"{URL}/context")

    assert response.status_code == 200
    found = response.json()
    assert found["context"]["listing"]["design"] == "designs/take-a-hike.png"
    assert found["context"]["image"]["colourName"] == "Black"
    assert found["assets"] == {"designs/take-a-hike.png": "/api/files/designs/shop/take-a-hike"}
    assert client.get(found["assets"]["designs/take-a-hike.png"]).status_code == 200


def test_the_context_shows_a_samples_proof_with_its_background_removed(
    client: TestClient, workspace_root: Path
) -> None:
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01", (9, 9, 9))})
    question = {"id": "photo", "type": "photo", "label": "Your photo", "fills": "subject"}
    entry = {"id": ENTRY, "template": "flat-lay-01", "colour": "black"}
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A {subject}.", "questions": [question]},
        media=[{**entry, "sample": {"id": "s1", "proof": "v1"}}],
    )

    found = client.get(f"{URL}/context").json()

    proof = found["context"]["listing"]["design"]
    assert found["context"]["listing"]["samples"][0]["proofs"] == {"v1": proof}
    picture = client.get(found["assets"][proof])
    with Image.open(BytesIO(picture.content)) as shown:
        assert shown.convert("RGBA").getpixel((0, 0)) == (0, 0, 0, 0)
        assert shown.getpixel((32, 32)) == (9, 9, 9, 255)
