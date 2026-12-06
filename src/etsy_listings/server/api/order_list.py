"""The Orders page's list: every Etsy order, custom ones with their proof steps and regular
ones with their follow-up messages; a custom order lists by its follow-ups once it ships
(order follow-ups spec, *Orders page*)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB
from etsy_listings.core.application.follow_up_jobs import FOLLOW_UPS_JOB
from etsy_listings.core.application.follow_ups.messages import product_name
from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.follow_ups.views import FollowUpView, follow_up_listing
from etsy_listings.core.application.orders.intake import intake_alert
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.follow_ups.progress import ReplyAction, Standing
from etsy_listings.core.orders import Order, OrderStore, Status
from etsy_listings.core.orders.presentation import Group, NextAction, Tone, present
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(prefix="/api/orders", tags=["orders"])

_GROUP_ORDER: Final[dict[Group, int]] = {"needs_you": 0, "waiting": 1, "done": 2}
_AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
"""A custom order in one of these lists by its follow-ups."""


class OrderFollowUp(BaseModel):
    """Where the row's follow-ups stand, and what its **Send** needs."""

    standing: Standing
    """Where the follow-ups stand; the row's label says it for the seller."""
    due: FollowUpKind | None
    message: str | None
    """The due message, filled for this order: what the phone copies."""
    conversation_id: int | None
    """The buyer's Etsy conversation, once the extension has read it."""
    reply_action: ReplyAction | None
    """What the buyer's reply needs: reading, confirming, or an answer."""


class OrderRow(BaseModel):
    """A row of the Orders page; the whole row opens the order."""

    receipt: int
    custom: bool
    """A custom order, with its proof steps; otherwise a regular order followed up."""
    listing: str
    """The custom listing, or the regular order's item ("and N more" for the rest)."""
    ordered_at: datetime
    buyer_first_name: str | None
    variant: str | None
    """Colour and size: "Ivory · L"."""
    ship_by: datetime | None
    answers: dict[str, str] = {}
    """A custom order's answers, for search by pet or name."""
    status: Status | None
    """A custom order's status."""
    label: str
    tone: Tone
    group: Group
    next: str
    """The Next column's heading: the Next card's title, or where the follow-ups stand."""
    next_body: str | None = None
    """A custom order's Next card body, under the heading."""
    action: NextAction | None = None
    """A custom order's Next card button."""
    photo: str | None
    """A custom order's picture under ``/images/``: the photo check's crop once there is one,
    else the buyer's first photo."""
    design: str | None
    """A regular order's workspace listing, whose design is its picture."""
    follow_up: OrderFollowUp | None
    """Set once follow-ups have the row: always for a regular order, after shipping for a
    custom one."""


class OrderList(BaseModel):
    orders: list[OrderRow]
    """Needs you, then Waiting, then Done; newest first in each."""
    needs_you: int
    """The nav badge."""
    synced_at: datetime | None
    """When the app last finished reading orders from Etsy."""
    sync_error: str | None = None
    """What the last follow-ups sync couldn't do: Etsy, Printify or the reviews."""
    extension_alert: str | None
    """The Chrome extension's last capture read nothing: Etsy's markup may have changed."""
    intake_alert: str | None = None
    """The last few custom order syncs with Etsy all failed, with the last one's error; the
    next sync that works clears it."""


@router.get("")
def list_orders(request: Request) -> OrderList:
    workspace = app_state.workspace(request)
    follow = follow_up_listing(workspace, now=_now())
    settings = workspace.capture_settings().custom_designs
    currency = workspace.defaults.etsy.currency
    rows = [
        _custom_row(workspace, order, follow.pop(order.receipt, None), settings, currency)
        for order in OrderStore(workspace).all()
    ]
    rows += [_regular_row(v) for v in follow.values()]
    rows.sort(key=lambda row: row.ordered_at, reverse=True)
    rows.sort(key=lambda row: _GROUP_ORDER[row.group])
    synced = sync_state(workspace)
    return OrderList(
        orders=rows,
        needs_you=sum(row.group == "needs_you" for row in rows),
        synced_at=_synced_at(request, synced.synced_at),
        sync_error=synced.error,
        extension_alert=capture_alert(workspace),
        intake_alert=intake_alert(workspace),
    )


