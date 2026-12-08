"""The devices that turned notifications on, kept in ``.state/push/devices.json``.

A subscription's endpoint is a secret capability URL: log its host and the device's id, never
the endpoint itself."""

from __future__ import annotations

import json
import secrets
import threading
from datetime import datetime

from pydantic import BaseModel, ConfigDict, TypeAdapter

from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

DEVICES_FILE = "devices.json"


class SubscriptionKeys(BaseModel):
    model_config = ConfigDict(frozen=True)

    p256dh: str
    auth: str


class Subscription(BaseModel):
    """``PushSubscription.toJSON()``'s endpoint and keys."""

    model_config = ConfigDict(frozen=True)

    endpoint: str
    keys: SubscriptionKeys


class Device(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    subscription: Subscription
    name: str
    origin: str
    """The HTTPS origin the subscription was made on: where a tap opens, and the VAPID ``sub``."""
    created_at: datetime
    last_reached_at: datetime | None = None
    """When the push service last accepted a push for it."""


_DEVICES = TypeAdapter(list[Device])


class DeviceStore:
    """One per app: the lock is in process."""

    def __init__(self, workspace: Workspace) -> None:
        self._path = workspace.push_dir() / DEVICES_FILE
        self._lock = threading.Lock()

    def all(self) -> list[Device]:
        with self._lock:
            return self._read()

    def find(self, device_id: str) -> Device | None:
        return next((d for d in self.all() if d.id == device_id), None)

    def by_endpoint(self, endpoint: str) -> Device | None:
        return next((d for d in self.all() if d.subscription.endpoint == endpoint), None)

    def add(self, subscription: Subscription, *, name: str, origin: str, now: datetime) -> Device:
        """A subscription with a device's endpoint replaces that device rather than adding a
        second one."""
        device = Device(
            id=secrets.token_hex(6),
            subscription=subscription,
            name=name,
            origin=origin,
            created_at=now,
        )
        with self._lock:
            kept = [d for d in self._read() if d.subscription.endpoint != subscription.endpoint]
            self._write([*kept, device])
        return device

    def remove(self, device_id: str) -> bool:
        with self._lock:
            devices = self._read()
            kept = [d for d in devices if d.id != device_id]
            if len(kept) == len(devices):
                return False
            self._write(kept)
            return True

    def reached(self, device_id: str, *, now: datetime) -> None:
        with self._lock:
            self._write(
                [
                    d.model_copy(update={"last_reached_at": now}) if d.id == device_id else d
                    for d in self._read()
                ]
            )

    def _read(self) -> list[Device]:
        try:
            raw = read_bytes_retrying(self._path)
        except FileNotFoundError:
            return []
        return _DEVICES.validate_python(json.loads(raw))

    def _write(self, devices: list[Device]) -> None:
        write_json_atomic(self._path, _DEVICES.dump_python(devices, mode="json"))
