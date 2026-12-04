"""A custom listing's samples through ``/api/listings/{name}/samples`` (interactions,
*Samples*; customizable designs plan, PR 19): pretend orders kept in the listing's
``samples/`` folder, each answering the current questions, and the ``samples`` design run
that makes their proofs."""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.orders.runs import load_run, save_run
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.t3 import key_design

PHOTO = {
    "id": "photo",
    "type": "photo",
    "label": "Photo of your pet",
    "required": True,
    "fills": "subject",
}
NAME = {"id": "name", "type": "text", "label": "Name", "max_length": 12, "fills": "name"}
SIZE = {
    "id": "size",
    "type": "choice",
    "label": "Badge",
    "options": ["Round", "Oval"],
    "fills": "shape",
}
URL = f"/api/listings/{LISTING}/samples"


def _jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 30), "#a07040").save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO, NAME, SIZE],
            "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
        },
    )
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return TestClient(create_app(workspace, clients=FakeClients().factories()))


def _save(
    client: TestClient,
    answers: dict[str, str],
    *,
    photo: bytes | None = None,
    label: str = "Golden, BISCUIT",
    sample: str | None = None,
) -> Any:
    files = {"photo": ("biscuit.jpg", photo, "image/jpeg")} if photo else None
    data = {"label": label, "answers": json.dumps(answers)}
    if sample is None:
        return client.post(URL, data=data, files=files)
    return client.put(f"{URL}/{sample}", data=data, files=files)


def test_a_saved_sample_keeps_its_answers_and_photo_beside_listing_yaml(
    client: TestClient, workspace: Workspace
) -> None:
    response = _save(client, {"name": "BISCUIT", "size": "Oval"}, photo=_jpeg())

    assert response.status_code == 201, response.text
    [sample] = response.json()["samples"]
    assert sample["id"] == "s1"
    assert sample["label"] == "Golden, BISCUIT"
    assert sample["answers"] == {"photo": "photo.jpg", "name": "BISCUIT", "size": "Oval"}
    assert sample["proofs"] == []
    folder = workspace.listing_dir(LISTING) / "samples" / "s1"
    assert (folder / "photo.jpg").read_bytes()[:2] == b"\xff\xd8"
    assert json.loads((folder / "sample.json").read_text(encoding="utf-8"))["label"] == (
        "Golden, BISCUIT"
    )
    assert client.get(URL).json()["samples"] == [sample]


def test_a_sample_missing_a_required_answer_is_refused(
    client: TestClient, workspace: Workspace
) -> None:
    response = _save(client, {"name": "BISCUIT"})

    assert response.status_code == 422
    assert "Photo of your pet" in response.json()["detail"]
    assert not (workspace.listing_dir(LISTING) / "samples").exists()


@pytest.mark.parametrize(
    ("answers", "named"),
    [
        ({"name": "THIRTEEN LETTERS"}, "Name"),
        ({"size": "Square"}, "Badge"),
        ({"colour": "red"}, "colour"),
    ],
)
def test_an_answer_the_questions_dont_allow_is_refused(
    client: TestClient, answers: dict[str, str], named: str
) -> None:
    response = _save(client, answers, photo=_jpeg())

    assert response.status_code == 422
    assert named in response.json()["detail"]


def test_a_text_answer_past_the_limit_etsy_gets_is_refused_when_the_question_sets_none(
    client: TestClient, workspace: Workspace
) -> None:
    """Deploy sends Etsy 256 for a text question without max_length, so buyers can't type more."""
    unlimited = {**NAME, "max_length": None}
    edit_listing(
        workspace.root,
        kind="custom",
        custom={"brief": "A woodcut of the {subject}.", "questions": [PHOTO, unlimited]},
    )

    response = _save(client, {"name": "X" * 257}, photo=_jpeg())

    assert response.status_code == 422
    assert "256" in response.json()["detail"]


def test_editing_a_sample_keeps_its_photo_and_moves_its_proofs_to_the_history(
    client: TestClient, workspace: Workspace
) -> None:
    _save(client, {"name": "BISCUIT"}, photo=_jpeg())
    folder = workspace.listing_dir(LISTING) / "samples" / "s1"
    proofs = folder / "proofs"
    proofs.mkdir()
    (proofs / "v1.png").write_bytes(b"old")
    saved = json.loads((folder / "sample.json").read_bytes())
    proof = {"id": "v1", "model": "nano-banana-2.1", "made_at": "2026-12-03T09:00:00Z"}
    (folder / "sample.json").write_bytes(json.dumps(saved | {"proofs": [proof]}).encode())

    response = _save(client, {"name": "WAFFLES"}, label="Golden, WAFFLES", sample="s1")

    assert response.status_code == 200, response.text
    [sample] = response.json()["samples"]
    assert sample["answers"] == {"photo": "photo.jpg", "name": "WAFFLES"}
    assert sample["proofs"] == []
    assert not (proofs / "v1.png").exists()
    [kept] = (proofs / "history").glob("v1-*.png")
    assert kept.read_bytes() == b"old"