@router.post(
    "/sync",
    responses=refusals(
        {
            502: "Reading orders from Etsy failed; the server log says why",
            503: "This server doesn't read orders",
        }
    ),
)
def sync_orders(request: Request) -> OrderList:
    """**Sync orders**: take in new custom orders, shipments, deliveries and reviews now,
    after any hourly run already going, then list the orders."""
    scheduler = app_state.scheduler(request)
    jobs = [job for job in (RECEIPTS_JOB, FOLLOW_UPS_JOB) if job in scheduler.job_names]
    if not jobs:
        raise HTTPException(status_code=503, detail="This server doesn't sync orders.")
    finished = [scheduler.run_now(job) for job in jobs]
    if not all(finished):
        raise HTTPException(
            status_code=502, detail="The sync with Etsy didn't finish; the server log says why."
        )
    return list_orders(request)


def _custom_row(
    workspace: Workspace,
    order: Order,
    follow: FollowUpView | None,
    settings: CustomDesignsSettings,
    currency: str,
) -> OrderRow:
    shown = present(order, settings, shop_currency=currency)
    row = OrderRow(
        receipt=order.receipt,
        custom=True,
        listing=order.listing,
        ordered_at=order.ordered_at,
        buyer_first_name=order.buyer_first_name,
        variant=f"{order.variant.colour} · {order.variant.size}",
        ship_by=order.ship_by,
        answers=order.answers,
        status=order.status,
        label=shown.label,
        tone=shown.tone,
        group=shown.group,
        next=shown.next.title,
        next_body=shown.next.body,
        action=shown.next.primary,
        photo=_row_photo(workspace, order),
        design=None,
        follow_up=None,
    )
    if follow is None or order.status not in _AFTER_SHIPPING:
        return row
    status = follow.progress
    return row.model_copy(
        update={
            "label": status.label,
            "tone": status.tone,
            "group": status.group,
            "next": status.next,
            "next_body": None,
            "action": None,
            "follow_up": _follow_up(follow),
        }
    )


def _regular_row(v: FollowUpView) -> OrderRow:
    f, status = v.follow_up, v.progress
    first = f.items[0] if f.items else None
    return OrderRow(
        receipt=f.receipt,
        custom=False,
        listing=product_name(f) or f"Order #{f.receipt}",
        ordered_at=f.ordered_at,
        buyer_first_name=f.buyer_first_name,
        variant=first.variant if first else None,
        ship_by=f.ship_by if f.shipped_at is None and f.cancelled_at is None else None,
        status=None,
        label=status.label,
        tone=status.tone,
        group=status.group,
        next=status.next,
        photo=None,
        design=first.listing if first else None,
        follow_up=_follow_up(v),
    )


def _follow_up(v: FollowUpView) -> OrderFollowUp:
    return OrderFollowUp(
        standing=v.progress.standing,
        due=v.progress.due,
        message=v.message,
        conversation_id=v.follow_up.conversation_id,
        reply_action=v.progress.reply_action,
    )


def _row_photo(workspace: Workspace, order: Order) -> str | None:
    """None once retention deleted the photo folder, so the list asks for no deleted file."""
    if order.buyer_data_deleted_at is not None:
        return None
    crop = f"{layout.ORDER_PHOTO_DIR}/{layout.ORDER_CROP_FILE}"
    if (workspace.order_dir(order.receipt) / crop).is_file():
        return crop
    photos = (a for a in order.answers.values() if a.startswith(f"{layout.ORDER_PHOTO_DIR}/"))
    return next(photos, None)


def _synced_at(request: Request, follow_ups_synced: datetime | None) -> datetime | None:
    """The later of the two syncs that read Etsy's orders."""
    stamps = [app_state.scheduler(request).last_completed(RECEIPTS_JOB), follow_ups_synced]
    return max((s for s in stamps if s is not None), default=None)


def _now() -> datetime:
    return datetime.now(UTC)
