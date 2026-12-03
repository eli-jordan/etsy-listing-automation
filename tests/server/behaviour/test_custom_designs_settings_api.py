"""The Admin page's Custom designs panel over HTTP (customizable designs technical design,
*Shop-wide settings* and *Buyer message templates*; plan PR 20): the ``custom_designs`` section
saves through the settings PATCH, and each buyer message template's text through its own
revision-checked write to ``common-copy/``."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

PROOF = "common-copy/buyer-message-proof.md"


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    return TestClient(create_app(Workspace.discover(root_override=workspace_root)))


def _save(client: TestClient, changes: dict[str, object]) -> Response:
    revision = client.get("/api/admin/settings").json()["revision"]
    return client.patch("/api/admin/settings", json={"revision": revision, "changes": changes})


def test_the_section_reads_with_its_defaults_and_the_processing_time(client: TestClient) -> None:
    body = client.get("/api/admin/settings").json()

    custom = body["custom_designs"]
    assert (custom["reply_within_hours"], custom["print_anyway_after_hours"]) == (24, 48)
    assert custom["providers"] == ["kittl", "kie"]
    assert custom["kittl_reserve_per_day"] == 10
    assert "upscaler" not in custom
    assert "print_files" not in custom
    assert body["custom_processing"] == {"min_days": 3, "max_days": 7}
    # US dollars whatever the shop's currency (NOK here): the seller's choice.
    assert (custom["free_revisions"], custom["extra_revision_price"]) == (2, "5.50")


def test_the_extra_revision_price_saves_and_clears(
    client: TestClient, workspace_root: Path
) -> None:
    saved = _save(client, {"custom_designs": {"extra_revision_price": 4.5, "free_revisions": 1}})

    assert saved.status_code == 200
    custom = saved.json()["custom_designs"]
    assert (custom["extra_revision_price"], custom["free_revisions"]) == ("4.5", 1)
    assert client.get("/api/admin/settings").json()["custom_designs"]["extra_revision_price"] == (
        "4.5"
    )

    cleared = _save(client, {"custom_designs": {"extra_revision_price": None}})

    assert cleared.json()["custom_designs"]["extra_revision_price"] is None
    text = (workspace_root / "settings.yaml").read_text(encoding="utf-8")
    assert "free_revisions: 1" in text


def test_an_extra_revision_price_of_nothing_is_refused(client: TestClient) -> None:
    refused = _save(client, {"custom_designs": {"extra_revision_price": 0}})

    assert refused.status_code == 422
    assert "custom_designs.extra_revision_price" in refused.json()["field_errors"]


def test_a_save_writes_only_the_values_it_changes(client: TestClient, workspace_root: Path) -> None:
    saved = _save(
        client, {"custom_designs": {"reply_within_hours": 12, "providers": ["kie", "kittl"]}}
    )

    assert saved.status_code == 200
    custom = saved.json()["custom_designs"]
    assert (custom["reply_within_hours"], custom["providers"]) == (12, ["kie", "kittl"])
    text = (workspace_root / "settings.yaml").read_text(encoding="utf-8")
    assert "reply_within_hours: 12" in text
    assert "print_anyway_after_hours" not in text


def test_the_kittl_reserve_saves_and_refuses_a_negative(
    client: TestClient, workspace_root: Path
) -> None:
    saved = _save(client, {"custom_designs": {"kittl_reserve_per_day": 0}})

    assert saved.status_code == 200
    assert saved.json()["custom_designs"]["kittl_reserve_per_day"] == 0
    assert client.get("/api/admin/settings").json()["custom_designs"]["kittl_reserve_per_day"] == 0
    assert "kittl_reserve_per_day: 0" in (workspace_root / "settings.yaml").read_text("utf-8")

    refused = _save(client, {"custom_designs": {"kittl_reserve_per_day": -1}})

    assert refused.status_code == 422
    assert "custom_designs.kittl_reserve_per_day" in refused.json()["field_errors"]


def test_printing_anyway_before_the_stated_reply_time_is_refused(
    client: TestClient, workspace_root: Path
) -> None:
    refused = _save(client, {"custom_designs": {"print_anyway_after_hours": 12}})

    assert refused.status_code == 422
    errors = refused.json()["field_errors"]
    assert "print_anyway_after_hours" in errors["custom_designs"]
    assert not (workspace_root / "settings.yaml").exists()


def test_the_print_file_settings_are_no_longer_saved_but_an_older_file_still_reads(
    client: TestClient, workspace_root: Path
) -> None:
    refused = _save(client, {"custom_designs": {"upscaler": {"model": "realesrgan-x4plus"}}})

    assert refused.status_code == 422
    assert "custom_designs.upscaler" in refused.json()["field_errors"]
    older = b"custom_designs:\n  print_files:\n    semi_transparent_limit: 0.01\n"
    (workspace_root / "settings.yaml").write_bytes(older)
    saved = _save(client, {"custom_designs": {"free_revisions": 3}})
    assert saved.status_code == 200
    assert saved.json()["custom_designs"]["free_revisions"] == 3


def test_each_buyer_message_template_reads_with_its_text_and_revision(client: TestClient) -> None:
    body = client.get("/api/admin/settings/buyer-messages").json()

    kinds = [t["kind"] for t in body["templates"]]
    assert kinds == [
        "proof",
        "revised-proof",
        "extra-revised-proof",
        "extra-revision-price",
        "photo-request",
        "reminder",
        "printing-notice",
    ]
    proof = body["templates"][0]
    assert (proof["ref"], proof["title"]) == (PROOF, "Proof")
    assert proof["body"].startswith("Hi {buyer_first_name},")
    assert "{reply_within}" in body["placeholders"]
    assert "{extra_revision_price}" in body["placeholders"]


def test_editing_a_template_keeps_its_front_matter(
    client: TestClient, workspace_root: Path
) -> None:
    proof = client.get("/api/admin/settings/buyer-messages").json()["templates"][0]

    saved = client.put(
        "/api/admin/settings/buyer-messages/proof",
        json={"revision": proof["revision"], "body": "Hi {buyer_first_name}, your proof."},
    )

    assert saved.status_code == 200
    assert saved.json()["body"] == "Hi {buyer_first_name}, your proof."
    assert saved.json()["revision"] != proof["revision"]
    text = (workspace_root / PROOF).read_bytes().decode("utf-8")
    assert text.startswith("---\ntitle: Proof\ntargets: [buyer-message]\nmessage: proof\n")
    assert text.endswith("---\nHi {buyer_first_name}, your proof.\n")
    reread = client.get("/api/admin/settings/buyer-messages").json()["templates"][0]
    assert reread["body"] == "Hi {buyer_first_name}, your proof."


def test_a_template_with_an_unknown_placeholder_is_refused(
    client: TestClient, workspace_root: Path
) -> None:
    proof = client.get("/api/admin/settings/buyer-messages").json()["templates"][0]

    refused = client.put(
        "/api/admin/settings/buyer-messages/proof",
        json={"revision": proof["revision"], "body": "Hi {first_name}"},
    )

    assert refused.status_code == 422
    assert "{first_name}" in refused.json()["field_errors"]["body"]
    assert not (workspace_root / PROOF).exists()


def test_a_template_changed_since_it_was_read_is_not_overwritten(
    client: TestClient, workspace_root: Path
) -> None:
    proof = client.get("/api/admin/settings/buyer-messages").json()["templates"][0]
    path = workspace_root / PROOF
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(b"---\ntitle: Proof\ntargets: [buyer-message]\nmessage: proof\n---\nMine\n")

    stale = client.put(
        "/api/admin/settings/buyer-messages/proof",
        json={"revision": proof["revision"], "body": "Theirs"},
    )

    assert stale.status_code == 412
    assert stale.json()["kind"] == "stale"
    assert path.read_bytes().endswith(b"Mine\n")
