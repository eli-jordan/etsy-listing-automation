"""The ``deadlines`` job (technical design, *Timed work*; design.md, *Silence*; P5).

A sent proof sets the order's reply clock. When the stated reply time passes with no reply,
the order falls silent and a reminder is drafted for the seller to send; when the
print-anyway time passes, the latest proof counts as approved and a printing notice is
drafted. A classified reply clears the clock (``transitions.reply_classified``), which is
how a reply before either cancels it; a reply still waiting on its classify run holds the
clock, so a slow or blocked run can't let the order print over it. The job runs every ten
minutes and may run twice: each step is a transition, refused once the order has moved on.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Final

from etsy_listings.core.application.orders.messages import draft
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import Order, Status, new_event
from etsy_listings.core.orders.runs import ACTIVE, RunState, order_runs
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.transitions import Deadline, TransitionRefusedError
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

_WAITING: Final[frozenset[Status]] = frozenset({"proof_sent", "silent", "reminder_sent"})


def check_deadlines(workspace: Workspace, *, now: datetime) -> None:
    store = OrderStore(workspace)
    for order in store.all():
        due = _due(order, now)
        if due is None or _reply_unread(store, order.receipt):
            continue
        try:
            _pass(store, order.receipt, due, now)
        except TransitionRefusedError as refused:
            logger.info("deadline for order %s no longer applies: %s", order.receipt, refused)
        except Exception:
            logger.exception("order %s: its deadline failed; trying again next run", order.receipt)


_READING: Final[frozenset[RunState]] = ACTIVE | {"blocked"}


def _reply_unread(store: OrderStore, receipt: int) -> bool:
    """A buyer reply has a classify run that hasn't finished (``blocked`` retries hourly)."""
    return any(
        r.job == "classify" and r.state in _READING for r in order_runs(store.workspace, receipt)
    )


def _due(order: Order, now: datetime) -> Deadline | None:
    """Print anyway wins: a reminder after it would say there is still time when there
    isn't (a server down past both times)."""
    clock = order.deadlines
    if clock is None or order.status not in _WAITING:
        return None
    if now >= clock.print_anyway:
        return "print_anyway"
    if order.status == "proof_sent" and now >= clock.reminder:
        return "reminder"
    return None


_DRAFTS: Final[dict[Deadline, tuple[BuyerMessageKind, str, str]]] = {
    "reminder": (
        "reminder",
        "Reminder drafted",
        "No reply within {within} hours. Send the reminder from the order page.",
    ),
    "print_anyway": (
        "printing-notice",
        "No reply: the proof counts as approved",
        "No reply within {anyway} hours, so the latest proof prints. Send the printing notice.",
    ),
}


def _pass(store: OrderStore, receipt: int, deadline: Deadline, now: datetime) -> None:
    settings = store.workspace.capture_settings().custom_designs
    with store.lock(receipt):
        order = transitions.deadline_passed(store, receipt, deadline=deadline, now=now)
        kind, title, detail = _DRAFTS[deadline]
        text = draft(store.workspace, order, kind, settings)
        filled = detail.format(
            within=settings.reply_within_hours, anyway=settings.print_anyway_after_hours
        )
        if text is None:
            filled += f" The {kind} template couldn't be filled; check Settings → Buyer messages."
        store.append(
            receipt, new_event("app", now, title=title, detail=filled, drafted=kind, text=text)
        )
