"""A custom listing's Buyer messages tab over HTTP: the read, the preview, and the common-copy
edits (customizable designs design.md, *Buyer messages*)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES
from etsy_listings.core.application.message_files import write_missing_defaults
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, edit_listing

BASE = f"/api/listings/{FIXTURE_LISTING}/buyer-messages"
FILES = f"/api/message-files/buyer-messages?listing={FIXTURE_LISTING}"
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
    write_missing_defaults(BUYER_MESSAGES, workspace_root)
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
    created = client.post(FILES, json={"kind": "proof", "body": "Hi"}).json()
    ref, revision = created["ref"], {"If-Match": created["revision"]}

    saved = client.patch(FILES, json={"ref": ref, "body": "Hi {name}"}, headers=revision)
    stale = client.patch(FILES, json={"ref": ref, "body": "Again"}, headers=revision)

    assert saved.status_code == 200
    assert saved.json()["body"] == "Hi {name}"
    assert stale.status_code == 412
    assert "nothing overwritten" in stale.json()["detail"]


def test_creates_a_file(client: TestClient) -> None:
    response = client.post(FILES, json={"kind": "reminder", "body": "Nudge {name}"})

    assert response.status_code == 200
    assert response.json()["ref"] == "common-copy/buyer_messages/reminder-2.md"
    assert response.json()["targets"] == ["buyer-message", "reminder"]
    assert response.json()["kinds"] == ["reminder"]


def test_refuses_to_save_a_shop_default(client: TestClient, workspace_root: Path) -> None:
    packaged = (workspace_root / PROOF).read_bytes()

    response = client.patch(
        FILES,
        json={"ref": PROOF, "body": "Mine"},
        headers={"If-Match": _file(client, PROOF)["revision"]},
    )

    assert response.status_code == 422
    assert "shop default" in response.json()["detail"]
    assert (workspace_root / PROOF).read_bytes() == packaged


def test_counts_other_listings_on_a_write(client: TestClient, workspace_root: Path) -> None:
    other = workspace_root / "listings" / "second"
    other.mkdir()
    source = workspace_root / "listings" / FIXTURE_LISTING / "listing.yaml"
    (other / "listing.yaml").write_bytes(source.read_bytes())

    reminder = "common-copy/buyer_messages/default-reminder.md"

    response = client.post(FILES, json={"kind": "reminder", "body": "Nudge"})

    # The copy writes its own proof and uses the shop-default reminder, not the new file.
    assert response.json()["used_by_others"] == 0
    assert _file(client, reminder)["used_by_others"] == 1
    assert _file(client, PROOF)["used_by_others"] == 0


def test_an_unknown_listing_is_404(client: TestClient) -> None:
    assert client.get("/api/listings/nope/buyer-messages").status_code == 404
    unknown = "/api/message-files/buyer-messages?listing=nope"
    assert client.post(unknown, json={"kind": "proof", "body": "Hi"}).status_code == 404
