"""The Chrome extension's endpoints (technical design, *Chrome extension*; ADR-0066;
extension-updates.md). The extension's service worker reports what it sees on Etsy
Messages; the app applies it through the transition table and never sends on Etsy.

Every request but ``/version`` carries the extension's build in ``X-Extension-Version``;
another build gets 409, so a stale extension reloads instead of writing (*No silent
drift*). Before any build there is nothing to compare, and nothing is refused.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Form, Header, HTTPException, Query, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.orders import attachments, buyer_replies, proofs
from etsy_listings.core.application.orders.buyer_replies import Captured
from etsy_listings.core.application.orders.design_runs import QueuedReplyRuns
from etsy_listings.core.application.orders.panel import Panel, panel
from etsy_listings.core.application.orders.proofs import (
    Sent,
    SentMessage,
    colour_slug,
    proof_mockup,
)
from etsy_listings.core.browser_extension import CaptureReport, Health, built_version, report_health
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.presentation import present
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    AttachmentSaved,
    CapturedMessages,
    ExtensionAttachment,
    ExtensionNeedsYou,
    ExtensionOrder,
    ExtensionVersion,
    NeedsYouOrder,
    StaleBuild,
    StaleExtension,
)

VERSION_HEADER = "X-Extension-Version"
STALE = "Extension out of date, reloading"
"""extension-updates.md: what the app shows until the versions match."""


def _same_build(
    request: Request,
    stamp: Annotated[str | None, Header(alias=VERSION_HEADER)] = None,
) -> None:
    expected = built_version(app_state.extension_dir(request))
    if expected is not None and stamp != expected:
        stale = StaleBuild(message=STALE, expected=expected, got=stamp)
        raise HTTPException(status_code=409, detail=stale.model_dump())


router = APIRouter(prefix="/api/extension", tags=["extension"])
checked = APIRouter(
    dependencies=[Depends(_same_build)],
    responses={
        409: {"model": StaleExtension, "description": "The request came from another build"}
    },
)


@router.get("/version")
def extension_version(request: Request) -> ExtensionVersion:
    """The built extension's stamp, which the extension reloads itself to match."""
    return ExtensionVersion(version=built_version(app_state.extension_dir(request)))


@checked.post("/health")
def extension_health(request: Request, report: CaptureReport) -> Health:
    """A capture's counts; zero messages, or an empty inbox, raises the alert."""
    return report_health(
        app_state.workspace(request),
        report,
        version=built_version(app_state.extension_dir(request)),
        at=_now(),
    )


_NO_ORDER = {404: "No custom order with that receipt"}


@checked.get("/needs-you")
def extension_needs_you(request: Request) -> ExtensionNeedsYou:
    """The orders waiting on the seller, newest first: the Custom orders page's *Needs you*
    group, for the toolbar popup's *Waiting on you* list."""
    workspace = app_state.workspace(request)
    settings = workspace.capture_settings().custom_designs
    currency = workspace.defaults.etsy.currency
    waiting = []
    for order in sorted(OrderStore(workspace).all(), key=lambda o: o.ordered_at, reverse=True):
        shown = present(order, settings, shop_currency=currency)
        if shown.group == "needs_you":
            waiting.append(
                NeedsYouOrder(
                    receipt=order.receipt,
                    buyer_first_name=order.buyer_first_name,
                    label=shown.label,
                )
            )
    return ExtensionNeedsYou(orders=waiting)


@checked.get("/orders/{receipt}", responses=refusals(_NO_ORDER))
def extension_order(
    request: Request,
    receipt: int,
    message: Annotated[BuyerMessageKind | None, Query()] = None,
) -> ExtensionOrder:
    """The panel's state for the order: the filled message, the proof's images and the
    buyer's latest reply. ``message`` is the kind the order page's send button handed off."""
    workspace = app_state.workspace(request)
    shown = panel(workspace, receipt, message)
    return ExtensionOrder(
        receipt=receipt,
        status=shown.order.status,
        label=shown.presentation.label,
        group=shown.presentation.group,
        next=shown.presentation.next.title,
        order_url=f"/orders/{receipt}",
        state=shown.state,
        message=shown.message,
        attachments=_attachments(workspace, shown),
        reply=shown.reply,
    )


def _attachments(workspace: Workspace, shown: Panel) -> list[ExtensionAttachment]:
    """The design, and the same design on the order's proof mockup in the ordered colour, as
    the order page shows them (technical design, *Proof mockup*)."""
    version = shown.proof_version
    if version is None:
        return []
    order = shown.order
    path = f"versions/{version}.png"
    found = [
        ExtensionAttachment(
            role="design", url=f"/api/orders/{order.receipt}/proof-design/{version}"
        )
    ]
    mockup = proof_mockup(workspace, order)
    if mockup is not None:
        query = {
            "design": f"orders/{order.receipt}/{path}",
            "template": mockup.template,
            "colour": colour_slug(workspace, order.variant.colour),
        }
        if mockup.position is not None:
            query["position"] = json.dumps(mockup.position.model_dump(mode="json"))
        found.append(
            ExtensionAttachment(role="mockup", url=f"/api/mockup-preview?{urlencode(query)}")
        )
    return found


@checked.post("/messages", responses=refusals(_NO_ORDER))
def capture_messages(request: Request, body: CapturedMessages) -> Captured:
    """Messages read from the buyer's conversation, deduplicated by Etsy message id; new
    buyer messages on an order waiting on the buyer queue a classify run."""
    workspace = app_state.workspace(request)
    runs = QueuedReplyRuns(workspace)
    return buyer_replies.capture(workspace, body.receipt, body.messages, runs, at=_now())


@checked.post(
    "/attachments",
    responses=refusals(
        {
            404: "No custom order with that receipt, or no buyer message with that attachment",
            422: "Not an image the app can read",
        }
    ),
)
async def save_attachment(
    request: Request,
    receipt: Annotated[int, Form()],
    message_id: Annotated[str, Form()],
    url: Annotated[str, Form()],
    image: UploadFile,
) -> AttachmentSaved:
    """A photo from a buyer's message, downloaded by the extension (Etsy's image URLs need its
    session). An order that needs a clearer photo takes it as its photo and checks it again;
    any other order records it on the timeline."""
    data = await image.read()
    order = await run_in_threadpool(
        attachments.save_attachment,
        app_state.workspace(request),
        receipt,
        message=message_id,
        url=url,
        image=data,
        at=_now(),
    )
    return AttachmentSaved(status=order.status)


@checked.post("/sent", responses=refusals(_NO_ORDER))
def message_sent(request: Request, body: SentMessage) -> Sent:
    """The seller pressed Send on Etsy: a proof moves the order to Proof sent and starts the
    reply clock, a reminder or an answer moves it on, anything else is logged. A message the
    order's status doesn't take is logged with a warning."""
    return proofs.record_sent(app_state.workspace(request), body, at=_now())


def _now() -> datetime:
    return datetime.now(UTC)


router.include_router(checked)
