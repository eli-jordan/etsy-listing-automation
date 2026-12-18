"""The AI Mode button's readiness asks ``t3`` for the workspace's project once and reuses a
found answer, while starting a run and saving settings always ask again."""

from __future__ import annotations

from collections.abc import Iterator
from functools import partial
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.ai.t3_provider import t3_providers
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import seed_prompts
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.cli_host import ScriptedCliHost
from tests.support.t3_projects import ScriptedT3Projects

READINESS = f"/api/listings/{LISTING}/ai-seo/readiness"


@pytest.fixture
def t3(workspace_root: Path) -> ScriptedT3Projects:
    return ScriptedT3Projects(roots={str(workspace_root)})


@pytest.fixture
def host(t3: ScriptedT3Projects, tmp_path: Path) -> ScriptedCliHost:
    return ScriptedCliHost(installed={"t3": str(tmp_path / "t3.cmd")}, runs=t3.runs)


@pytest.fixture
def client(workspace_root: Path, host: ScriptedCliHost) -> Iterator[TestClient]:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    app = create_app(workspace, seo_provider_factory=partial(t3_providers, host=host))
    with TestClient(app) as test_client:
        yield test_client


def _asked(host: ScriptedCliHost) -> int:
    return sum(1 for call in host.run_calls if call.argv[1:3] == ["thread", "list"])


def test_repeated_readiness_checks_ask_t3_once(client: TestClient, host: ScriptedCliHost) -> None:
    answers = [client.get(READINESS).json()["ready"] for _ in range(4)]

    assert answers == [True] * 4
    assert _asked(host) == 1


def test_a_run_started_after_t3_code_stopped_is_refused(
    client: TestClient, host: ScriptedCliHost, t3: ScriptedT3Projects
) -> None:
    assert client.get(READINESS).json()["ready"] is True
    t3.running = False

    response = client.post("/api/ai/runs", json={"listing": LISTING, "draft_brief": True})

    assert response.status_code != 202
    assert "T3 Code isn't running." in response.text
    assert client.get(READINESS).json()["ready"] is False


def test_saving_settings_makes_the_next_check_ask_t3_again(
    client: TestClient, host: ScriptedCliHost
) -> None:
    client.get(READINESS)
    revision = client.get("/api/admin/settings").json()["revision"]

    saved = client.patch(
        "/api/admin/settings", json={"concurrency": 2}, headers={"If-Match": revision}
    )
    client.get(READINESS)

    assert saved.status_code == 200
    assert _asked(host) == 2


def test_another_host_is_asked_for_itself(
    client: TestClient, workspace_root: Path, tmp_path: Path
) -> None:
    client.get(READINESS)
    other = ScriptedCliHost(
        installed={"t3": str(tmp_path / "t3.cmd")}, runs=ScriptedT3Projects().runs
    )
    workspace = Workspace.discover(root_override=workspace_root)
    app = create_app(workspace, seo_provider_factory=partial(t3_providers, host=other))

    with TestClient(app) as other_client:
        body = other_client.get(READINESS).json()

    assert body["ready"] is False
    assert _asked(other) == 1
