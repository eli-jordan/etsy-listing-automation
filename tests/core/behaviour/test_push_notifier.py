"""The notifier's minute check (technical design, *The notifier*; spec, *What pushes* and
*Catch-up*): it compares what needs the seller now with what it last pushed about, pushes what
joined, and writes down what it saw, even when it pushed nothing."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.model import Order
from etsy_listings.core.push.alerts import AlertId
from etsy_listings.core.push.devices import Device, DeviceStore, Subscription
from etsy_listings.core.push.needs import Reason
from etsy_listings.core.push.notifier import Notifier
from etsy_listings.core.push.sender import Delivery, Push, RecordingSender

from tests.support.push import ITEM, Orders, ShopAlerts, push_workspace

NOW = datetime(2026, 12, 8, 9, 30, tzinfo=UTC)
ORIGIN = "https://studio.tailnet.ts.net"


class Shop:
    """A workspace with its orders, the seller's devices and the pushes they got."""

    def __init__(self, root: Path) -> None:
        self.workspace = push_workspace(root)
        self.orders = Orders(self.workspace, NOW)
        self.devices = DeviceStore(self.workspace)
        self.sender = RecordingSender()
        self.now = NOW
        self.alerts = ShopAlerts(self.workspace, lambda: self.now)
        self.settings: dict[str, bool | str] = {"rollup": False}
        """The roll-up has its own tests: off here, so other pushes are the only ones."""
        self._write_settings()

    def phone(self, endpoint: str = "https://web.push.apple.com/QAbc") -> Device:
        subscription = Subscription.model_validate(
            {"endpoint": endpoint, "keys": {"p256dh": "BPub", "auth": "a1"}}
        )
        return self.devices.add(subscription, name="iPhone", origin=ORIGIN, now=self.now)

    def notifier(self) -> Notifier:
        """A new one each time, as after a restart: it knows only what it wrote down."""
        return Notifier(
            self.workspace,
            self.devices,
            self.sender,
            backup=self.alerts.overview,
            clock=lambda: self.now,
        )

    def check(self) -> list[Push]:
        """The pushes this check sent, once per push whatever the number of devices."""
        before = len(self.sender.sent)
        self.notifier().check()
        pushes: list[Push] = []
        for _device, push in self.sender.sent[before:]:
            if push not in pushes:
                pushes.append(push)
        return pushes

    def mute(self, **kinds: bool | str) -> None:
        """Admin → Notifications: each kind on or off, or the roll-up's time."""
        self.settings.update(kinds)
        self._write_settings()

    def _write_settings(self) -> None:
        lines = "".join(f"  {key}: {_yaml(value)}\n" for key, value in self.settings.items())
        self.workspace.settings_file().write_bytes(f"notifications:\n{lines}".encode())


def _yaml(value: object) -> str:
    if isinstance(value, str):
        return f'"{value}"'
    return "true" if value else "false"


@pytest.fixture
def shop(workspace_root: Path) -> Shop:
    return Shop(workspace_root)


@pytest.fixture
def seeded(shop: Shop) -> Shop:
    """A phone turned on and one check made, so what comes next is new."""
    shop.phone()
    assert shop.check() == []
    return shop


def test_the_first_check_pushes_nothing_already_waiting(shop: Shop) -> None:
    shop.phone()
    shop.orders.add("question", "Sarah")
    shop.orders.add("shipped", "Tom")

    assert shop.check() == []

    mei = shop.orders.add("needs_photo", "Mei")
    assert shop.check() == [
        Push(title="Mei's order needs a photo", body=ITEM, path=f"/orders/{mei}", badge=3)
    ]


def test_nothing_pushes_while_no_device_is_on(shop: Shop) -> None:
    shop.check()
    shop.orders.add("question", "Sarah")
    assert shop.check() == []

    shop.phone()
    assert shop.check() == []
    priya = shop.orders.add("proof_ready", "Priya")
    assert [push.path for push in shop.check()] == [f"/orders/{priya}"]


