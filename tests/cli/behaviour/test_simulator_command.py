"""``etsy-listings simulator`` copies the live workspace once and serves a buyer simulator on
it, on this machine only and never on the live app's port."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import uvicorn
from fastapi import FastAPI
from typer.testing import CliRunner

from etsy_listings.cli.app import app
from etsy_listings.core.application.push_jobs import PUSH_JOB
from etsy_listings.core.push.sender import NoSender, WebPushSender
from etsy_listings.server.api.simulator import SimulatorMode

runner = CliRunner()


@pytest.fixture
def served(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    seen: dict[str, Any] = {}

    def fake_run(app_: object, **kwargs: Any) -> None:
        seen["app"] = app_
        seen.update(kwargs)

    monkeypatch.setattr("uvicorn.run", fake_run)
    return seen


def test_copies_the_workspace_and_serves_a_simulator_on_it(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path
) -> None:
    copy = tmp_path / "sim"

    result = runner.invoke(
        app,
        [
            "simulator",
            "--static",
            "--root",
            str(workspace_root),
            "--workspace",
            str(copy),
            "--port",
            "8123",
        ],
    )

    assert result.exit_code == 0, result.output
    assert "http://localhost:8123/messages" in result.output
    assert (copy / "shop.yaml").is_file()
    server = served["app"]
    assert isinstance(server, FastAPI)
    assert server.state.services.workspace.root == copy.resolve()
    assert server.state.services.simulator == SimulatorMode(
        base_url="http://localhost:8123",
        page=server.state.services.simulator.page,
        seed_pin_week=True,
    )
    assert (served["host"], served["port"]) == ("127.0.0.1", 8123)


def test_pin_agent_runs_real_pin_weeks_without_the_sample_week(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path
) -> None:
    copy = tmp_path / "sim"
    result = runner.invoke(
        app,
        [
            "simulator",
            "--static",
            "--pin-agent",
            "--root",
            str(workspace_root),
            "--workspace",
            str(copy),
        ],
    )

    assert result.exit_code == 0, result.output
    mode = served["app"].state.services.simulator
    assert (mode.pin_agent, mode.seed_pin_week) == (True, False)


def test_never_takes_the_live_apps_port(served: dict[str, Any], workspace_root: Path) -> None:
    result = runner.invoke(app, ["simulator", "--root", str(workspace_root), "--port", "8000"])

    assert result.exit_code == 1
    assert "8000" in result.output
    assert "app" not in served


def test_local_checkout_uses_hot_reload_but_network_binding_does_not(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    launches: list[tuple[str | None, int, int]] = []

    def dev(config: uvicorn.Config, _ui: Path, port: int, _host: object) -> None:
        launches.append((config.host, config.port, port))

    monkeypatch.setattr("etsy_listings.server.hosting.serve_development", dev)
    command = ["simulator", "--root", str(workspace_root), "--workspace", str(tmp_path / "sim")]
    local = runner.invoke(app, command)
    assert local.exit_code == 0, local.output
    assert launches == [("127.0.0.1", 0, 8100)]
    assert not served
    lan = runner.invoke(app, [*command, "--host", "0.0.0.0"])
    assert lan.exit_code == 0, lan.output
    assert served["host"] == "0.0.0.0"
    assert len(launches) == 1


def test_refuses_a_simulator_workspace_as_the_live_one(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path
) -> None:
    copy = tmp_path / "sim"
    first = runner.invoke(
        app, ["simulator", "--static", "--root", str(workspace_root), "--workspace", str(copy)]
    )
    assert first.exit_code == 0, first.output
    served.clear()

    result = runner.invoke(app, ["simulator", "--root", str(copy)])

    assert result.exit_code == 1
    assert "is a simulator workspace" in result.output
    assert "app" not in served


def test_reports_a_folder_it_will_not_overwrite(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path
) -> None:
    other = tmp_path / "taken"
    other.mkdir()

    result = runner.invoke(
        app, ["simulator", "--root", str(workspace_root), "--workspace", str(other)]
    )

    assert result.exit_code == 1
    assert "not a simulator workspace" in result.output
    assert "app" not in served


def test_sends_no_push_unless_started_with_push(
    served: dict[str, Any], workspace_root: Path, tmp_path: Path
) -> None:
    """A copy of the live workspace carries its devices, so only --push may reach the phone
    (plan, P5)."""
    command = [
        "simulator",
        "--static",
        "--root",
        str(workspace_root),
        "--workspace",
        str(tmp_path / "sim"),
    ]

    quiet = runner.invoke(app, command)
    assert quiet.exit_code == 0, quiet.output
    assert isinstance(served["app"].state.services.push_sender, NoSender)
    assert PUSH_JOB in served["app"].state.services.scheduler.job_names, (
        "checks, but reaches no phone"
    )

    pushing = runner.invoke(app, [*command, "--push"])
    assert pushing.exit_code == 0, pushing.output
    assert isinstance(served["app"].state.services.push_sender, WebPushSender)
