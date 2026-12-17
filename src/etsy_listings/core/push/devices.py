"""The devices that turned notifications on, kept in ``state.db`` (ADR-0078).

A subscription's endpoint is a secret capability URL: log its host and the device's id, never
the endpoint itself."""

from __future__ import annotations

import secrets
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.workspace.sqlite import state_db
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


class DeviceStore:
    """Persists subscribed push devices in ``state.db`` under ``BEGIN IMMEDIATE`` (ADR-0078)."""

    def __init__(self, workspace: Workspace) -> None:
        self._db = state_db(workspace)

    def all(self) -> list[Device]:
        with self._db.read() as conn:
            rows = conn.execute("SELECT payload_json FROM push_devices ORDER BY rowid").fetchall()
        return [Device.model_validate_json(str(row[0])) for row in rows]

    def find(self, device_id: str) -> Device | None:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT payload_json FROM push_devices WHERE id = ?", (device_id,)
            ).fetchone()
        return None if row is None else Device.model_validate_json(str(row[0]))

    def by_endpoint(self, endpoint: str) -> Device | None:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT payload_json FROM push_devices WHERE endpoint = ?", (endpoint,)
            ).fetchone()
        return None if row is None else Device.model_validate_json(str(row[0]))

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
        with self._db.write() as conn:
            conn.execute("DELETE FROM push_devices WHERE endpoint = ?", (subscription.endpoint,))
            conn.execute(
                "INSERT INTO push_devices (id, endpoint, payload_json) VALUES (?, ?, ?)",
                (device.id, subscription.endpoint, device.model_dump_json()),
            )
        return device

    def remove(self, device_id: str) -> bool:
        with self._db.write() as conn:
            cursor = conn.execute("DELETE FROM push_devices WHERE id = ?", (device_id,))
        return cursor.rowcount > 0

    def reached(self, device_id: str, *, now: datetime) -> None:
        with self._db.write() as conn:
            row = conn.execute(
                "SELECT payload_json FROM push_devices WHERE id = ?", (device_id,)
            ).fetchone()
            if row is None:
                return
            updated = Device.model_validate_json(str(row[0])).model_copy(
                update={"last_reached_at": now}
            )
            conn.execute(
                "UPDATE push_devices SET payload_json = ? WHERE id = ?",
                (updated.model_dump_json(), device_id),
            )
