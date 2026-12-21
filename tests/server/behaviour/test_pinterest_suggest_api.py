"""**Suggest sections and keywords** over HTTP (technical design, *Occasions and matching*): one
waited T3 turn with a schema, the shop's sections and titles in, ``{sections, keywords}`` out.
The scripted ``t3`` plays T3 Code; nothing reaches a real thread (plan P4)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import copy_listing
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.t3 import T3_PATH, t3_waited

ETSY = {"description": {"lead": ""}, "renewal": "manual"}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    copy_listing(
        workspace_root,
        "valentine-cat",
        etsy={**ETSY, "title": "Valentine Cat Shirt", "tags": ["cat"], "section": "Valentines"},
    )
    copy_listing(
        workspace_root,
        "space-cat",
        etsy={**ETSY, "title": "Space Cat Tee", "tags": ["galaxy"], "section": "Geek Humor"},
    )
    (workspace_root / "pinterest.yaml").write_bytes(
        b"agent:\n  t3_project: shop-workspace\n  provider: claudeAgent\n"
        b"  model: claude-opus-5-5\n  options: {effort: medium}\n"
    )
    return Workspace.discover(root_override=workspace_root)


def _client(workspace: Workspace, answer: ProcessResult) -> tuple[TestClient, ScriptedCliHost]:
    host = ScriptedCliHost(installed={"t3": T3_PATH}, managed={(): answer})
    app = create_app(workspace, clients=FakeClients(cli_host=host).factories())
    return TestClient(app), host


def test_suggest_answers_the_shops_sections_and_keywords_from_one_waited_turn(
    workspace: Workspace,
) -> None:
    output = {
        "sections": ["valentines", "Gifts For Her"],
        "keywords": ["Valentine", "galentine", "valentine", " love "],
    }
    client, host = _client(workspace, t3_waited(output))

    answer = client.post("/api/pinterest/occasions/suggest", json={"name": "Valentine's Day"})

    assert answer.status_code == 200, answer.text
    # A section the shop doesn't have is dropped; keywords are trimmed, lower-case, once each.
    assert answer.json() == {
        "sections": ["Valentines"],
        "keywords": ["valentine", "galentine", "love"],
    }
    call = host.last_managed
    assert call.argv[1:5] == ["thread", "start", "shop-workspace", "-"]
    assert "--wait" in call.argv
    assert call.argv[call.argv.index("--provider") + 1] == "claudeAgent"
    assert call.argv[call.argv.index("--model") + 1] == "claude-opus-5-5"
    assert "effort=medium" in call.argv
    schema_file = Path(call.argv[call.argv.index("--output-schema") + 1])
    assert schema_file.name == "schema.json"
    prompt = call.input_text or ""
    assert "Valentine's Day" in prompt
    assert "Geek Humor" in prompt
    assert "Valentines" in prompt
    assert "Space Cat Tee" in prompt


def test_a_failed_turn_answers_why_and_suggests_nothing(workspace: Workspace) -> None:
    client, _ = _client(workspace, t3_waited(returncode=1, error="The model is overloaded"))

    answer = client.post("/api/pinterest/occasions/suggest", json={"name": "Pi Day"})

    assert answer.status_code == 502, answer.text
    assert "The model is overloaded" in answer.json()["detail"]


def test_an_answer_not_shaped_like_the_schema_is_a_failure(workspace: Workspace) -> None:
    client, _ = _client(workspace, t3_waited({"ideas": "pie"}))

    answer = client.post("/api/pinterest/occasions/suggest", json={"name": "Pi Day"})

    assert answer.status_code == 502, answer.text
    assert json.loads(answer.text)["detail"].startswith("Suggest")
