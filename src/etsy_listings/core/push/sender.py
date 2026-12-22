"""Sending one push to one device: the Declarative Web Push payload Safari shows and badges by
itself (iOS 18.4+), signed with the server's VAPID key. Chrome has no declarative push, so the
app's service worker shows it there, with the ``extras`` Safari never reads: the order's
picture and, for a few kinds, a button that opens Printify or Etsy."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol
from urllib.parse import urlsplit

import pywebpush

from etsy_listings.core.push.devices import Device, DeviceStore
from etsy_listings.core.push.keys import vapid_keys
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

DECLARATIVE = 8030
"""The ``web_push`` magic number that marks a Declarative Web Push message."""
TTL_SECONDS = 12 * 3600
"""How long the push service keeps a push for a phone that is off; the roll-up reminds after."""
TIMEOUT_SECONDS = 15
_GONE = frozenset({404, 410})
"""The push service's answer for a subscription that no longer exists: the app was deleted
from the Home Screen, or the subscription expired."""
_REASON_LIMIT = 200


@dataclass(frozen=True)
class Push:
    title: str
    body: str
    path: str
    """An app path, such as ``/orders/4270000101``, opened on the device's own origin."""
    badge: int
    tag: str = ""
    """A newer push with the same tag replaces the one still showing: one per order, alert,
    summary or roll-up, so stale ones don't pile up. Empty: never replaced."""
    image: str | None = None
    """A public picture URL, shown beside the text where the browser can (Chrome)."""
    action: str = ""
    """The label of the one button (Chrome); empty for none."""
    action_url: str = ""
    """Where the button goes: a page on Printify or Etsy, opened in the browser."""


@dataclass(frozen=True)
class Delivery:
    ok: bool
    status: int | None
    """The push service's HTTP status; ``None`` when it wasn't reached."""
    gone: bool
    """The subscription no longer exists, so the device should be forgotten."""
    reason: str
    """Why it failed, short enough to show; empty when ``ok``."""


class PushSender(Protocol):
    def send(self, device: Device, push: Push) -> Delivery: ...


class WebPushSender:
    """Reaches Apple's push service over HTTPS. Never raises for a refusal or a network error."""

    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace

    def send(self, device: Device, push: Push) -> Delivery:
        subscription = device.subscription
        try:
            answer = pywebpush.webpush(
                subscription_info=subscription.model_dump(),
                data=json.dumps(_payload(device, push)),
                vapid_private_key=vapid_keys(self._workspace).private,
                # A fresh dict each time: pywebpush writes `aud` and `exp` into it.
                vapid_claims={"sub": _subject(device)},
                ttl=TTL_SECONDS,
                headers={"Urgency": "high"},
                timeout=TIMEOUT_SECONDS,
            )
        except pywebpush.WebPushException as exc:
            refused = exc.response
            if refused is None:
                return _unreached(device, exc)
            status = int(refused.status_code)
            _log.warning("push to device %s at %s refused: %s", device.id, _host(device), status)
            reason = f"{status}: {str(refused.text).strip()[:_REASON_LIMIT]}"
            return Delivery(ok=False, status=status, gone=status in _GONE, reason=reason)
        except OSError as exc:  # requests' errors are OSErrors
            return _unreached(device, exc)
        return Delivery(ok=True, status=int(answer.status_code), gone=False, reason="")


def _payload(device: Device, push: Push) -> dict[str, object]:
    notification: dict[str, object] = {
        "title": push.title,
        "body": push.body,
        "navigate": device.origin + push.path,
        "app_badge": str(push.badge),
    }
    if push.tag:
        notification["tag"] = push.tag
    # Outside ``notification``, which Safari validates: what only the service worker reads.
    extras: dict[str, object] = {}
    if push.image:
        extras["icon"] = push.image
    if push.action and push.action_url:
        extras["actions"] = [{"action": "go", "title": push.action}]
        extras["url"] = push.action_url
    payload: dict[str, object] = {"web_push": DECLARATIVE, "notification": notification}
    if extras:
        payload["extras"] = extras
    return payload


def _subject(device: Device) -> str:
    """The VAPID contact: the device's origin without its port, which py_vapid refuses (a test
    copy behind ``tailscale serve --https=8443`` has one)."""
    return f"https://{urlsplit(device.origin).hostname}"


def _unreached(device: Device, exc: Exception) -> Delivery:
    _log.warning("push to device %s at %s failed: %s", device.id, _host(device), type(exc).__name__)
    reason = f"Couldn't reach the push service ({type(exc).__name__})"
    return Delivery(ok=False, status=None, gone=False, reason=reason)


def _host(device: Device) -> str:
    """The endpoint is a secret capability URL; its host is safe to log."""
    return urlsplit(device.subscription.endpoint).hostname or "?"


@dataclass
class RecordingSender:
    """The test double: keeps every push, and answers 410 for the devices in ``gone``."""

    gone: set[str] = field(default_factory=set)
    sent: list[tuple[Device, Push]] = field(default_factory=list)

    def send(self, device: Device, push: Push) -> Delivery:
        self.sent.append((device, push))
        if device.id in self.gone:
            return Delivery(ok=False, status=410, gone=True, reason="410: gone")
        return Delivery(ok=True, status=201, gone=False, reason="")


class NoSender:
    """Sends nothing: the simulator's, so a workspace copied from the live one, devices and all,
    never reaches the seller's phone (ADR-0072, *Consequences*)."""

    def send(self, device: Device, push: Push) -> Delivery:
        del device, push
        return Delivery(
            ok=False,
            status=None,
            gone=False,
            reason="This server doesn't send notifications; start the simulator with --push.",
        )


def deliver(
    devices: DeviceStore, sender: PushSender, device: Device, push: Push, *, now: datetime
) -> Delivery:
    """Send, then forget a device the push service says is gone, or note that one was reached."""
    delivery = sender.send(device, push)
    if delivery.gone:
        devices.remove(device.id)
    elif delivery.ok:
        devices.reached(device.id, now=now)
    return delivery
