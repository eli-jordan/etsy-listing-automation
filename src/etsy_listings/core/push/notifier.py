"""The minute check that decides what to push (technical design, *The notifier*; ADR-0072): what
needs the seller now, compared with what it last pushed about in ``state.db`` (ADR-0078).

There is no event bus for orders, so comparing is also how it catches what the clock changes on
its own, what changed on the desktop and what changed while the server was down (spec,
*Catch-up*)."""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from datetime import date, datetime, time

from pydantic import BaseModel, ValidationError

from etsy_listings.core.application.backup_overview import BackupOverview
from etsy_listings.core.clock import utc_now
from etsy_listings.core.config.notifications import NotificationsSettings
from etsy_listings.core.push.alerts import Alert, AlertId, open_alerts
from etsy_listings.core.push.devices import Device, DeviceStore
from etsy_listings.core.push.needs import Need, Reason, kind_of, needs_you
from etsy_listings.core.push.sender import Push, PushSender, deliver
from etsy_listings.core.push.wording import ETSY_URL, alert_push, needs_you_push, rollup, summary
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

STATE_FILE = "notified.json"

Clock = Callable[[], datetime]
BackupView = Callable[[], BackupOverview]


class Notified(BaseModel):
    reason: Reason
    since: datetime
    """When the order joined Needs you, as far as the notifier saw: the roll-up's "since"."""


class NotifiedState(BaseModel):
    orders: dict[int, Notified] = {}
    """Every order in Needs you at the last check, pushed about or muted."""
    alerts: list[AlertId] = []
    """The shop alerts open at the last check, pushed about or muted."""
    rollup_sent_on: date | None = None
    """The last day the roll-up's time came, on the PC's clock: sent, or skipped because
    nothing was waiting or no device was on, so it goes at most once a day."""


class Notifier:
    """One per app, run by the ``push`` timed job; the scheduler never runs it twice at once."""

    def __init__(  # noqa: PLR0913 -- the keyword arguments are optional wiring with defaults
        self,
        workspace: Workspace,
        devices: DeviceStore,
        sender: PushSender,
        *,
        backup: BackupView | None = None,
        clock: Clock = utc_now,
        etsy_url: str = ETSY_URL,
    ) -> None:
        """``backup`` is the app's ``BackupCoordinator.overview``: without one, no backup alert.
        ``etsy_url`` is where a templated message's button opens Etsy: a simulator's own."""
        self._workspace = workspace
        self._devices = devices
        self._sender = sender
        self._backup = backup
        self._clock = clock
        self._etsy_url = etsy_url
        self._db = state_db(workspace)

    def check(self) -> None:
        now = self._clock()
        settings = self._workspace.capture_settings().notifications
        needs = needs_you(self._workspace, now=now)
        backup = None if self._backup is None else self._backup()
        alerts = open_alerts(self._workspace, backup=backup, now=now)
        before = self._read()
        devices = self._devices.all()
        # Steps 2 and 3: with no state yet, or no device to reach, only write down what needs
        # the seller, so turning notifications on never announces everything already waiting.
        pushes: list[Push] = []
        if before is not None and devices:
            pushes += _pushes(before, needs, settings, self._etsy_url)
            pushes += _alert_pushes(before, alerts, settings, badge=len(needs))
        after = _seen(before, needs, alerts, now)
        if _rollup_due(after, settings, now):
            # Step 7, after the rest. A quiet check passes the day's roll-up too, or the first
            # device to turn on after the roll-up time would hear everything already waiting.
            today = now.astimezone().date()
            if before is not None and devices:
                pushes += _rollup(after, needs, alerts, settings, today)
            after = after.model_copy(update={"rollup_sent_on": today})
        # Step 9 before any send: a push that fails is not retried, the roll-up reminds.
        self._write(after)
        self._send(pushes, devices, now)

    def _send(self, pushes: Sequence[Push], devices: Sequence[Device], now: datetime) -> None:
        for push in pushes:
            for device in devices:
                deliver(self._devices, self._sender, device, push, now=now)
        if pushes:
            _log.info("pushed %d notification(s) to %d device(s)", len(pushes), len(devices))

    def _read(self) -> NotifiedState | None:
        with self._db.read() as conn:
            row = conn.execute("SELECT payload_json FROM push_notified WHERE id = 1").fetchone()
        if row is None:
            return None
        try:
            return NotifiedState.model_validate_json(str(row[0]))
        except ValidationError as exc:
            _log.warning("push_notified is unreadable; the next check starts afresh: %s", exc)
            return None

    def _write(self, state: NotifiedState) -> None:
        with self._db.write() as conn:
            conn.execute(
                "INSERT INTO push_notified (id, payload_json) VALUES (1, ?) "
                "ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json",
                (state.model_dump_json(),),
            )


