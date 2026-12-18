"""A custom listing's mockup photos through the listings API: each gallery entry names the
sample proof it prints, the scene preview prints that proof, the
Listing Images issue follows the choices, and switching to one design file keeps them."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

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
        media=[{"template": "flat-lay-01", "colour": "black"}],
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


def test_the_scene_preview_prints_the_chosen_proof(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [_mockup("s2")]})

    response = client.get(
        f"{URL}/scene-preview",
        params={"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"},
    )

    assert response.status_code == 200, response.text
    proof = f"listings/{LISTING}/samples/s2/proofs/v1.png"
    assert response.content == expected_scene(
        workspace_root, "flat-lay-01", "black", {"black": proof}
    )


def test_preview_draws_each_entrys_sample(client: TestClient, workspace_root: Path) -> None:
    _patch(
        client,
        {
            "media": [
                {**_mockup("s1"), "id": "first"},
                {**_mockup("s2"), "id": "second"},
            ]
        },
    )

    for entry, sample in [("first", "s1"), ("second", "s2")]:
        response = client.get(
            f"{URL}/scene-preview",
            params={
                "template": "flat-lay-01",
                "colour": "black",
                "entry": entry,
            },
        )
        assert response.status_code == 200, response.text
        proof = f"listings/{LISTING}/samples/{sample}/proofs/v1.png"
        assert response.content == expected_scene(
            workspace_root, "flat-lay-01", "black", {"black": proof}
        )


def test_a_mockup_with_no_sample_previews_the_bare_shirt(
    client: TestClient, workspace_root: Path
) -> None:
    response = client.get(
        f"{URL}/scene-preview",
        params={"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"},
    )

    assert response.content == expected_scene(workspace_root, "flat-lay-01", "black", {})


def test_one_design_file_keeps_the_choices_and_ignores_them(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [_mockup("s9")]})

    body = _patch(client, {"kind": "stock"})

    assert _gallery_issues(body) == []
    assert _written_media(workspace_root) == [_mockup("s9")]


def test_a_proof_that_isnt_its_samples_preferred_one_blocks_and_prints_nothing(
    client: TestClient, workspace_root: Path
) -> None:
    body = _patch(client, {"media": [_mockup("s2", "v2")]})

    assert _gallery_issues(body) == [
        "Image 1: Frenchie's proof v2 isn't its preferred proof. Choose Frenchie again for "
        "flat-lay-01 · black, or prefer that proof on the Customisation tab."
    ]
    response = client.get(
        f"{URL}/scene-preview",
        params={"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"},
    )
    assert response.content == expected_scene(workspace_root, "flat-lay-01", "black", {})


def test_preferring_a_proof_lets_a_mockup_print_it(
    client: TestClient, workspace_root: Path
) -> None:
    preferred = client.put(f"{URL}/samples/s2/preferred", json={"proof": "v2"})
    assert preferred.status_code == 200, preferred.text
    body = _patch(client, {"media": [_mockup("s2", "v2")]})

    assert _gallery_issues(body) == []
    response = client.get(
        f"{URL}/scene-preview",
        params={"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"},
    )
    proof = f"listings/{LISTING}/samples/s2/proofs/v2.png"
    assert response.content == expected_scene(
        workspace_root, "flat-lay-01", "black", {"black": proof}
    )


def test_only_a_proof_the_sample_has_can_be_preferred(client: TestClient) -> None:
    assert client.put(f"{URL}/samples/s2/preferred", json={"proof": "v9"}).status_code == 404
    assert client.put(f"{URL}/samples/s9/preferred", json={"proof": "v1"}).status_code == 404
    page = client.get(f"{URL}/samples").json()
    assert [s.get("preferred") for s in page["samples"]] == [None, None]


def test_preferring_a_proof_moves_every_image_of_the_sample_to_it(
    client: TestClient, workspace_root: Path
) -> None:
    _patch(client, {"media": [_mockup("s2"), {**_mockup("s1"), "id": "other"}, "./front.png"]})

    response = client.put(f"{URL}/samples/s2/preferred", json={"proof": "v2"})

    assert response.status_code == 200, response.text
    assert _written_media(workspace_root) == [
        _mockup("s2", "v2"),
        {**_mockup("s1"), "id": "other"},
        "./front.png",
    ]
    assert _gallery_issues(client.get(URL).json()) == []
