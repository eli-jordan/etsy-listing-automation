"""The local simulator owns both its API and its optional Vite process."""

from pathlib import Path

import pytest
import uvicorn

from etsy_listings.core.errors import UserFacingError
from etsy_listings.server.api.simulator import PAGE_PATHS
from etsy_listings.server.simulator_dev import serve_development

from tests.support.cli_host import ScriptedCliHost, finished


def test_refuses_to_run_without_a_working_dev_server(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    host = ScriptedCliHost(
        installed={"node": "node"}, managed={(): finished(stderr="port occupied", returncode=1)}
    )
    monkeypatch.setattr(uvicorn.Server, "run", lambda *_args, **_kw: None)
    with pytest.raises(UserFacingError, match="port occupied"):
        serve_development(uvicorn.Config("test:app", port=0), tmp_path, 8123, host)
    (call,) = host.managed_calls
    assert call.cwd == tmp_path
    assert call.argv[0] == "node"
    assert "8123" in call.argv
    assert all(route in call.input_text for route in PAGE_PATHS)


def test_node_can_be_a_cygwin_launcher(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    shell = tmp_path / "sh.exe"
    shell.touch()
    host = ScriptedCliHost(
        installed={"cygpath": str(tmp_path / "cygpath.exe")},
        managed={(): finished(stderr="startup failed", returncode=1)},
    )
    monkeypatch.setattr(uvicorn.Server, "run", lambda *_args, **_kw: None)
    with pytest.raises(UserFacingError, match="startup failed"):
        serve_development(uvicorn.Config("test:app", port=0), tmp_path, 8100, host)
    assert host.managed_calls[0].argv[0] == str(shell)


def test_missing_node_explains_static_mode(tmp_path: Path) -> None:
    with pytest.raises(UserFacingError, match="--static"):
        serve_development(uvicorn.Config("test:app", port=0), tmp_path, 8100, ScriptedCliHost())