def test_removing_a_sample_deletes_its_folder(client: TestClient, workspace: Workspace) -> None:
    _save(client, {}, photo=_jpeg())
    _save(client, {}, photo=_jpeg(), label="Second")

    response = client.delete(f"{URL}/s1")

    assert response.status_code == 200
    assert [s["id"] for s in response.json()["samples"]] == ["s2"]
    assert not (workspace.listing_dir(LISTING) / "samples" / "s1").exists()


def test_sample_files_are_not_the_listings_media(client: TestClient) -> None:
    _save(client, {}, photo=_jpeg())

    files = client.get(f"/api/listings/{LISTING}/media-files").json()

    assert not [f for f in files if f["ref"].startswith("./samples/")]
    photo = client.get(f"/api/listings/{LISTING}/media-files/samples/s1/photo.jpg/file")
    assert photo.status_code == 200


def test_a_stock_listing_has_no_samples(client: TestClient, workspace_root: Path) -> None:
    edit_listing(workspace_root, kind="stock", custom=None)

    assert _save(client, {}, photo=_jpeg()).status_code == 409


def test_generate_queues_one_samples_run_with_the_spend_cap(
    client: TestClient, workspace: Workspace
) -> None:
    _save(client, {"name": "BISCUIT"}, photo=_jpeg())
    _save(client, {}, photo=_jpeg(), label="Frenchie, no name")

    response = client.post(f"{URL}/runs", json={"max_spend": "0.45"})

    assert response.status_code == 201, response.text
    run = response.json()["run"]
    assert (run["job"], run["state"]) == ("samples", "queued")
    folder = workspace.listing_dir(LISTING) / "samples" / "runs" / run["id"]
    brief = (folder / "brief.txt").read_text(encoding="utf-8")
    assert "Job: samples" in brief
    assert f"Run: {run['id']}" in brief
    budget = json.loads((folder / "budget.json").read_text(encoding="utf-8"))
    assert budget["max_spend"] == 0.45
    assert budget["max_versions"] == 4
    assert budget["allowed_models"] == ["nano-banana-2.1", "gpt-image-2"]
    # A second Generate while the first is queued is refused.
    assert client.post(f"{URL}/runs", json={}).status_code == 409


def test_generate_needs_a_sample(client: TestClient) -> None:
    assert client.post(f"{URL}/runs", json={}).status_code == 409


def test_the_agent_reads_the_samples_and_saves_a_proof_per_sample(
    client: TestClient, workspace: Workspace
) -> None:
    _save(client, {"name": "BISCUIT"}, photo=_jpeg())
    run = client.post(f"{URL}/runs", json={}).json()["run"]["id"]
    record = load_run(workspace, run)
    save_run(workspace, record.model_copy(update={"state": "running"}))

    found = client.get(f"/api/design-runs/{run}/context").json()
    saved = client.post(
        f"/api/design-runs/{run}/versions",
        files={"image": ("design.png", key_design(), "image/png")},
        data={"model": "gpt-image-2", "verdict": "Likeness close", "sample": "s1"},
    )
    unnamed = client.post(
        f"/api/design-runs/{run}/versions",
        files={"image": ("design.png", key_design(), "image/png")},
        data={"model": "gpt-image-2", "verdict": "Likeness close"},
    )

    assert found["order"] is None
    assert found["samples"][0]["answers"]["name"] == "BISCUIT"
    assert saved.status_code == 201, saved.text
    assert unnamed.status_code == 422
    [sample] = client.get(URL).json()["samples"]
    assert [(p["id"], p["model"]) for p in sample["proofs"]] == [("v1", "gpt-image-2")]
    assert sample["run"] == run


def test_a_sample_saved_again_while_its_run_works_takes_no_proof_of_its_old_inputs(
    client: TestClient, workspace: Workspace
) -> None:
    """interactions, *Samples*: a saved sample shows Not run until the next Generate."""
    _save(client, {"name": "BISCUIT"}, photo=_jpeg())
    run = client.post(f"{URL}/runs", json={}).json()["run"]["id"]
    record = load_run(workspace, run)
    save_run(workspace, record.model_copy(update={"state": "running"}))
    _save(client, {"name": "MAPLE"}, sample="s1")

    saved = client.post(
        f"/api/design-runs/{run}/versions",
        files={"image": ("design.png", key_design(), "image/png")},
        data={"model": "gpt-image-2", "verdict": "Likeness close", "sample": "s1"},
    )

    assert saved.status_code == 409
    [sample] = client.get(URL).json()["samples"]
    assert sample["proofs"] == []


def test_a_webp_sample_photo_is_kept_as_png_so_it_can_be_shown(
    client: TestClient, workspace: Workspace
) -> None:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 30), "tan").save(buffer, "WEBP")

    [sample] = _save(client, {}, photo=buffer.getvalue()).json()["samples"]

    assert sample["answers"]["photo"] == "photo.png"
    served = client.get(f"/api/listings/{LISTING}/media-files/samples/s1/photo.png/file")
    assert served.status_code == 200
