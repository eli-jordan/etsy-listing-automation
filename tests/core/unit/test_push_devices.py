"""The devices that turned notifications on, kept in ``.state/push/devices.json`` (technical
design, *Devices*): one per subscription endpoint, found by its endpoint, removed by its id."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.push.devices import DeviceStore, Subscription
from etsy_listings.core.workspace.workspace import Workspace

ORIGIN = "https://studio.tailnet.ts.net"
MONDAY = datetime(2026, 12, 7, 9, 30, tzinfo=UTC)
TUESDAY = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)


def _subscription(
    endpoint: str = "https://web.push.apple.com/QAbc", auth: str = "a1"
) -> Subscription:
    return Subscription.model_validate(
        {"endpoint": endpoint, "keys": {"p256dh": "BPub", "auth": auth}}
    )


@pytest.fixture
def store(workspace_root: Path) -> DeviceStore:
    return DeviceStore(Workspace.discover(root_override=workspace_root))


def test_an_added_device_is_kept_and_found_by_its_endpoint(
    store: DeviceStore, workspace_root: Path
) -> None:
    added = store.add(_subscription(), name="iPhone", origin=ORIGIN, now=MONDAY)

    reopened = DeviceStore(Workspace.discover(root_override=workspace_root))
    assert reopened.all() == [added]
    assert reopened.by_endpoint("https://web.push.apple.com/QAbc") == added
    assert reopened.by_endpoint("https://web.push.apple.com/other") is None
    assert len(added.id) == 12
    assert (added.name, added.origin, added.created_at, added.last_reached_at) == (
        "iPhone",
        ORIGIN,
        MONDAY,
        None,
    )


def test_subscribing_again_replaces_the_device_with_that_endpoint(store: DeviceStore) -> None:
    store.add(_subscription(auth="old"), name="iPhone", origin=ORIGIN, now=MONDAY)
    other = store.add(
        _subscription("https://web.push.apple.com/QOther"), name="iPhone", origin=ORIGIN, now=MONDAY
    )

    again = store.add(_subscription(auth="new"), name="iPhone", origin=ORIGIN, now=TUESDAY)

    assert store.all() == [other, again]
    assert (again.subscription.keys.auth, again.created_at) == ("new", TUESDAY)


def test_a_removed_device_is_gone(store: DeviceStore) -> None:
    kept = store.add(
        _subscription("https://web.push.apple.com/QKept"), name="iPhone", origin=ORIGIN, now=MONDAY
    )
    removed = store.add(_subscription(), name="iPhone", origin=ORIGIN, now=MONDAY)

    assert store.remove(removed.id) is True
    assert store.remove(removed.id) is False
    assert store.all() == [kept]
    assert store.find(removed.id) is None
    assert store.find(kept.id) == kept


def test_a_push_reaching_a_device_is_recorded(store: DeviceStore) -> None:
    device = store.add(_subscription(), name="iPhone", origin=ORIGIN, now=MONDAY)

    store.reached(device.id, now=TUESDAY)

    found = store.find(device.id)
    assert found is not None
    assert found.last_reached_at == TUESDAY
