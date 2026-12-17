"""Runs Grafana on one workspace's timings until it is stopped."""

from __future__ import annotations

import configparser
import json
import socket
import threading
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

from etsy_listings.core.ai.host import LOCAL_CLI_HOST, CliHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.performance_dashboard.release import GrafanaRelease

HOST: Final = "127.0.0.1"
DASHBOARD_UID: Final = "pages"
"""The dashboard that opens first; it links to the others."""
DATASOURCE_UID: Final = "telemetry"
DASHBOARDS: Final = Path(__file__).parent / "dashboards"
"""Grafana reads this folder again every few seconds, so an edit shows without a restart."""
_POLL_SECONDS: Final = 0.5
_FOREVER: Final = Deadline(deadline_at=float("inf"))


class DashboardError(UserFacingError):
    pass


def _answers(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=5):
            return True
    except (urllib.error.URLError, OSError):
        return False


def _port_is_free(port: int) -> bool:
    with socket.socket() as probe:
        return probe.connect_ex((HOST, port)) != 0


@dataclass(frozen=True)
class DashboardServer:
    release: GrafanaRelease
    database: Path
    port: int
    host: CliHost = LOCAL_CLI_HOST
    answers: Callable[[str], bool] = _answers

    @property
    def url(self) -> str:
        return f"http://{HOST}:{self.port}/d/{DASHBOARD_UID}"

    def run(self, on_ready: Callable[[str], None]) -> None:
        """Blocks until Grafana ends or the caller is interrupted, which ends it too.
        ``on_ready`` gets the dashboard's address once it answers, from another thread."""
        settings = self._configure()
        ended = threading.Event()
        threading.Thread(target=self._announce, args=(on_ready, ended), daemon=True).start()
        try:
            result = self.host.run_managed(
                [
                    str(self.release.binary),
                    "server",
                    "--homepath",
                    str(self.release.folder),
                    "--config",
                    str(settings),
                ],
                cwd=self.release.folder,
                input_text="",
                deadline=_FOREVER,
            )
        finally:
            ended.set()
        raise DashboardError(
            f"Grafana stopped by itself (exit code {result.returncode}). "
            f"{_last_line(result.stderr)}Its log is {self._logs / 'grafana.log'}."
        )

    def check(self) -> None:
        """Refuses a dashboard that can't open; ask before downloading Grafana for it."""
        if not self.database.is_file():
            raise DashboardError(
                f"No timings are recorded yet ({self.database} is missing). Start "
                "`etsy-listings ui`, open a few pages, then try again."
            )
        if not _port_is_free(self.port):
            raise DashboardError(
                f"Port {self.port} is in use. The dashboard may already be open at {self.url}; "
                "otherwise choose another --port."
            )

    def _announce(self, on_ready: Callable[[str], None], ended: threading.Event) -> None:
        # Grafana answers before it has read the dashboard in, so ask for the dashboard.
        api = f"http://{HOST}:{self.port}/api/dashboards/uid/{DASHBOARD_UID}"
        while not ended.wait(_POLL_SECONDS):
            if self.answers(api):
                on_ready(self.url)
                return

    @property
    def _logs(self) -> Path:
        return self.release.data / "logs"

    def _configure(self) -> Path:
        provisioning = self.release.data / "provisioning"
        # Grafana logs an error for each of these that is missing.
        for folder in ("datasources", "dashboards", "plugins", "alerting"):
            (provisioning / folder).mkdir(parents=True, exist_ok=True)
        _write_yaml(provisioning / "datasources" / "telemetry.yaml", self._datasource())
        _write_yaml(provisioning / "dashboards" / "performance.yaml", _dashboard_folder())
        ini = configparser.ConfigParser(interpolation=None)
        ini.read_dict(self._settings(provisioning))
        path = self.release.data / "grafana.ini"
        with path.open("w", encoding="utf-8") as stream:
            ini.write(stream)
        return path

    def _settings(self, provisioning: Path) -> dict[str, dict[str, str]]:
        return {
            "paths": {
                "data": self.release.data.as_posix(),
                "logs": self._logs.as_posix(),
                "plugins": self.release.plugins.as_posix(),
                "provisioning": provisioning.as_posix(),
            },
            "server": {"http_addr": HOST, "http_port": str(self.port)},
            # Explore needs an editor. The provisioned dashboards and the timings stay read-only.
            "auth.anonymous": {"enabled": "true", "org_role": "Editor"},
            "auth.basic": {"enabled": "false"},
            "auth": {"disable_login_form": "true"},
            "users": {"default_theme": "dark"},
            "dashboards": {
                "default_home_dashboard_path": (DASHBOARDS / f"{DASHBOARD_UID}.json").as_posix()
            },
            "log": {"mode": "file"},
            "analytics": {
                "reporting_enabled": "false",
                "check_for_updates": "false",
                "check_for_plugin_updates": "false",
            },
            "news": {"news_feed_enabled": "false"},
            "plugins": {"preinstall_disabled": "true"},
        }

    def _datasource(self) -> dict[str, Any]:
        return {
            "apiVersion": 1,
            "datasources": [
                {
                    "name": "Timings",
                    "uid": DATASOURCE_UID,
                    "type": "frser-sqlite-datasource",
                    "access": "proxy",
                    "isDefault": True,
                    "jsonData": {
                        "path": self.database.as_posix(),
                        "pathPrefix": "file:",
                        # Panels load at once, and with no server running the first of them
                        # locks the file for a moment to read its write-ahead log.
                        "pathOptions": "mode=ro&_pragma=busy_timeout(5000)",
                    },
                }
            ],
        }


def _dashboard_folder() -> dict[str, Any]:
    return {
        "apiVersion": 1,
        "providers": [
            {
                "name": "performance",
                "type": "file",
                "updateIntervalSeconds": 5,
                "allowUiUpdates": False,
                "options": {"path": DASHBOARDS.as_posix()},
            }
        ],
    }


def _write_yaml(path: Path, document: dict[str, Any]) -> None:
    """JSON, which is YAML too."""
    path.write_text(json.dumps(document, indent=2), encoding="utf-8")


def _last_line(text: str) -> str:
    lines = text.strip().splitlines()
    return f"{lines[-1].rstrip('.')}. " if lines else ""
