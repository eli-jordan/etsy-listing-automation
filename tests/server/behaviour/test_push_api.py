"""The push API the Home Screen app turns notifications on with (technical design, *API*): it
keeps devices by endpoint, never hands an endpoint back, refuses a plain ``http:`` origin, and
sends a test. ``pywebpush.webpush`` is patched where a real sender is used (plan, P4)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.push.keys import vapid_keys
from etsy_listings.core.push.samples import SAMPLE_KINDS
from etsy_listings.core.push.sender import PushSender, RecordingSender, WebPushSender
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.simulator import SimulatorMode

ORIGIN = "https://studio.tailnet.ts.net"
ENDPOINT = "https://web.push.apple.com/QAbc"


def _subscribe(
    client: TestClient, endpoint: str = ENDPOINT, *, origin: str | None = ORIGIN, auth: str = "a1"
) -> Any:
    headers = {} if origin is None else {"Origin": origin}
    return client.post(
        "/api/push/devices",
        json={
            "subscription": {
                "endpoint": endpoint,
                "expirationTime": None,
                "keys": {"p256dh": "BPub", "auth": auth},
            },
            "name": "iPhone",
        },
        headers=headers,
    )


def _client(workspace: Workspace, sender: PushSender | None = None) -> TestClient:
    return TestClient(create_app(workspace, push_sender=sender))


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return _client(workspace)


def test_a_subscribed_device_is_listed_without_its_endpoint(
    client: TestClient, workspace: Workspace
) -> None:
    added = _subscribe(client)
    assert added.status_code == 201, added.text

    body = client.get("/api/push").json()

    assert body["public_key"] == vapid_keys(workspace).public_key
    assert body["devices"] == [
        {
            "id": added.json()["id"],
            "name": "iPhone",
            "created_at": added.json()["created_at"],
            "last_reached_at": None,
        }
    ]
    assert "web.push.apple.com" not in json.dumps(body)
    assert "web.push.apple.com" not in added.text


def test_a_plain_http_origin_is_refused(client: TestClient) -> None:
    refused = _subscribe(client, origin="http://192.168.1.20:8000")
    unnamed = _subscribe(client, origin=None)

    assert (refused.status_code, unnamed.status_code) == (400, 400)
    assert "HTTPS" in refused.json()["detail"]
    assert client.get("/api/push").json()["devices"] == []


def test_lookup_finds_this_browsers_device_by_its_endpoint(client: TestClient) -> None:
    added = _subscribe(client).json()

    found = client.post("/api/push/devices/lookup", json={"endpoint": ENDPOINT})
    missing = client.post("/api/push/devices/lookup", json={"endpoint": ENDPOINT + "x"})

    assert found.json() == added
    assert missing.status_code == 404


def test_a_removed_device_stops_being_listed(client: TestClient) -> None:
    added = _subscribe(client).json()

    assert client.delete(f"/api/push/devices/{added['id']}").status_code == 204
    assert client.delete(f"/api/push/devices/{added['id']}").status_code == 404
    assert client.get("/api/push").json()["devices"] == []


def test_the_test_push_reaches_the_device_through_the_real_sender(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace
) -> None:
    sent: list[dict[str, Any]] = []

    class Created:
        status_code = 201

    def webpush(**kwargs: Any) -> Created:
        sent.append(kwargs)
        return Created()

    monkeypatch.setattr("pywebpush.webpush", webpush)
    client = _client(workspace, WebPushSender(workspace))
    device = _subscribe(client).json()

    delivery = client.post(f"/api/push/devices/{device['id']}/test")

    assert delivery.json() == {"ok": True, "status": 201, "gone": False, "reason": ""}
    (call,) = sent
    assert call["subscription_info"]["endpoint"] == ENDPOINT
    payload = json.loads(call["data"])
    assert payload["web_push"] == 8030
    assert payload["notification"] == {
        "title": "Notifications are on",
        "body": "Nothing needs you right now",
        "navigate": f"{ORIGIN}/orders",
        "app_badge": "0",
        "tag": "test",
    }
    # Outside the declarative notification Safari validates: for Chrome's service worker.
    assert payload["extras"] == {"actions": [{"action": "open", "title": "Open Orders"}]}
    (listed,) = client.get("/api/push").json()["devices"]
    assert listed["last_reached_at"] is not None


def test_a_test_push_answered_gone_forgets_the_device(workspace: Workspace) -> None:
    sender = RecordingSender()
    client = _client(workspace, sender)
    device = _subscribe(client).json()
    sender.gone.add(device["id"])

    delivery = client.post(f"/api/push/devices/{device['id']}/test")

    assert delivery.json()["gone"] is True
    assert client.get("/api/push").json()["devices"] == []
    assert client.post("/api/push/devices/unknown/test").status_code == 404


def test_a_server_without_a_sender_says_so(client: TestClient) -> None:
    device = _subscribe(client).json()

    delivery = client.post(f"/api/push/devices/{device['id']}/test").json()

    assert delivery["ok"] is False
    assert "--push" in delivery["reason"]


def test_only_a_simulator_sends_sample_pushes(workspace: Workspace) -> None:
    client = _client(workspace, RecordingSender())
    device = _subscribe(client).json()

    refused = client.post(f"/api/push/devices/{device['id']}/sample/order")

    assert refused.status_code == 404


def test_a_simulator_sends_each_sample_to_that_device_alone(
    workspace: Workspace, tmp_path: Path
) -> None:
    sender = RecordingSender()
    page = tmp_path / "simulator.html"
    page.write_text("<html></html>", encoding="utf-8")
    simulator = SimulatorMode(base_url="http://localhost:8100", page=page)
    client = TestClient(create_app(workspace, push_sender=sender, simulator=simulator))
    device = _subscribe(client).json()
    _subscribe(client, "https://web.push.apple.com/Other", auth="a2")

    for kind in SAMPLE_KINDS:
        sent = client.post(f"/api/push/devices/{device['id']}/sample/{kind}")
        assert sent.json()["ok"] is True

    assert {pushed_to.id for pushed_to, _ in sender.sent} == {device["id"]}
    assert [push.title for _, push in sender.sent][:2] == [
        "Sarah's proof is ready to send",
        "Priya's order may ship late",
    ]
    assert client.post(f"/api/push/devices/{device['id']}/sample/nope").status_code == 422
