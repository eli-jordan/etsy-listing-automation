"""Orders that need the seller for each push reason (technical design, *Wording*), written as the
app writes them: custom orders through ``transitions``, the rest as follow-ups."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal

from etsy_listings.core import connections
from etsy_listings.core.application.backup_overview import BackupOverview, BackupWarning
from etsy_listings.core.application.receipts import outbox
from etsy_listings.core.browser_extension import CaptureReport, report_health
from etsy_listings.core.clients.etsy.tokens import StoredTokens
from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp, Item, SentOrSkipped
from etsy_listings.core.orders import CustomPart, OrderStore, ReceiptFields, Variant, transitions
from etsy_listings.core.orders.model import (
    MAX_READ_ATTEMPTS,
    Order,
    PrintifyShip,
    ReplyTurn,
    Status,
)
from etsy_listings.core.push.alerts import AlertId
from etsy_listings.core.push.needs import Reason
from etsy_listings.core.workspace.sqlite import KV_INTAKE_HEALTH, kv_set, state_db
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing, set_follow_up_message
from tests.support.follow_ups import FollowUps

TITLE = "Western Pet Portrait Tee, Custom Dog Shirt"
ITEM = "Western Pet Portrait Tee"
CUSTOM_REASONS: dict[Reason, Status] = {
    "question": "question",
    "needs_photo": "needs_photo",
    "awaiting_review": "awaiting_review",
    "proof_ready": "proof_ready",
    "awaiting_seller": "awaiting_seller",
    "extra_revision_requested": "extra_revision_requested",
    "on_hold_in_printify": "on_hold_in_printify",
    "blocked": "blocked",
}
"""A custom order's needs-you statuses, which are their own reasons."""
FOLLOW_UP_REASONS: tuple[Reason, ...] = (
    "ship_by_risk",
    "send_failed",
    "printify_approval",
    "reply_to_read",
    "asking",
    "shipped",
    "delivered",
    "review-request",
)
WAITING = 4270000999
"""On its way: in no push."""


