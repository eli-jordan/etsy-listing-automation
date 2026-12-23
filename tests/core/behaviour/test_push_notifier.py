"""The notifier's minute check (technical design, *The notifier*; spec, *What pushes* and
*Catch-up*): it compares what needs the seller now with what it last pushed about, pushes what
joined, and writes down what it saw, even when it pushed nothing."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.receipts import outbox
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.model import Order, PrintifyShip
from etsy_listings.core.push.alerts import AlertId
from etsy_listings.core.push.devices import Device, DeviceStore, Subscription
from etsy_listings.core.push.needs import Reason
from etsy_listings.core.push.notifier import Notifier
from etsy_listings.core.push.sender import Delivery, Push, RecordingSender
from etsy_listings.core.workspace.sqlite import state_db

from tests.support.push import ITEM, Orders, ShopAlerts, push_workspace

NOW = datetime(2026, 12, 8, 9, 30).astimezone()
"""On the PC's clock, as the notifier reads dates and the roll-up time: a date a push names
(the sign-in alert's "December 20") is the same in every time zone."""
ORIGIN = "https://studio.tailnet.ts.net"
CARD = f"{ITEM} · Ivory · L"
"""A custom order's first line: the item with its colour and size from the order card."""


def order_push(title: str, body: str, receipt: int, badge: int) -> Push:
    return Push(
        title=title,
        body=body,
        path=f"/orders/{receipt}",
        badge=badge,
        tag=f"order-{receipt}",
    )


def summary_push(body: str, count: int, badge: int) -> Push:
    return Push(
        title=f"📋 {count} orders need you",
        body=body,
        path="/orders",
        badge=badge,
        tag="needs-you",
    )


class Shop:
    """A workspace with its orders, the seller's devices and the pushes they got."""

    def __init__(self, root: Path) -> None:
        self.workspace = push_workspace(root)
        self.orders = Orders(self.workspace, NOW)
        self.devices = DeviceStore(self.workspace)
        self.sender = RecordingSender()
        self.alerts = ShopAlerts(self.workspace, lambda: self.now)
        self.settings: dict[str, bool | str] = {"rollup": False}
        """The roll-up has its own tests: off here, so other pushes are the only ones."""
        self._write_settings()

    @property
    def now(self) -> datetime:
        return self.orders.now

    @now.setter
    def now(self, now: datetime) -> None:
        """The orders added from now on are written as of then, too."""
        self.orders.now = now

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
    assert shop.check() == [order_push("📸 Ask Mei for a new photo", CARD, mei, 3)]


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

    pushed = order_push("💬 Answer Sarah's question", CARD, sarah, 1)
    assert sorted(device.name for device, _ in seeded.sender.sent) == ["iPhone", "iPhone"]
    assert {push for _, push in seeded.sender.sent} == {pushed}


def test_several_new_orders_make_one_summary(seeded: Shop) -> None:
    seeded.orders.add("shipped", "Tom")
    seeded.orders.add("proof_ready", "Priya")
    seeded.orders.add("needs_photo", "Mei")

    assert seeded.check() == [
        summary_push("Priya's proof, Mei's photo and Tom's shipped note", 3, 3)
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
    assert [push.title for push in seeded.check()] == ["💬 Answer Sarah's question"]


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
    assert "Tom" in push.title
    assert push.badge == 2


def test_a_custom_order_handed_to_its_follow_up_pushes_when_its_message_is_due(
    seeded: Shop,
) -> None:
    jo = seeded.orders.add("on_hold_in_printify", "Jo")
    assert [push.title for push in seeded.check()] == ["✅ Approve Jo's order in Printify"]

    def shipped(order: Order) -> Order:
        assert order.custom is not None
        custom = order.custom.model_copy(update={"status": "shipped"})
        return order.model_copy(update={"custom": custom, "shipped_at": NOW - timedelta(hours=1)})

    OrderStore(seeded.workspace).update(jo, shipped)
    assert seeded.check() == [order_push("📩 Send Jo the shipped note", CARD, jo, 1)]


def test_a_ship_by_date_at_risk_pushes_even_when_the_order_already_needed_the_seller(
    seeded: Shop,
) -> None:
    receipt = seeded.orders.add("printify_approval", "Sarah")
    seeded.check()

    def due_soon(order: Order) -> Order:
        late = PrintifyShip(status="on-hold")
        return order.model_copy(
            update={"ship_by": NOW + timedelta(hours=30), "printify_ship": late}
        )

    OrderStore(seeded.workspace).update(receipt, due_soon)

    [push] = seeded.check()
    assert push.title == "⏰ Sarah's order may ship late"
    assert push.body == f"⚠️ Ship by 9 Dec · It's still on hold in Printify\n{ITEM}"
    assert push.path == f"/orders/{receipt}"
    assert seeded.check() == []


def test_a_send_pushes_once_it_is_given_up_and_never_while_it_is_retried(seeded: Shop) -> None:
    jo = seeded.orders.send_failed("Jo", maybe_sent=False)
    assert seeded.check() == [], "a note the seller approved isn't ready for them again"
    pushed: list[Push] = []

    for minutes in (1, 3, 7, 15, 30):
        seeded.now = NOW + timedelta(minutes=minutes)
        seeded.orders.fails_to_send(jo, at=seeded.now, maybe_sent=False)
        pushed += seeded.check()

    assert pushed == [
        Push(
            title="❗ A message to Jo didn't send",
            body=ITEM,
            path=f"/orders/{jo}",
            badge=1,
            tag=f"order-{jo}",
        )
    ]
    assert seeded.check() == []
    outbox.approve(seeded.workspace, jo, "shipped", "The shipped message.", now=seeded.now)
    assert seeded.check() == []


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

    assert seeded.check() == [summary_push("Noor's blocked order and Tom's shipped note", 2, 3)]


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
            title="⚠️ Etsy orders aren't syncing",
            body="New orders may be missing. Sync now from Orders.",
            path="/orders",
            badge=0,
            tag="alert-etsy_sync",
        ),
    ),
    (
        "messages",
        Push(
            title="⚠️ Buyer messages aren't reaching the app",
            body="Etsy may have changed its page. The Orders page says what to fix.",
            path="/orders",
            badge=0,
            tag="alert-messages",
        ),
    ),
    (
        "etsy_sign_in",
        Push(
            title="⚠️ Etsy sign-in ends in 12 days",
            body="Sign in again before December 20, or orders stop syncing.",
            path="/admin?section=connected",
            badge=0,
            tag="alert-etsy_sign_in",
        ),
    ),
    (
        "backup",
        Push(
            title="⚠️ Backups need attention",
            body="Open Backup in Admin to see what's wrong.",
            path="/admin?section=backup",
            badge=0,
            tag="alert-backup",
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
    assert [push.title for push in seeded.check()] == ["⚠️ Etsy sign-in ends in 12 days"]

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


def local(day: int, hour: int, minute: int = 0) -> datetime:
    """December 2026 on the PC's clock, where the roll-up time is read. The 8th is a Tuesday."""
    return datetime(2026, 12, day, hour, minute).astimezone()


@pytest.fixture
def morning(shop: Shop) -> Shop:
    """The roll-up on at 10:00, a phone on and one check made at 09:00 on Monday the 7th."""
    shop.mute(rollup=True, rollup_time="10:00")
    shop.now = local(7, 9)
    shop.phone()
    assert shop.check() == []
    return shop


def rollup(title: str, body: str, badge: int) -> Push:
    return Push(title=f"☀️ {title}", body=body, path="/orders", badge=badge, tag="rollup")


def test_the_rollup_goes_once_a_day_at_its_time(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    assert len(morning.check()) == 1

    morning.now = local(8, 9, 59)
    assert morning.check() == []
    morning.now = local(8, 10)
    assert morning.check() == [
        rollup("1 order needs you", "Oldest: Sarah's question, since yesterday.", 1)
    ]
    for later in (local(8, 10, 1), local(8, 23, 59)):
        morning.now = later
        assert morning.check() == []

    morning.now = local(9, 10, 30)
    assert morning.check() == [
        rollup("1 order needs you", "Oldest: Sarah's question, since Monday.", 1)
    ]


def test_a_rollup_missed_earlier_today_goes_at_start(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    morning.check()
    # The server stops at 09:00 and starts again at 13:00.
    morning.now = local(7, 13)
    assert morning.check() == [
        rollup("1 order needs you", "Oldest: Sarah's question, since today.", 1)
    ]


def test_a_rollup_from_a_day_the_server_was_down_never_goes(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    morning.check()
    # Down from Monday 09:00 until Tuesday 08:00: Monday's roll-up is gone.
    morning.now = local(8, 8)
    assert morning.check() == []
    morning.now = local(8, 10)
    assert [push.title for push in morning.check()] == ["☀️ 1 order needs you"]


def test_a_day_with_nothing_waiting_has_no_rollup(morning: Shop) -> None:
    morning.now = local(7, 10)
    assert morning.check() == []

    morning.now = local(7, 11)
    sarah = morning.orders.add("question", "Sarah")
    assert [push.path for push in morning.check()] == [f"/orders/{sarah}"]


def test_the_rollup_counts_the_orders_and_names_the_oldest(shop: Shop) -> None:
    shop.mute(rollup=True, rollup_time="10:00")
    shop.now = local(1, 9)
    shop.phone()
    shop.check()
    shop.orders.add("shipped", "Tom")
    shop.check()
    shop.now = local(7, 9)
    shop.orders.add("proof_ready", "Priya")
    shop.orders.add("needs_photo", "Mei")
    shop.check()

    shop.now = local(8, 10)
    assert shop.check() == [
        rollup("3 orders need you", "Oldest: Tom's shipped note, since Dec 1.", 3)
    ]


def test_the_rollup_adds_each_open_alert(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    morning.alerts.open("etsy_sign_in", sign_in_days=12)
    morning.alerts.open("backup")
    morning.check()

    morning.now = local(8, 10)
    assert morning.check() == [
        rollup(
            "1 order needs you",
            "Oldest: Sarah's question, since yesterday.\nAlso: Etsy sign-in ends in 11 days.\n"
            "Also: Backups need attention.",
            1,
        )
    ]


def test_the_rollup_leaves_out_muted_kinds_but_the_badge_counts_them(morning: Shop) -> None:
    morning.orders.add("shipped", "Tom")
    morning.alerts.open("backup")
    morning.check()
    morning.now = local(7, 9, 30)
    morning.orders.add("question", "Sarah")
    morning.check()
    morning.mute(follow_ups=False, alerts=False)

    morning.now = local(8, 10)
    assert morning.check() == [
        rollup("1 order needs you", "Oldest: Sarah's question, since yesterday.", 2)
    ]


def test_a_day_with_only_muted_orders_has_no_rollup(morning: Shop) -> None:
    morning.orders.add("shipped", "Tom")
    morning.check()
    morning.mute(follow_ups=False)

    morning.now = local(8, 10)
    assert morning.check() == []


def test_with_no_orders_waiting_the_rollup_leads_with_an_alert(morning: Shop) -> None:
    morning.alerts.open("etsy_sign_in", sign_in_days=12)
    morning.alerts.open("backup")
    morning.check()

    morning.now = local(8, 10)
    [push] = morning.check()
    assert (push.title, push.path, push.badge) == ("⚠️ Etsy sign-in ends in 11 days", "/orders", 0)
    assert push.body.endswith(", or orders stop syncing.\nAlso: Backups need attention.")


def test_a_rollup_due_with_a_new_order_goes_after_it(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    morning.check()

    morning.now = local(8, 10)
    mei = morning.orders.add("needs_photo", "Mei")
    assert morning.check() == [
        order_push("📸 Ask Mei for a new photo", CARD, mei, 2),
        rollup("2 orders need you", "Oldest: Sarah's question, since yesterday.", 2),
    ]


def test_the_rollup_switched_off_never_goes(morning: Shop) -> None:
    morning.orders.add("question", "Sarah")
    morning.check()
    morning.mute(rollup=False)

    morning.now = local(8, 10)
    assert morning.check() == []


def test_notifier_persists_state_in_state_db_without_legacy_json(seeded: Shop) -> None:
    sarah = seeded.orders.add("question", "Sarah")
    assert [push.path for push in seeded.check()] == [f"/orders/{sarah}"]
    assert seeded.workspace.state_db_file().is_file()
    assert not (seeded.workspace.push_dir() / "notified.json").exists()


def test_unreadable_notified_state_logs_and_starts_afresh(
    seeded: Shop, caplog: pytest.LogCaptureFixture
) -> None:
    seeded.orders.add("question", "Sarah")
    with state_db(seeded.workspace).write() as conn:
        conn.execute(
            "INSERT INTO push_notified (id, payload_json) VALUES (1, ?) "
            "ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json",
            ("{not json",),
        )

    with caplog.at_level(logging.WARNING):
        pushes = seeded.check()

    assert pushes == []
    assert "push_notified is unreadable" in caplog.text
    assert not (seeded.workspace.push_dir() / "notified.json").exists()
