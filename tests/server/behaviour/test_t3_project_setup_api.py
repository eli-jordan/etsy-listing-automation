"""Admin → Custom designs' T3 project setup over HTTP: the check reads the workspace, Set up
writes what the design runs' T3 project lacks, both with the server's own address."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients

STATUS = "/api/admin/settings/t3-project"


@pytest.fixture
def client(workspace_root: Path, tmp_path: Path) -> TestClient:
    clients = FakeClients(cli_host=ScriptedCliHost(installed={"t3": str(tmp_path / "t3.cmd")}))
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=clients.factories()))


def test_the_check_lists_what_is_missing_and_writes_nothing(
    client: TestClient, workspace_root: Path
) -> None:
    body = client.get(STATUS).json()

    assert body["ready"] is False
    assert body["root"] == str(workspace_root)
    assert {g["key"] for g in body["gaps"]} == {"skill", "note", "import", "path", "server"}
    assert not (workspace_root / "AGENTS.md").exists()


def test_set_up_writes_the_project_and_answers_ready(
    client: TestClient, workspace_root: Path, tmp_path: Path
) -> None:
    body = client.post(f"{STATUS}/set-up").json()

    assert (body["ready"], body["gaps"]) == (True, [])
    env = json.loads((workspace_root / ".claude" / "settings.json").read_bytes())["env"]
    assert env["ETSY_LISTINGS_SERVER"] == "http://127.0.0.1:80", "the test server's own port"
    assert str(tmp_path) in env["PATH"]
    assert client.get(STATUS).json()["ready"] is True
