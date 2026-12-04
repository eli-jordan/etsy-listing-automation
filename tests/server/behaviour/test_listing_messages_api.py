"""A custom listing's Buyer messages tab over HTTP: the read, the preview, and the common-copy
edits (customizable designs design.md, *Buyer messages*)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.buyer_messages import copy_default_buyer_messages
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, edit_listing

BASE = f"/api/listings/{FIXTURE_LISTING}/buyer-messages"
PROOF = "common-copy/buyer_messages/default-proof.md"
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name on the shirt", "fills": "name"},
]


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": QUESTIONS, "messages": {"proof": {"text": "Hi {name}"}}},
    )
    copy_default_buyer_messages(workspace_root)
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _file(client: TestClient, ref: str) -> dict[str, Any]:
    files = client.get(BASE).json()["files"]
    return next(f for f in files if f["ref"] == ref)


def test_reads_the_messages_their_sources_files_and_placeholders(client: TestClient) -> None:
    body = client.get(BASE).json()

    assert [k["kind"] for k in body["kinds"]][:2] == ["photo-request", "proof"]
    messages = {m["kind"]: m for m in body["messages"]}
    assert messages["proof"] == {
        "kind": "proof",
        "source": "listing",
        "ref": None,
        "text": "Hi {name}",
        "problem": None,
    }
    assert messages["reminder"]["source"] == "default"
    assert messages["reminder"]["ref"] == "common-copy/buyer_messages/default-reminder.md"
    assert body["placeholders"]["questions"] == [{"key": "name", "label": "Name on the shirt"}]
    assert {"key": "shop_name", "label": "Shop name"} in body["placeholders"]["order"]
    proof = next(f for f in body["files"] if f["ref"] == PROOF)
    assert (proof["edited"], proof["used_by_others"]) == (False, 0)
    assert body["samples"] == []


def test_a_missing_file_is_a_problem_not_a_failure(
    client: TestClient, workspace_root: Path
) -> None:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": QUESTIONS, "messages": {"proof": {"ref": "common-copy/gone.md"}}},
    )

    proof = next(m for m in client.get(BASE).json()["messages"] if m["kind"] == "proof")

    assert proof["text"] is None
    assert "gone.md" in proof["problem"]


def test_previews_with_placeholder_names_without_samples(client: TestClient) -> None:
    response = client.post(
        f"{BASE}/preview", json={"kind": "proof", "text": "Hi {name}\nFrom {shop_name}"}
    )

    assert response.status_code == 200
    first = response.json()["lines"][0]
    assert first == [
        {"text": "Hi ", "placeholder": None},
        {"text": "[Name on the shirt]", "placeholder": "name"},
    ]


def test_a_preview_refuses_an_unknown_placeholder(client: TestClient) -> None:
    response = client.post(f"{BASE}/preview", json={"kind": "proof", "text": "{pet_colour}"})

    assert response.status_code == 422
    assert "pet_colour" in response.json()["detail"]


def test_saves_a_file_and_refuses_a_stale_revision(client: TestClient) -> None:
    revision = _file(client, PROOF)["revision"]

    saved = client.post(
        f"{BASE}/files/save", json={"ref": PROOF, "revision": revision, "body": "Hi {name}"}
    )
    stale = client.post(
        f"{BASE}/files/save", json={"ref": PROOF, "revision": revision, "body": "Again"}
    )

    assert saved.status_code == 200
    assert (saved.json()["body"], saved.json()["edited"]) == ("Hi {name}", True)
    assert stale.status_code == 412
    assert "nothing overwritten" in stale.json()["detail"]


def test_creates_a_file(client: TestClient) -> None:
    response = client.post(f"{BASE}/files", json={"kind": "reminder", "body": "Nudge {name}"})

    assert response.status_code == 200
    assert response.json()["ref"] == "common-copy/buyer_messages/reminder-2.md"
    assert response.json()["targets"] == ["buyer-message"]


def test_adds_the_target_to_a_snippet(client: TestClient, workspace_root: Path) -> None:
    (workspace_root / "common-copy" / "care.md").write_bytes(
        b"---\ntitle: Care\ntargets: [description]\n---\nWash cold.\n"
    )
    revision = _file(client, "common-copy/care.md")["revision"]

    response = client.post(
        f"{BASE}/files/target", json={"ref": "common-copy/care.md", "revision": revision}
    )

    assert response.json()["targets"] == ["description", "buyer-message"]


def test_resets_a_default_file(client: TestClient, workspace_root: Path) -> None:
    packaged = (workspace_root / PROOF).read_bytes()
    saved = client.post(
        f"{BASE}/files/save",
        json={"ref": PROOF, "revision": _file(client, PROOF)["revision"], "body": "Mine"},
    ).json()

    response = client.post(
        f"{BASE}/files/reset", json={"ref": PROOF, "revision": saved["revision"]}
    )

    assert response.json()["edited"] is False
    assert (workspace_root / PROOF).read_bytes() == packaged


def test_counts_other_listings_on_a_write(client: TestClient, workspace_root: Path) -> None:
    other = workspace_root / "listings" / "second"
    other.mkdir()
    source = workspace_root / "listings" / FIXTURE_LISTING / "listing.yaml"
    (other / "listing.yaml").write_bytes(source.read_bytes())

    reminder = "common-copy/buyer_messages/default-reminder.md"

    response = client.post(
        f"{BASE}/files/reset",
        json={"ref": reminder, "revision": _file(client, reminder)["revision"]},
    )

    # The copy writes its own proof, so only its shop-default reminder counts.
    assert response.json()["used_by_others"] == 1
    assert _file(client, PROOF)["used_by_others"] == 0


def test_an_unknown_listing_is_404(client: TestClient) -> None:
    assert client.get("/api/listings/nope/buyer-messages").status_code == 404
