"""The minute check that decides what to push (technical design, *The notifier*; ADR-0072): what
needs the seller now, compared with what it last pushed about in ``.state/push/notified.json``.

There is no event bus for orders, so comparing is also how it catches what the clock changes on
its own, what changed on the desktop and what changed while the server was down (spec,
*Catch-up*)."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable, Sequence
from datetime import UTC, date, datetime

from pydantic import BaseModel, ValidationError

from etsy_listings.core.application.backup_overview import BackupOverview
from etsy_listings.core.config.notifications import NotificationsSettings
from etsy_listings.core.push.alerts import Alert, AlertId, open_alerts
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.needs import Need, Reason, kind_of, needs_you
from etsy_listings.core.push.sender import Push, PushSender, deliver
from etsy_listings.core.push.wording import alert_push, needs_you_push, summary
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

STATE_FILE = "notified.json"

Clock = Callable[[], datetime]
BackupView = Callable[[], BackupOverview]


def _utc_now() -> datetime:
    return datetime.now(UTC)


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


class Notifier:
    """One per app, run by the ``push`` timed job; the scheduler never runs it twice at once."""

    def __init__(
        self,
        workspace: Workspace,
        devices: DeviceStore,
        sender: PushSender,
        *,
        backup: BackupView | None = None,
        clock: Clock = _utc_now,
    ) -> None:
        """``backup`` is the app's ``BackupCoordinator.overview``: without one, no backup alert."""
        self._workspace = workspace
        self._devices = devices
        self._sender = sender
        self._backup = backup
        self._clock = clock
        self._file = workspace.push_dir() / STATE_FILE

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
            pushes += _pushes(before, needs, settings)
            pushes += _alert_pushes(before, alerts, settings, badge=len(needs))
        # Step 9 before any send: a push that fails is not retried, the roll-up reminds.
        self._write(_seen(before, needs, alerts, now))
        for push in pushes:
            for device in devices:
                deliver(self._devices, self._sender, device, push, now=now)
        if pushes:
            _log.info("pushed %d notification(s) to %d device(s)", len(pushes), len(devices))

    def _read(self) -> NotifiedState | None:
        try:
            raw = read_bytes_retrying(self._file)
        except FileNotFoundError:
            return None
        try:
            return NotifiedState.model_validate(json.loads(raw))
        except (ValueError, ValidationError):
            _log.warning("%s is unreadable; the next check starts afresh", self._file)
            return None

    def _write(self, state: NotifiedState) -> None:
        write_json_atomic(self._file, state.model_dump(mode="json"))


def _pushes(
    before: NotifiedState, needs: Sequence[Need], settings: NotificationsSettings
) -> list[Push]:
    """Steps 4, 5 and 8. Step 6 (alerts) and step 7 (the roll-up, after the rest) add theirs."""
    joined = [need for need in needs if _joined(before, need)]
    audible = [need for need in joined if _on(settings, need)]
    badge = len(needs)  # step 8: every order in Needs you, muted kinds included
    if not audible:
        return []
    if len(audible) == 1:
        return [needs_you_push(audible[0], badge=badge)]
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


def _joined(before: NotifiedState, need: Need) -> bool:
    """New to Needs you, or back in it for the other kind of reason: a custom order's decision
    that became a due follow-up message pushes again."""
    seen = before.orders.get(need.receipt)
    return seen is None or kind_of(seen.reason) != need.kind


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
