"""What the server hands the push service, and what it makes of the answer (technical design,
*Sending*). ``pywebpush.webpush`` is patched: nothing here reaches Apple (plan, P4)."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any

import pytest
import requests
from pywebpush import WebPushException

from etsy_listings.core.push.devices import Device, DeviceStore, Subscription
from etsy_listings.core.push.keys import vapid_keys
from etsy_listings.core.push.sender import (
    Delivery,
    NoSender,
    Push,
    RecordingSender,
    WebPushSender,
    deliver,
)
from etsy_listings.core.workspace.workspace import Workspace

ORIGIN = "https://studio.tailnet.ts.net"
ENDPOINT = "https://web.push.apple.com/QAbc"
NOW = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)
PUSH = Push(
    title="Hannah has a question", body="About the Cardinal Tee", path="/orders/42", badge=3
)


@pytest.fixture
def store(workspace: Workspace) -> DeviceStore:
    return DeviceStore(workspace)


@pytest.fixture
def device(store: DeviceStore) -> Device:
    subscription = Subscription.model_validate(
        {"endpoint": ENDPOINT, "keys": {"p256dh": "BPub", "auth": "a1"}}
    )
    return store.add(subscription, name="iPhone", origin=ORIGIN, now=NOW)


class _Answer:
    def __init__(self, status: int, text: str = "") -> None:
        self.status_code = status
        self.text = text


def _patch_webpush(monkeypatch: pytest.MonkeyPatch, answer: Any) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def webpush(**kwargs: Any) -> _Answer:
        # pywebpush writes `aud` and `exp` into the claims it is given.
        calls.append({**kwargs, "claims_seen": dict(kwargs["vapid_claims"])})
        kwargs["vapid_claims"]["aud"] = "https://web.push.apple.com"
        if isinstance(answer, BaseException):
            raise answer
        return answer

    monkeypatch.setattr("pywebpush.webpush", webpush)
    return calls


def test_a_push_is_declarative_and_opens_the_app_on_the_devices_origin(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, device: Device
) -> None:
    calls = _patch_webpush(monkeypatch, _Answer(201))

    delivery = WebPushSender(workspace).send(device, PUSH)

    assert delivery == Delivery(ok=True, status=201, gone=False, reason="")
    (call,) = calls
    assert json.loads(call["data"]) == {
        "web_push": 8030,
        "notification": {
            "title": "Hannah has a question",
            "body": "About the Cardinal Tee",
            "navigate": "https://studio.tailnet.ts.net/orders/42",
            "app_badge": "3",
        },
    }
    assert call["subscription_info"] == {
        "endpoint": ENDPOINT,
        "keys": {"p256dh": "BPub", "auth": "a1"},
    }
    assert call["vapid_private_key"].private_pem() == vapid_keys(workspace).private.private_pem()
    assert (call["ttl"], call["headers"], call["timeout"]) == (12 * 3600, {"Urgency": "high"}, 15)


def test_the_picture_and_button_go_outside_what_safari_reads(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, device: Device
) -> None:
    calls = _patch_webpush(monkeypatch, _Answer(201))
    push = replace(
        PUSH,
        tag="order-42",
        image="https://i.etsystatic.com/1/il_570xN.jpg",
        action="Approve in Printify",
        action_url="https://printify.com/app/order/1",
    )

    WebPushSender(workspace).send(device, push)

    payload = json.loads(calls[0]["data"])
    assert payload["notification"]["tag"] == "order-42"
    assert payload["extras"] == {
        "icon": "https://i.etsystatic.com/1/il_570xN.jpg",
        "actions": [{"action": "go", "title": "Approve in Printify"}],
        "url": "https://printify.com/app/order/1",
    }


def test_a_button_with_nowhere_to_go_is_left_off(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, device: Device
) -> None:
    calls = _patch_webpush(monkeypatch, _Answer(201))

    WebPushSender(workspace).send(device, replace(PUSH, action="Send on Etsy"))

    assert "extras" not in json.loads(calls[0]["data"])


def test_each_send_gets_fresh_claims_naming_the_devices_origin(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, device: Device
) -> None:
    calls = _patch_webpush(monkeypatch, _Answer(201))
    sender = WebPushSender(workspace)

    sender.send(device, PUSH)
    sender.send(device, PUSH)

    assert [call["claims_seen"] for call in calls] == [{"sub": ORIGIN}, {"sub": ORIGIN}]
    assert calls[0]["vapid_claims"] is not calls[1]["vapid_claims"]


def test_a_device_on_a_port_signs_with_its_host_alone(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, store: DeviceStore
) -> None:
    # The seller's test copy runs behind `tailscale serve --https=8443`.
    subscription = Subscription.model_validate(
        {"endpoint": ENDPOINT, "keys": {"p256dh": "BPub", "auth": "a1"}}
    )
    device = store.add(subscription, name="iPhone", origin=ORIGIN + ":8443", now=NOW)
    calls = _patch_webpush(monkeypatch, _Answer(201))

    WebPushSender(workspace).send(device, PUSH)

    claims = calls[0]["claims_seen"]
    assert claims == {"sub": ORIGIN}
    # py_vapid's own check, which refuses a `sub` with a port.
    vapid_keys(workspace).private.sign({**claims, "aud": "https://web.push.apple.com"})


def test_a_gone_subscription_removes_the_device(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, store: DeviceStore, device: Device
) -> None:
    refused = WebPushException("Push failed: 410 Gone", response=_Answer(410, "unsubscribed"))
    _patch_webpush(monkeypatch, refused)

    delivery = deliver(store, WebPushSender(workspace), device, PUSH, now=NOW)

    assert (delivery.ok, delivery.status, delivery.gone) == (False, 410, True)
    assert store.all() == []


def test_a_network_error_is_a_failed_delivery_and_keeps_the_device(
    monkeypatch: pytest.MonkeyPatch, workspace: Workspace, store: DeviceStore, device: Device
) -> None:
    _patch_webpush(monkeypatch, requests.ConnectionError("no route to host"))

    delivery = deliver(store, WebPushSender(workspace), device, PUSH, now=NOW)

    assert (delivery.ok, delivery.status, delivery.gone) == (False, None, False)
    assert "push service" in delivery.reason
    assert store.all() == [device]


def test_a_delivered_push_records_when_it_reached_the_device(
    store: DeviceStore, device: Device
) -> None:
    sender = RecordingSender()

    delivery = deliver(store, sender, device, PUSH, now=NOW)

    assert delivery.ok
    assert sender.sent == [(device, PUSH)]
    assert store.all() == [device.model_copy(update={"last_reached_at": NOW})]


def test_the_recording_sender_can_answer_gone(store: DeviceStore, device: Device) -> None:
    deliver(store, RecordingSender(gone={device.id}), device, PUSH, now=NOW)

    assert store.all() == []


def test_no_sender_sends_nothing(
    monkeypatch: pytest.MonkeyPatch, store: DeviceStore, device: Device
) -> None:
    calls = _patch_webpush(monkeypatch, _Answer(201))

    delivery = deliver(store, NoSender(), device, PUSH, now=NOW)

    assert calls == []
    assert (delivery.ok, delivery.gone) == (False, False)
    assert store.all() == [device]