def test_one_new_order_gets_its_own_push_on_every_device(seeded: Shop) -> None:
    seeded.phone("https://web.push.apple.com/Second")
    sarah = seeded.orders.add("question", "Sarah")

    seeded.notifier().check()

    pushed = Push(
        title="Sarah has a question", body=f"About the {ITEM}", path=f"/orders/{sarah}", badge=1
    )
    assert sorted(device.name for device, _ in seeded.sender.sent) == ["iPhone", "iPhone"]
    assert {push for _, push in seeded.sender.sent} == {pushed}


def test_several_new_orders_make_one_summary(seeded: Shop) -> None:
    seeded.orders.add("shipped", "Tom")
    seeded.orders.add("proof_ready", "Priya")
    seeded.orders.add("needs_photo", "Mei")

    assert seeded.check() == [
        Push(
            title="3 orders need you",
            body="Priya's proof, Mei's photo and Tom's shipped note",
            path="/orders",
            badge=3,
        )
    ]


def test_an_order_staying_in_needs_you_pushes_once(seeded: Shop) -> None:
    sarah = seeded.orders.add("question", "Sarah")
    assert len(seeded.check()) == 1

    assert seeded.check() == []
    seeded.orders.set_status(sarah, "proof_ready")
    assert seeded.check() == []


def test_an_order_that_leaves_needs_you_and_comes_back_pushes_again(seeded: Shop) -> None:
    sarah = seeded.orders.add("question", "Sarah")
    assert len(seeded.check()) == 1

    seeded.orders.set_status(sarah, "proof_sent")
    assert seeded.check() == []
    seeded.orders.set_status(sarah, "question")
    assert [push.title for push in seeded.check()] == ["Sarah has a question"]


@pytest.mark.parametrize(
    ("kind", "muted", "heard"),
    [("orders", "question", "shipped"), ("follow_ups", "shipped", "question")],
)
def test_a_kind_switched_off_pushes_nothing_but_still_counts_in_the_badge(
    seeded: Shop, kind: str, muted: Reason, heard: Reason
) -> None:
    seeded.mute(**{kind: False})
    seeded.orders.add(muted, "Sarah")
    assert seeded.check() == []

    seeded.mute(**{kind: True})
    assert seeded.check() == [], "a muted order was recorded, so it never pushes later"
    seeded.orders.add(heard, "Tom")
    [push] = seeded.check()
    assert push.title.startswith("Tom")
    assert push.badge == 2


def test_a_custom_order_handed_to_its_follow_up_pushes_when_its_message_is_due(
    seeded: Shop,
) -> None:
    jo = seeded.orders.add("on_hold_in_printify", "Jo")
    assert [push.title for push in seeded.check()] == ["Jo's order is on hold in Printify"]

    def shipped(order: Order) -> Order:
        assert order.custom is not None
        custom = order.custom.model_copy(update={"status": "shipped"})
        return order.model_copy(update={"custom": custom, "shipped_at": NOW - timedelta(hours=1)})

    OrderStore(seeded.workspace).update(jo, shipped)
    assert seeded.check() == [
        Push(title="Jo's shipped note is ready", body=ITEM, path=f"/orders/{jo}", badge=1)
    ]


def test_every_push_counts_every_order_that_needs_the_seller(seeded: Shop) -> None:
    seeded.orders.add("question", "Sarah")
    seeded.orders.add("blocked", "Noor")
    seeded.check()
    seeded.orders.waiting()

    seeded.orders.add("delivered", "Tom")
    [push] = seeded.check()
    assert push.badge == 3


def test_orders_that_joined_while_the_server_was_down_push_as_one_summary(seeded: Shop) -> None:
    seeded.orders.add("question", "Sarah")
    seeded.check()
    # The server stops; two orders join while it is down.
    seeded.now += timedelta(hours=6)
    seeded.orders.add("shipped", "Tom")
    seeded.orders.add("blocked", "Noor")

    assert seeded.check() == [
        Push(
            title="2 orders need you",
            body="Noor's blocked order and Tom's shipped note",
            path="/orders",
            badge=3,
        )
    ]


