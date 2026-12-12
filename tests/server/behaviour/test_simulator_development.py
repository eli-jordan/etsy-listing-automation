"""The local simulator owns both its API and its optional Vite process."""

from pathlib import Path

import pytest
import uvicorn

from etsy_listings.core.errors import UserFacingError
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
