"""A custom listing's mockup photos through the listings API: each gallery entry names the
sample proof it prints, the scene preview prints that proof cut off its key colour, the
Listing Images issue follows the choices, and switching to one design file keeps them."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample
from tests.support.scenes import expected_scene
from tests.support.workspace_files import read_workspace_yaml

URL = f"/api/listings/{LISTING}"
CUSTOM: dict[str, Any] = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
}
RED, BLUE = (200, 40, 40), (40, 40, 200)


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01T10:00:00Z", RED)})
    write_sample(
        workspace_root,
        "s2",
        label="Frenchie",
        proofs={"v1": ("2026-12-02T10:00:00Z", BLUE), "v2": ("2026-12-02T10:00:00Z", RED)},
    )
    edit_listing(
        workspace_root,
        kind="custom",
        custom=CUSTOM,
        media=[{"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"}],
    )
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _mockup(sample: str | None = None, proof: str = "v1") -> dict[str, Any]:
    entry: dict[str, Any] = {
        "id": "flat-lay-01-black",
        "template": "flat-lay-01",
        "colour": "black",
    }
    if sample is not None:
        entry["sample"] = {"id": sample, "proof": proof}
    return entry


def _patch(client: TestClient, patch: dict[str, Any]) -> dict[str, Any]:
    response = client.patch(URL, json=patch)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    assert body["field_errors"] == {}
    return body


def _gallery_issues(body: dict[str, Any]) -> list[str]:
    return [issue["message"] for issue in body["issues"] if issue["where"] == "Listing Images"]


def _written_media(root: Path) -> list[Any]:
    document = read_workspace_yaml(root / "listings" / LISTING / "listing.yaml")
    media: list[Any] = document["media"]
    return media


def _cutout(root: Path, sample: str, proof: str) -> str:
    """The proof cut off its key colour, made here from the cutout primitive."""
    source = root / "listings" / LISTING / "samples" / sample / "proofs" / f"{proof}.png"
    cut_out(source, root / "expected-cutout.png")
    return "expected-cutout.png"


def test_the_choice_is_saved_with_the_gallery_entry(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [_mockup("s1"), "./front.png"]})

    assert _written_media(workspace_root)[0] == _mockup("s1")


def test_an_entry_without_a_sample_comes_back_without_one(client: TestClient) -> None:
    assert client.get(URL).json()["media"] == [_mockup()]


def test_a_malformed_sample_is_a_field_error(client: TestClient) -> None:
    response = client.patch(URL, json={"media": [_mockup("../s1")]})

    assert response.json()["field_errors"]


def _entry(sample: str, proof: str = "v1") -> str:
    return json.dumps({"sample": {"id": sample, "proof": proof}})


SCENE = {"template": "flat-lay-01", "colour": "black"}


def test_the_scene_preview_prints_the_entrys_proof_cut_out(
    client: TestClient, workspace_root: Path
) -> None:
    """The entry, not the saved gallery, says which sample: two mockups of one scene may
    print different ones (technical design, *Preview*)."""
    _patch(client, {"media": [_mockup("s1")]})

    response = client.get(f"{URL}/scene-preview", params={**SCENE, "entry": _entry("s2")})

    assert response.status_code == 200, response.text
    assert response.content == expected_scene(
        workspace_root, "flat-lay-01", "black", {"black": _cutout(workspace_root, "s2", "v1")}
    )


def test_the_check_route_takes_the_entry_too(client: TestClient) -> None:
    response = client.get(f"{URL}/scene-preview/check", params={**SCENE, "entry": _entry("s2")})

    assert response.status_code == 200, response.text
    assert response.json() == {"changed": False}


def test_a_malformed_entry_is_refused(client: TestClient) -> None:
    response = client.get(f"{URL}/scene-preview", params={**SCENE, "entry": '{"sample": "s2"}'})

    assert response.status_code == 422


def test_without_an_entry_a_custom_listing_previews_the_bare_shirt(
    client: TestClient, workspace_root: Path
) -> None:
    """Every gallery picture of a custom listing sends its entry; a scene asked for without
    one, such as a template not yet in the gallery, prints no sample."""
    _patch(client, {"media": [_mockup("s2")]})

    response = client.get(f"{URL}/scene-preview", params=SCENE)

    assert response.content == expected_scene(workspace_root, "flat-lay-01", "black", {})


def test_one_design_file_keeps_the_choices_and_ignores_them(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [_mockup("s9")]})

    body = _patch(client, {"kind": "stock"})

    assert _gallery_issues(body) == []
    assert _written_media(workspace_root) == [_mockup("s9")]
