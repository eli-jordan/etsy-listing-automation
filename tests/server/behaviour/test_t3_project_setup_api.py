"""Admin → Custom designs' T3 project setup over HTTP: the check reads the workspace and asks
``t3`` for its project, Set up adds the project and writes what design runs lack, naming no
checkout or server."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.clients.t3 import forget_found_projects
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.t3_projects import ScriptedT3Projects

STATUS = "/api/admin/settings/t3-project"


@pytest.fixture
def projects() -> ScriptedT3Projects:
    return ScriptedT3Projects()


@pytest.fixture
def client(workspace_root: Path, tmp_path: Path, projects: ScriptedT3Projects) -> TestClient:
    host = ScriptedCliHost(installed={"t3": str(tmp_path / "t3.cmd")}, runs=projects.runs)
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, clients=FakeClients(cli_host=host).factories()))


def test_the_check_lists_what_is_missing_and_writes_nothing(
    client: TestClient, workspace_root: Path
) -> None:
    body = client.get(STATUS).json()

    assert body["ready"] is False
    assert (body["root"], body["project"]) == (str(workspace_root), None)
    keys = {g["key"] for g in body["gaps"]}
    assert keys == {"project", "skill", "note", "import", "path"}
    assert not (workspace_root / "AGENTS.md").exists()


def test_set_up_writes_the_project_and_answers_ready(
    client: TestClient, workspace_root: Path, tmp_path: Path, projects: ScriptedT3Projects
) -> None:
    body = client.post(f"{STATUS}/set-up").json()

    assert (body["ready"], body["gaps"]) == (True, [])
    assert projects.added == [(str(workspace_root), body["title"])]
    env = json.loads((workspace_root / ".claude" / "settings.json").read_bytes())["env"]
    assert "ETSY_LISTINGS_SERVER" not in env
    assert str(tmp_path) in env["PATH"]
    assert client.get(STATUS).json()["ready"] is True


def test_a_project_settings_yaml_names_is_the_one_checked(
    client: TestClient, workspace_root: Path, projects: ScriptedT3Projects
) -> None:
    named = b"custom_designs:\n  design_runs:\n    t3_project: naturally-inked\n"
    (workspace_root / "settings.yaml").write_bytes(named)

    body = client.get(STATUS).json()

    assert body["project"] == "naturally-inked"
    [gap] = [g for g in body["gaps"] if g["key"] == "project"]
    assert gap["fixable"] is False
    projects.roots.add("naturally-inked")
    # A project added in T3 Code itself shows once the kept answer lapses, in a few seconds.
    forget_found_projects()
    assert "project" not in {g["key"] for g in client.get(STATUS).json()["gaps"]}
