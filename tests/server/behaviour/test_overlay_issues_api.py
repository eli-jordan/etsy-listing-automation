"""An overlay's image through the editor's routes: the issue an unusable one raises and the
refusal of sample sources on a stock listing (technical design, *Validation*)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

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


def _gallery_issues(client: TestClient, *overlays: dict[str, Any]) -> list[str]:
    response = client.patch(URL, json={"media": [_mockup(*overlays)]})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["field_errors"] == {}
    return [issue["message"] for issue in body["issues"] if issue["where"] == "Listing Images"]


REMEDY = "Choose another image or remove the Polaroid."


@pytest.mark.parametrize(
    ("image", "problem"),
    [
        ({"sample_photo": "s8"}, "the Polaroid's photo came from sample s8, which was removed."),
        ({"sample_photo": "s1"}, "the Polaroid's photo came from sample s1, which has no photo."),
        (
            {"sample_proof": {"id": "s8", "proof": "v1"}},
            "the Polaroid's proof came from sample s8, which was removed.",
        ),
        (
            {"sample_proof": {"id": "s2", "proof": "v9"}},
            "the Polaroid's proof came from sample s2, which no longer has proof v9.",
        ),
        (
            {"ref": "common-media/gone.png"},
            "the Polaroid's image, common-media/gone.png, is missing.",
        ),
    ],
)
def test_an_overlay_whose_image_is_gone_blocks_with_its_gallery_position(
    client: TestClient, image: dict[str, Any], problem: str
) -> None:
    """spec, *When an image can't be made*."""
    assert _gallery_issues(client, _polaroid(image)) == [f"Image 1: {problem} {REMEDY}"]


def test_an_overlay_with_its_image_raises_no_issue(client: TestClient) -> None:
    usable = [
        _polaroid({"sample_photo": "s2"}),
        _polaroid({"sample_proof": SAMPLE}),
        _polaroid({"ref": "designs/take-a-hike.png"}),
    ]

    assert _gallery_issues(client, *usable) == []


def test_a_stock_listing_refuses_sample_sources(client: TestClient) -> None:
    client.patch(URL, json={"media": [_mockup(_polaroid({"sample_photo": "s2"}))]})

    response = client.patch(URL, json={"kind": "stock"})

    assert response.json()["field_errors"]
    assert response.json()["kind"] == "custom"
