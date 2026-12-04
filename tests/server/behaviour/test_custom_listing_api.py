"""A custom listing through the listings API: its issues reach the editor on
the ``customisation`` tab, and its ``kind`` and ``custom:`` block come back
with the listing (customizable designs plan, PR 1)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import copy_listing
from tests.support.clients import FakeClients

CUSTOM: dict[str, Any] = {
    "brief": "A woodcut badge of the {subject}.",
    "style_reference": "custom/western-badge.webp",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
    "proof_mockup": {"template": "flat-lay-01"},
}


def _client(workspace_root: Path, fake_clients: FakeClients) -> TestClient:
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=fake_clients.factories()))


def _customisation_issues(client: TestClient) -> list[dict[str, Any]]:
    response = client.get("/api/listings/pet-badge")
    assert response.status_code == 200
    body = response.json()
    assert body["kind"] == "custom"
    assert body["custom"]["questions"][0]["fills"] == "subject"
    return [issue for issue in body["issues"] if issue["tab"] == "customisation"]


def test_a_missing_style_reference_is_a_customisation_issue(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)

    issues = _customisation_issues(_client(workspace_root, fake_clients))

    assert [(issue["where"], issue["severity"]) for issue in issues] == [
        ("Customisation › Style reference", "block")
    ]


def test_a_style_reference_in_the_workspace_satisfies_the_check(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)
    reference = workspace_root / "custom" / "western-badge.webp"
    reference.parent.mkdir()
    reference.write_bytes(b"an image")

    assert _customisation_issues(_client(workspace_root, fake_clients)) == []


def _png(colour: str = "magenta", fmt: str = "PNG") -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (8, 8), colour).save(buffer, format=fmt)
    return buffer.getvalue()


def test_the_listings_table_says_which_listings_are_custom(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)

    rows = _client(workspace_root, fake_clients).get("/api/listings").json()

    kinds = {row["name"]: row["kind"] for row in rows}
    assert kinds["pet-badge"] == "custom"
    assert set(kinds.values()) == {"stock", "custom"}


def test_new_custom_design_listing_opens_on_a_custom_draft(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    client = _client(workspace_root, fake_clients)

    custom = client.get("/api/listing-draft", params={"kind": "custom"}).json()
    stock = client.get("/api/listing-draft").json()

    assert custom["name"] == ""
    assert custom["kind"] == "custom"
    assert custom["custom"]["proofs"] == [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}]
    assert custom["custom"]["questions"] == []
    assert stock["kind"] == "stock"
    assert stock["custom"] is None


def test_an_uploaded_style_reference_replaces_the_last_one_in_the_listing_folder(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    folder = copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)
    client = _client(workspace_root, fake_clients)
    url = "/api/listings/pet-badge/style-reference"

    first = client.put(url, files={"file": ("badge.png", _png(), "image/png")})
    second = client.put(url, files={"file": ("badge.jpg", _png("red", "JPEG"), "image/jpeg")})

    assert first.status_code == 200
    assert first.json() == {"ref": "./style-reference.png"}
    assert second.json() == {"ref": "./style-reference.jpg"}
    assert not (folder / "style-reference.png").exists()
    assert (folder / "style-reference.jpg").read_bytes() == _png("red", "JPEG")


def test_the_reference_the_saved_listing_names_stays_until_the_new_ref_is_saved(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    """The editor saves the new ref after the upload answers; until then, and if that save never
    lands, the listing's own reference must still be there."""
    named = {**CUSTOM, "style_reference": "./style-reference.png"}
    folder = copy_listing(workspace_root, "pet-badge", kind="custom", custom=named)
    (folder / "style-reference.png").write_bytes(_png())
    client = _client(workspace_root, fake_clients)

    client.put(
        "/api/listings/pet-badge/style-reference",
        files={"file": ("badge.jpg", _png("red", "JPEG"), "image/jpeg")},
    )

    assert (folder / "style-reference.png").read_bytes() == _png()
    assert (folder / "style-reference.jpg").exists()


def test_a_fresh_upload_is_served_before_the_listing_saves_its_ref(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(
        workspace_root, "pet-badge", kind="custom", custom={**CUSTOM, "style_reference": None}
    )
    client = _client(workspace_root, fake_clients)
    url = "/api/listings/pet-badge/style-reference"

    ref = client.put(url, files={"file": ("badge.png", _png(), "image/png")}).json()["ref"]

    response = client.get(url, params={"ref": ref})
    assert response.status_code == 200
    assert response.content == _png()
    assert client.get(url, params={"ref": "../../shop.yaml"}).status_code == 404


def test_a_style_reference_that_is_not_a_png_or_jpeg_is_refused(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    folder = copy_listing(workspace_root, "pet-badge", kind="custom", custom=CUSTOM)
    client = _client(workspace_root, fake_clients)

    response = client.put(
        "/api/listings/pet-badge/style-reference",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
    )

    assert response.status_code == 422
    assert not any(folder.glob("style-reference.*"))


def test_the_style_reference_is_served_wherever_the_listing_keeps_it(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    copy_listing(
        workspace_root, "pet-badge", kind="custom", custom={**CUSTOM, "style_reference": None}
    )
    client = _client(workspace_root, fake_clients)
    url = "/api/listings/pet-badge/style-reference"
    assert client.get(url).status_code == 404

    reference = workspace_root / "custom" / "western-badge.png"
    reference.parent.mkdir()
    reference.write_bytes(_png())
    copy_listing(
        workspace_root,
        "pet-badge",
        kind="custom",
        custom=CUSTOM | {"style_reference": "custom/western-badge.png"},
    )

    response = client.get(url)
    assert response.status_code == 200
    assert response.content == _png()


def test_proof_models_list_every_model_a_proof_may_name_with_its_price(
    workspace_root: Path, fake_clients: FakeClients
) -> None:
    models = _client(workspace_root, fake_clients).get("/api/proof-models").json()

    assert models == [
        {"id": "nano-banana-2.1", "cost": "0.03"},
        {"id": "gpt-image-2", "cost": "0.05"},
    ]
