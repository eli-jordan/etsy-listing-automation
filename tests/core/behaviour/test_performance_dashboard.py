"""The performance dashboard: the Grafana it configures and runs, faked, and its charts'
queries, run on a real timings file."""

from __future__ import annotations

import configparser
import json
import socket
import sqlite3
import threading
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core import telemetry
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.performance_dashboard import (
    DashboardError,
    DashboardServer,
    GrafanaRelease,
)
from etsy_listings.core.performance_dashboard.server import DASHBOARD_UID, DASHBOARDS

from tests.support.cli_host import ScriptedCliHost, finished
from tests.support.telemetry import recorded

ALL = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(DASHBOARDS.glob("*.json"))]


@pytest.fixture
def database(tmp_path: Path) -> Path:
    with recorded(tmp_path) as timings, telemetry.span("run", "plan"):
        pass
    return timings.path


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


def test_runs_grafana_on_the_timings_read_only_and_reports_its_address(
    tmp_path: Path, database: Path
) -> None:
    opened = threading.Event()
    addresses: list[str] = []

    def on_ready(url: str) -> None:
        addresses.append(url)
        opened.set()

    def grafana(argv: list[str], **_: object) -> ProcessResult:
        assert opened.wait(10)
        raise KeyboardInterrupt

    release = GrafanaRelease(home=tmp_path)
    host = ScriptedCliHost(managed={("server",): grafana})
    server = DashboardServer(release, database, _free_port(), host=host, answers=lambda _url: True)
    server.check()

    with pytest.raises(KeyboardInterrupt):
        server.run(on_ready)

    assert addresses == [f"http://127.0.0.1:{server.port}/d/{DASHBOARD_UID}"]
    argv = host.last_managed.argv
    assert argv[0] == str(release.binary)
    settings = configparser.ConfigParser(interpolation=None)
    settings.read(argv[argv.index("--config") + 1], encoding="utf-8")
    assert settings["server"]["http_addr"] == "127.0.0.1"
    assert settings["users"]["default_theme"] == "dark"
    assert settings["auth.anonymous"]["org_role"] == "Editor", "Explore needs it"
    assert Path(settings["dashboards"]["default_home_dashboard_path"]).is_file()
    provisioning = Path(settings["paths"]["provisioning"])
    [source] = json.loads((provisioning / "datasources" / "telemetry.yaml").read_text("utf-8"))[
        "datasources"
    ]
    assert source["jsonData"] == {
        "path": database.as_posix(),
        "pathPrefix": "file:",
        "pathOptions": "mode=ro&_pragma=busy_timeout(5000)",
    }


def test_says_where_the_log_is_when_grafana_stops_by_itself(tmp_path: Path, database: Path) -> None:
    host = ScriptedCliHost(managed={(): finished(stderr="first\nno such flag.\n", returncode=2)})
    server = DashboardServer(
        GrafanaRelease(home=tmp_path), database, _free_port(), host=host, answers=lambda _url: False
    )

    with pytest.raises(DashboardError, match=r"exit code 2\)\. no such flag\. Its log is"):
        server.run(lambda _url: None)


def test_refuses_without_timings(tmp_path: Path) -> None:
    server = DashboardServer(GrafanaRelease(home=tmp_path), tmp_path / "none.db", _free_port())

    with pytest.raises(DashboardError, match="No timings are recorded yet"):
        server.check()


def test_refuses_a_port_in_use(tmp_path: Path, database: Path) -> None:
    with socket.create_server(("127.0.0.1", 0)) as busy:
        port = busy.getsockname()[1]
        server = DashboardServer(GrafanaRelease(home=tmp_path), database, port)
        with pytest.raises(DashboardError, match=f"Port {port} is in use"):
            server.check()


def _filled_in(sql: str) -> str:
    """The query as Grafana sends it, with its variables replaced."""
    for name, value in {
        "${version:singlequote}": "'v1'",
        "${device:singlequote}": "'desktop'",
        "$__from": "0",
        "$__to": "9999999999999",
        "$view": "a.b",
        "${page:raw}": "/listings",
    }.items():
        sql = sql.replace(name, value)
    assert "$" not in sql
    return sql


def _queries() -> list[Any]:
    charts = [
        pytest.param(target["queryText"], id=f"{dashboard['uid']}: {panel['title']}")
        for dashboard in ALL
        for panel in dashboard["panels"]
        for target in panel["targets"]
    ]
    filters = [
        pytest.param(variable["query"], id=f"{dashboard['uid']}: {variable['label']}")
        for dashboard in ALL
        for variable in dashboard["templating"]["list"]
    ]
    return charts + filters


@pytest.mark.parametrize("sql", _queries())
def test_every_query_runs_on_a_timings_file(database: Path, sql: str) -> None:
    with closing(sqlite3.connect(database)) as db:
        db.execute(_filled_in(sql)).fetchall()


def test_the_dashboards_hold_the_one_the_server_opens() -> None:
    assert DASHBOARD_UID in [dashboard["uid"] for dashboard in ALL]
    assert all(
        target["rawQueryText"] == target["queryText"]
        for dashboard in ALL
        for panel in dashboard["panels"]
        for target in panel["targets"]
    )
