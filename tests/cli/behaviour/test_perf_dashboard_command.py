"""``etsy-listings perf-dashboard`` installs Grafana once, opens the dashboard, and ends with
Ctrl-C."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest
from typer.testing import CliRunner

from etsy_listings.cli import performance
from etsy_listings.cli.app import app
from etsy_listings.core.performance_dashboard import DashboardServer, GrafanaRelease

from tests.support.telemetry import recorded

runner = CliRunner()
URL = "http://127.0.0.1:3300/d/performance"


@pytest.fixture
def calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """What the command did, with the install, Grafana and the browser faked."""
    done: list[str] = []
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))

    def install(release: GrafanaRelease) -> None:
        done.append("install")
        release.binary.parent.mkdir(parents=True)
        release.binary.write_bytes(b"MZ")

    def run(_server: DashboardServer, on_ready: Callable[[str], None]) -> None:
        done.append("run")
        on_ready(URL)
        raise KeyboardInterrupt

    monkeypatch.setattr(GrafanaRelease, "install", install)
    monkeypatch.setattr(DashboardServer, "run", run)
    monkeypatch.setattr("etsy_listings.core.performance_dashboard.server._port_is_free", bool)
    monkeypatch.setattr(performance.webbrowser, "open", done.append)
    return done


def _timings(workspace_root: Path) -> None:
    folder = workspace_root / ".cache" / "telemetry"
    folder.mkdir(parents=True)
    with recorded(folder):
        pass


def test_installs_on_the_first_run_only_and_opens_the_browser(
    calls: list[str], workspace_root: Path
) -> None:
    _timings(workspace_root)
    command = ["perf-dashboard", "--root", str(workspace_root)]

    first = runner.invoke(app, command)
    second = runner.invoke(app, [*command, "--no-browser"])

    assert (first.exit_code, second.exit_code) == (0, 0), first.output + second.output
    assert calls == ["install", "run", URL, "run"]
    assert URL in second.output
    assert first.output.rstrip().endswith("Stopped.")


def test_downloads_nothing_when_there_are_no_timings(
    calls: list[str], workspace_root: Path
) -> None:
    result = runner.invoke(app, ["perf-dashboard", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert "No timings are recorded yet" in result.output
    assert calls == []
