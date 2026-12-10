"""scripts/extension_dev_server.py: a throwaway workspace whose orders put the extension's
panel in each state, served without the scheduler's jobs or real services."""

import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import extension_dev_server  # noqa: E402 -- scripts/ is not a package; the path is set above

PROOF, REPLY = 4223519925, 4223519926


def test_it_seeds_a_proof_ready_order_and_a_captured_reply(tmp_path: Path) -> None:
    extension = tmp_path / "extension"
    extension.mkdir()
    workspace = extension_dev_server.make_workspace(
        tmp_path / "workspace",
        PROOF,
        status="proof_ready",
        reply=(REPLY, "Can his ears be bigger?"),
    )
    app = extension_dev_server.make_app(workspace, extension)

    assert app.state.services.scheduler.job_names == frozenset()
    with TestClient(app) as client:
        proof = client.get(f"/api/extension/orders/{PROOF}").json()
        reply = client.get(f"/api/extension/orders/{REPLY}").json()
        images = [client.get(a["url"]) for a in proof["attachments"]]

    assert proof["state"] == "proof_ready"
    assert proof["message"]["kind"] == "proof"
    assert [a["role"] for a in proof["attachments"]] == ["design", "mockup"]
    assert [i.status_code for i in images] == [200, 200]
    assert reply["state"] == "reply_captured"
    assert reply["reply"]["text"] == "Can his ears be bigger?"


def test_other_statuses_seed_too(tmp_path: Path) -> None:
    workspace = extension_dev_server.make_workspace(tmp_path / "ws", PROOF, status="proof_sent")
    with TestClient(extension_dev_server.make_app(workspace, tmp_path)) as client:
        assert client.get(f"/api/extension/orders/{PROOF}").json()["status"] == "proof_sent"