def push_workspace(root: Path) -> Workspace:
    """The fixture listing as a custom listing, with every follow-up message written."""
    edit_listing(root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    for kind in ("shipped", "delivered", "review-request"):
        set_follow_up_message(root, kind, f"The {kind} message.")
    return Workspace.discover(root_override=root)


class Orders:
    """Receipts numbered from 4270000101 in the order they're added."""

    def __init__(self, workspace: Workspace, now: datetime) -> None:
        self.workspace = workspace
        self.now = now
        self._next = 4270000101

    def _receipt(self) -> int:
        receipt, self._next = self._next, self._next + 1
        return receipt

    def add(self, reason: Reason, name: str | None = "Sarah") -> int:
        if (status := CUSTOM_REASONS.get(reason)) is not None:
            return self.custom(status, name)
        made: dict[Reason, Callable[[str | None], int]] = {
            "ship_by_risk": self.late,
            "send_failed": self.send_failed,
            "printify_approval": self._printify_approval,
            "reply_to_read": self._reply_to_read,
            "asking": self._asking,
            "shipped": self._shipped,
            "delivered": self._delivered,
            "review-request": self._review_request,
        }
        return made[reason](name)

    def every_reason(self) -> dict[Reason, int]:
        return {reason: self.add(reason) for reason in (*CUSTOM_REASONS, *FOLLOW_UP_REASONS)}

    def custom(self, status: Status, name: str | None = "Sarah") -> int:
        receipt = self._receipt()
        store = OrderStore(self.workspace)
        order = CustomPart(
            receipt=receipt, listing=FIXTURE_LISTING, variant=Variant(colour="Ivory", size="L")
        )
        fields = ReceiptFields(
            receipt=receipt,
            ordered_at=self.now - timedelta(days=1),
            buyer_first_name=name,
            items=[Item(transaction_id=receipt, title=TITLE)],
        )
        transitions.intake(store, order, at=fields.ordered_at, fields=fields)
        self.set_status(receipt, status)
        return receipt

    def set_status(self, receipt: int, status: Status) -> None:
        """Straight to ``status``, past the transitions that would need its whole history."""

        def changed(order: Order) -> Order:
            assert order.custom is not None
            custom = order.custom.model_copy(update={"status": status})
            return order.model_copy(update={"custom": custom})

        OrderStore(self.workspace).update(receipt, changed)

    def follow_up(self, name: str | None = "Sarah", **fields: Any) -> int:
        receipt = self._receipt()
        fields.setdefault("items", [Item(transaction_id=receipt, title=TITLE)])
        FollowUps(self.workspace).save(
            FollowUp(
                receipt=receipt,
                ordered_at=self.now - timedelta(days=10),
                buyer_first_name=name,
                **fields,
            )
        )
        return receipt

    def waiting(self) -> int:
        """Shipped with its shipped note sent: on the way, nothing to do."""
        shipped = self.now - timedelta(days=1)
        return self.follow_up(shipped_at=shipped, messages={"shipped": _sent(shipped)})

    def late(self, name: str | None = "Sarah") -> int:
        """Due tomorrow, with Printify's estimate a week off."""
        return self.follow_up(
            name,
            ship_by=self.now + timedelta(days=1),
            printify_ship=PrintifyShip(
                status="in-production", ships_at=self.now + timedelta(days=7)
            ),
        )

    def _printify_approval(self, name: str | None) -> int:
        return self.follow_up(name, printify_approval_url="https://printify.example/o/1")

    def send_failed(self, name: str | None = "Sarah", *, maybe_sent: bool = True) -> int:
        """A shipped note the seller approved that the extension couldn't send: given up at
        once when Etsy may have taken it, else on its first try and retried."""
        receipt = self._shipped(name)
        outbox.approve(self.workspace, receipt, "shipped", "The shipped message.", now=self.now)
        self.fails_to_send(receipt, at=self.now, maybe_sent=maybe_sent)
        return receipt

    def fails_to_send(self, receipt: int, *, at: datetime, maybe_sent: bool) -> None:
        """The extension claims the approved message and reports that it didn't go."""
        claim = outbox.claim(self.workspace, receipt, now=at).claim
        assert claim is not None
        outbox.report_failed(
            self.workspace, receipt, claim, "Etsy didn't load", maybe_sent=maybe_sent, now=at
        )

    def _shipped(self, name: str | None) -> int:
        return self.follow_up(name, shipped_at=self.now - timedelta(days=1))

    def _delivered(self, name: str | None) -> int:
        days = timedelta(days=3)
        return self.follow_up(
            name,
            shipped_at=self.now - 2 * days,
            delivered_at=self.now - days,
            messages={"shipped": _sent(self.now - 2 * days)},
        )

    def _review_request(self, name: str | None) -> int:
        return self.follow_up(
            name, review_request_queued_at=self.now - timedelta(hours=1), **self._checked_in()
        )

    def _reply_to_read(self, name: str | None) -> int:
        turn = ReplyTurn(message_id="reply-1", read_attempts=MAX_READ_ATTEMPTS)
        receipt = self.follow_up(name, replies=[turn], **self._checked_in())
        self._say(receipt, "reply-1", "buyer")
        return receipt

    def _asking(self, name: str | None) -> int:
        turn = ReplyTurn(message_id="seller-1", vocabulary="sent", read_attempts=MAX_READ_ATTEMPTS)
        receipt = self.follow_up(name, replies=[turn], printify_approval_url=None)
        self._say(receipt, "seller-1", "seller")
        return receipt

    def _checked_in(self) -> dict[str, Any]:
        days = timedelta(days=3)
        return {
            "shipped_at": self.now - 3 * days,
            "delivered_at": self.now - 2 * days,
            "messages": {
                "shipped": _sent(self.now - 3 * days),
                "delivered": _sent(self.now - days),
            },
        }

    def _say(self, receipt: int, message_id: str, sender: Literal["buyer", "seller"]) -> None:
        at = self.now - timedelta(hours=2)
        said = Message(
            message_id=message_id, sender=sender, text="Some words", at=at, recorded_at=at
        )
        ConversationStore(self.workspace).append(receipt, said)


def _sent(at: datetime) -> SentOrSkipped:
    return SentOrSkipped(sent_at=at)


class ShopAlerts:
    """The four problems behind the shop alerts (technical design, *Alerts*), opened and cleared
    the way the app records them. Backups come from the overview the notifier is handed."""

    def __init__(self, workspace: Workspace, now: Callable[[], datetime]) -> None:
        self.workspace = workspace
        self.now = now
        self.backup = BackupOverview(enabled=True)

    def overview(self) -> BackupOverview:
        return self.backup

    def open(self, alert: AlertId, *, sign_in_days: int = 12) -> None:
        if alert == "etsy_sync":
            self._syncs(failures=3)
        elif alert == "messages":
            self._capture(messages=0)
        elif alert == "etsy_sign_in":
            self.sign_in_ends(self.now() + timedelta(days=sign_in_days, hours=1))
        else:
            stale = BackupWarning(kind="stale", message="The last backup is more than a day old.")
            self.backup = BackupOverview(enabled=True, warnings=[stale])

    def clear(self, alert: AlertId) -> None:
        if alert == "etsy_sync":
            self._syncs(failures=0)
        elif alert == "messages":
            self._capture(messages=4)
        elif alert == "etsy_sign_in":
            self.sign_in_ends(self.now() + timedelta(days=90))
        else:
            self.backup = BackupOverview(enabled=True)

    def sign_in_ends(self, at: datetime) -> None:
        connections.etsy_token_store(self.workspace.root).save(
            StoredTokens(
                access_token="access",
                refresh_token="refresh",
                expires_at=at - timedelta(days=89),
                refresh_expires_at=at,
                scope="shops_r",
                user_id=81120455,
            )
        )

    def _syncs(self, failures: int) -> None:
        """As ``orders.intake`` records the syncs it ran: three failures in a row raise it."""
        health = {"failures": failures, "error": "Etsy is down" if failures else None}
        with state_db(self.workspace).write() as conn:
            kv_set(conn, KV_INTAKE_HEALTH, json.dumps(health))

    def _capture(self, messages: int) -> None:
        report = CaptureReport(page="conversation", messages=messages)
        report_health(self.workspace, report, version=None, at=self.now())