def _pushes(
    before: NotifiedState, needs: Sequence[Need], settings: NotificationsSettings, etsy_url: str
) -> list[Push]:
    """Steps 4, 5 and 8. Step 6 (alerts) and step 7 (the roll-up, after the rest) add theirs."""
    joined = [need for need in needs if _joined(before, need)]
    audible = [need for need in joined if _on(settings, need)]
    badge = len(needs)  # step 8: every order in Needs you, muted kinds included
    if not audible:
        return []
    if len(audible) == 1:
        return [needs_you_push(audible[0], badge=badge, etsy_url=etsy_url)]
    return [summary(audible, badge=badge)]


def _alert_pushes(
    before: NotifiedState,
    alerts: Sequence[Alert],
    settings: NotificationsSettings,
    *,
    badge: int,
) -> list[Push]:
    """Step 6: once when it opens. One that opened while muted was recorded, so it never
    pushes later; the roll-up repeats an open one."""
    if not settings.alerts:
        return []
    return [alert_push(alert, badge=badge) for alert in alerts if alert.id not in before.alerts]


def _rollup_due(state: NotifiedState, settings: NotificationsSettings, now: datetime) -> bool:
    """At or past the roll-up time on the PC's clock, and not yet today. A day the server was
    down for never gets its roll-up: only today's is compared."""
    if not settings.rollup:
        return False
    local = now.astimezone()
    return local.time() >= time.fromisoformat(settings.rollup_time) and (
        state.rollup_sent_on != local.date()
    )


def _rollup(
    state: NotifiedState,
    needs: Sequence[Need],
    alerts: Sequence[Alert],
    settings: NotificationsSettings,
    today: date,
) -> list[Push]:
    """Muted kinds are neither counted nor named; no push when nothing is left to say."""
    audible = [need for need in needs if _on(settings, need)]
    shown = list(alerts) if settings.alerts else []
    if not audible and not shown:
        return []
    oldest = None
    if audible:
        oldest = min(
            ((need, state.orders[need.receipt].since) for need in audible),
            key=lambda pair: pair[1],
        )
    return [rollup(oldest, len(audible), shown, today=today, badge=len(needs))]


def _joined(before: NotifiedState, need: Need) -> bool:
    """New to Needs you, or back in it for the other kind of reason: a custom order's decision
    that became a due follow-up message pushes again. So does an order already there whose
    ship-by date is now at risk: that can't wait for the roll-up."""
    seen = before.orders.get(need.receipt)
    if seen is None or kind_of(seen.reason) != need.kind:
        return True
    return need.reason == "ship_by_risk" and seen.reason != "ship_by_risk"


def _on(settings: NotificationsSettings, need: Need) -> bool:
    return settings.follow_ups if need.kind == "follow_ups" else settings.orders


def _seen(
    before: NotifiedState | None,
    needs: Sequence[Need],
    alerts: Sequence[Alert],
    now: datetime,
) -> NotifiedState:
    """An order that left Needs you, or an alert that cleared, is forgotten, so coming back
    pushes again."""
    kept = before or NotifiedState()
    orders = {
        need.receipt: Notified(
            reason=need.reason,
            since=seen.since if (seen := kept.orders.get(need.receipt)) else now,
        )
        for need in needs
    }
    return kept.model_copy(update={"orders": orders, "alerts": [alert.id for alert in alerts]})
