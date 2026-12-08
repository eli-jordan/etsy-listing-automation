"""The buyer simulator's order controls: Printify's side of an order, the buyer's review or
cancellation on Etsy, and the follow-ups' waits skipped. Each action runs the jobs that would
notice it, so the app shows the result at once instead of at the next hourly run."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB
from etsy_listings.core.application.follow_up_jobs import FOLLOW_UPS_JOB
from etsy_listings.core.application.simulator import order_controls
from etsy_listings.core.application.simulator.order_controls import Action, Controls
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import progress
from etsy_listings.core.follow_ups.replies import replies
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.simulator import Mode, simulator_controls

router = APIRouter(prefix="/api/simulator/orders", tags=["simulator"])

PRINTIFY_JOB: Final = "printify_orders"
PRINT_FILES_JOB: Final = "print_files"
_JOBS: Final[dict[Action, tuple[str, ...]]] = {
    "approve": (PRINTIFY_JOB, FOLLOW_UPS_JOB),
    # Etsy reports the shipment on the receipt, which the receipts job reads (ADR-0070).
    "ship": (PRINTIFY_JOB, RECEIPTS_JOB, FOLLOW_UPS_JOB),
    "deliver": (PRINTIFY_JOB, RECEIPTS_JOB, FOLLOW_UPS_JOB),
    "review": (FOLLOW_UPS_JOB,),
    "cancel": (RECEIPTS_JOB, PRINT_FILES_JOB, FOLLOW_UPS_JOB),
    "skip-wait": (),
}
_REFUSED: Final = {404: "Not a simulator, or no such order", 422: "Refused, with the reason"}


class SimAction(BaseModel):
    action: Action
    label: str
    hint: str


class SimFollowUp(BaseModel):
    label: str
    next: str


class SimOrderControls(BaseModel):
    custom: bool
    printify: str | None
    """The Printify order's state, or ``None`` before there is one."""
    etsy: str
    follow_up: SimFollowUp | None
    """Where the order's follow-ups stand, once the follow-ups sync has it."""
    actions: list[SimAction]


class ActionBody(BaseModel):
    rating: int = Field(5, ge=1, le=5)
    """A review's stars."""
    text: str = ""
    """A review's words."""


class ActionDone(BaseModel):
    text: str
    ran: list[str]
    """The jobs that ran after it."""


def order_controls_for(request: Request, receipt: int) -> SimOrderControls:
    c = simulator_controls(request)
    now = datetime.now(UTC)
    shown = order_controls.controls(c, receipt, now=now)
    return SimOrderControls(
        custom=shown.custom,
        printify=shown.printify,
        etsy=shown.etsy,
        follow_up=follow_up_status(request, receipt, now),
        actions=[SimAction(action=a.action, label=a.label, hint=a.hint) for a in shown.actions],
    )


def follow_up_status(request: Request, receipt: int, now: datetime) -> SimFollowUp | None:
    workspace = app_state.workspace(request)
    order = OrderStore(workspace).load(receipt)
    if order is None:
        return None
    found = FollowUp.of(order)
    said = replies(found, ConversationStore(workspace).load(receipt))
    shown = progress(found, said, workspace.capture_settings().follow_ups, now)
    return SimFollowUp(label=shown.label, next=shown.next)


@router.get("/{receipt}", responses=refusals(_REFUSED))
def get_controls(request: Request, receipt: int, _mode: Mode) -> SimOrderControls:
    """What the tester can do to the order now."""
    return order_controls_for(request, receipt)


@router.post("/{receipt}/{action}", responses=refusals(_REFUSED))
async def act(
    request: Request,
    receipt: int,
    action: Action,
    _mode: Mode,
    body: ActionBody | None = None,
) -> ActionDone:
    c = simulator_controls(request)
    given = body or ActionBody()
    text = await run_in_threadpool(_do, c, receipt, action, given, datetime.now(UTC))
    ran = [job for job in _JOBS[action] if await run_in_threadpool(_run, request, job)]
    return ActionDone(text=text, ran=ran)


def _do(c: Controls, receipt: int, action: Action, body: ActionBody, now: datetime) -> str:
    if action == "approve":
        return order_controls.approve(c, receipt)
    if action == "ship":
        return order_controls.ship(c, receipt)
    if action == "deliver":
        return order_controls.deliver(c, receipt, now=now)
    if action == "review":
        return order_controls.review(c, receipt, rating=body.rating, text=body.text, now=now)
    if action == "cancel":
        return order_controls.cancel(c, receipt, now=now)
    return order_controls.skip_wait(c.workspace, receipt, now=now)


def _run(request: Request, job: str) -> bool:
    scheduler = app_state.scheduler(request)
    return job in scheduler.job_names and scheduler.run_now(job)
