"""The Orders page's list: every Etsy receipt, by its custom order's proof steps or its
follow-up messages as its phase says (order follow-ups spec, *Orders page*)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB
from etsy_listings.core.application.follow_up_jobs import FOLLOW_UPS_JOB
from etsy_listings.core.application.follow_ups.messages import product_name
from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.follow_ups.views import FollowUpView
from etsy_listings.core.application.orders.intake import intake_alert
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts.receipt import (
    CustomStatus,
    FollowUpStatus,
    Phase,
    ReceiptStatus,
)
from etsy_listings.core.application.receipts.stages import (
    Stage,
    carried_on,
    custom_stages,
    follow_up_stages,
)
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.follow_ups.progress import ReplyAction, Standing
from etsy_listings.core.orders import CustomPart, Status
from etsy_listings.core.orders.presentation import Group, NextAction, Tone, present
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(prefix="/api/orders", tags=["orders"])

_GROUP_ORDER: Final[dict[Group, int]] = {"needs_you": 0, "waiting": 1, "done": 2}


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
    can_prepare_review_request: bool = False


class OrderRow(BaseModel):
    """A row of the Orders page; the whole row opens the order."""

    receipt: int
    custom: bool
    """The receipt has a custom order; otherwise it is a regular order, followed up."""
    phase: Phase
    """Which record the row shows: the custom order's proof steps until it ships, the
    follow-ups after it and for a regular order."""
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
    """The Next card's action, when the row offers one."""
    photo: str | None
    """A custom order's picture under ``/images/``: the photo check's crop once there is one,
    else the buyer's first photo."""
    design: str | None
    """A regular order's workspace listing, whose design is its picture."""
    listing_image_url: str | None = None
    """The first Etsy image of the first item on a regular order."""
    follow_up: OrderFollowUp | None
    """Set in the follow-ups phase."""
    stages: list[Stage]
    """The order page's stepper, for the row's progress chain."""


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
    synced = sync_state(workspace)
    rows = [
        _row(workspace, shown, synced.listing_images)
        for shown in receipts.listed(workspace, now=_now())
    ]
    rows.sort(key=lambda row: row.ordered_at, reverse=True)
    rows.sort(key=lambda row: _GROUP_ORDER[row.group])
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


def _row(workspace: Workspace, shown: ReceiptStatus, images: dict[int, str]) -> OrderRow:
    found = shown.receipt
    if found.order is not None:
        return _custom_row(workspace, found.order, shown)
    assert isinstance(shown, FollowUpStatus)
    return _regular_row(shown, images)


def _custom_row(workspace: Workspace, order: CustomPart, shown: ReceiptStatus) -> OrderRow:
    card = shown.presentation.next if isinstance(shown, CustomStatus) else None
    shared = shown.receipt.follow_up
    return OrderRow(
        receipt=order.receipt,
        custom=True,
        phase=shown.phase,
        listing=order.listing,
        ordered_at=shared.ordered_at,
        buyer_first_name=shared.buyer_first_name,
        variant=f"{order.variant.colour} · {order.variant.size}",
        ship_by=shared.ship_by,
        answers=order.answers,
        status=order.status,
        label=shown.label,
        tone=shown.tone,
        group=shown.group,
        next=shown.next,
        next_body=card.body if card else None,
        action=card.primary if card else None,
        photo=_row_photo(workspace, order),
        design=None,
        follow_up=_followed(shown),
        stages=_custom_row_stages(workspace, order, shown),
    )


def _regular_row(shown: FollowUpStatus, images: dict[int, str]) -> OrderRow:
    f = shown.view.follow_up
    first = f.items[0] if f.items else None
    return OrderRow(
        receipt=f.receipt,
        custom=False,
        phase=shown.phase,
        listing=product_name(f) or f"Order #{f.receipt}",
        ordered_at=f.ordered_at,
        buyer_first_name=f.buyer_first_name,
        variant=first.variant if first else None,
        ship_by=f.ship_by if f.shipped_at is None and f.cancelled_at is None else None,
        status=None,
        label=shown.label,
        tone=shown.tone,
        group=shown.group,
        next=shown.next,
        action=shown.view.progress.action,
        photo=None,
        design=first.listing if first else None,
        listing_image_url=images.get(first.listing_id) if first and first.listing_id else None,
        follow_up=_followed(shown),
        stages=follow_up_stages(f, shown.view.progress),
    )


def _custom_row_stages(
    workspace: Workspace, order: CustomPart, shown: ReceiptStatus
) -> list[Stage]:
    """A custom order's own stages, carried on into its follow-up's once that owns the receipt."""
    shared = shown.receipt.follow_up
    if isinstance(shown, CustomStatus):
        return custom_stages(order, shown.presentation, shared)
    settings = workspace.capture_settings().custom_designs
    currency = workspace.defaults.etsy.currency
    presentation = present(order, settings, shop_currency=currency, shared=shared)
    own = custom_stages(order, presentation, shared)
    return carried_on(own, follow_up_stages(shown.view.follow_up, shown.view.progress))


def _followed(shown: ReceiptStatus) -> OrderFollowUp | None:
    return _follow_up(shown.view) if isinstance(shown, FollowUpStatus) else None


def _follow_up(v: FollowUpView) -> OrderFollowUp:
    return OrderFollowUp(
        standing=v.progress.standing,
        due=v.progress.due,
        message=v.message,
        conversation_id=v.follow_up.conversation_id,
        reply_action=v.progress.reply_action,
        can_prepare_review_request=v.progress.can_prepare_review_request,
    )


def _row_photo(workspace: Workspace, order: CustomPart) -> str | None:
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