class Failing:
    def send(self, device: Device, push: Push) -> Delivery:
        raise OSError("the push service is unreachable")


def test_a_failed_send_is_not_retried(seeded: Shop) -> None:
    seeded.orders.add("question", "Sarah")
    failing = Notifier(seeded.workspace, seeded.devices, Failing(), clock=lambda: seeded.now)
    with pytest.raises(OSError, match="unreachable"):
        failing.check()

    assert seeded.check() == []


def test_a_device_the_push_service_says_is_gone_is_forgotten(seeded: Shop) -> None:
    [phone] = seeded.devices.all()
    seeded.sender.gone.add(phone.id)
    seeded.orders.add("question", "Sarah")

    assert len(seeded.check()) == 1
    assert seeded.devices.all() == []


ALERTS: list[tuple[AlertId, Push]] = [
    (
        "etsy_sync",
        Push(
            title="Etsy orders aren't syncing",
            body="New orders may be missing. Sync now from Orders.",
            path="/orders",
            badge=0,
        ),
    ),
    (
        "messages",
        Push(
            title="Buyer messages aren't reaching the app",
            body="Etsy may have changed its page. The Orders page says what to fix.",
            path="/orders",
            badge=0,
        ),
    ),
    (
        "etsy_sign_in",
        Push(
            title="Etsy sign-in ends in 12 days",
            body="Sign in again before December 20, or orders stop syncing.",
            path="/admin?section=connected",
            badge=0,
        ),
    ),
    (
        "backup",
        Push(
            title="Backups need attention",
            body="Open Backup in Admin to see what's wrong.",
            path="/admin?section=backup",
            badge=0,
        ),
    ),
]


@pytest.mark.parametrize(("alert", "pushed"), ALERTS, ids=[alert for alert, _ in ALERTS])
def test_a_shop_alert_pushes_once_when_it_opens_and_again_only_after_it_clears(
    seeded: Shop, alert: AlertId, pushed: Push
) -> None:
    seeded.alerts.open(alert)
    assert seeded.check() == [pushed]
    seeded.now += timedelta(hours=1)
    assert seeded.check() == [], "still open: the roll-up repeats it, not another push"

    seeded.alerts.clear(alert)
    assert seeded.check() == [], "no push says it was fixed"
    seeded.alerts.open(alert)
    assert seeded.check() == [pushed]


def test_the_sign_in_alert_counting_down_does_not_push_again(seeded: Shop) -> None:
    seeded.alerts.open("etsy_sign_in", sign_in_days=12)
    assert [push.title for push in seeded.check()] == ["Etsy sign-in ends in 12 days"]

    seeded.alerts.open("etsy_sign_in", sign_in_days=11)
    seeded.now += timedelta(days=1)
    assert seeded.check() == []


def test_a_sign_in_further_off_than_two_weeks_raises_no_alert(seeded: Shop) -> None:
    seeded.alerts.open("etsy_sign_in", sign_in_days=15)
    assert seeded.check() == []


def test_shop_alerts_switched_off_push_nothing(seeded: Shop) -> None:
    seeded.mute(alerts=False)
    seeded.alerts.open("backup")
    assert seeded.check() == []

    seeded.mute(alerts=True)
    assert seeded.check() == [], "an alert that opened while muted was recorded"


def test_alerts_open_before_the_first_check_are_not_announced(shop: Shop) -> None:
    shop.phone()
    shop.alerts.open("etsy_sync")
    assert shop.check() == []


def test_an_alert_comes_after_the_orders_and_carries_the_badge(seeded: Shop) -> None:
    sarah = seeded.orders.add("question", "Sarah")
    seeded.alerts.open("backup")

    assert [(push.path, push.badge) for push in seeded.check()] == [
        (f"/orders/{sarah}", 1),
        ("/admin?section=backup", 1),
    ]
