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
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.follow_ups import actions as follow_up_actions
from etsy_listings.core.application.follow_ups.listing import follow_up_listing
from etsy_listings.core.application.follow_ups.replies import capture_replies
from etsy_listings.core.application.follow_ups.views import (
    FollowUpPanel,
    follow_up_panel,
)
from etsy_listings.core.application.orders import attachments, buyer_replies, proofs
from etsy_listings.core.application.orders.buyer_replies import Captured
from etsy_listings.core.application.orders.design_runs import QueuedReplyRuns
from etsy_listings.core.application.orders.panel import (
    Panel,
    PanelMessage,
    PanelReply,
    PanelState,
    panel,
)
from etsy_listings.core.application.orders.proofs import (
    Sent,
    SentMessage,
    colour_slug,
    proof_mockup,
)
from etsy_listings.core.browser_extension import CaptureReport, Health, built_version, report_health
from etsy_listings.core.config.custom_designs import BuyerMessageKind, as_buyer_message_kind
from etsy_listings.core.config.follow_ups import FOLLOW_UP_TITLES, FollowUpKind, as_follow_up_kind
from etsy_listings.core.follow_ups.progress import Group as FollowUpGroup
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.presentation import Group, present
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
    listed = {order.receipt for order in waiting}
    waiting.extend(
        NeedsYouOrder(
            receipt=view.follow_up.receipt,
            buyer_first_name=view.follow_up.buyer_first_name,
            label=view.progress.label,
            message=view.progress.due,
        )
        for view in follow_up_listing(workspace, now=_now()).values()
        if view.progress.group in ("to_send", "needs_you") and view.follow_up.receipt not in listed
    )
    return ExtensionNeedsYou(orders=waiting)


@checked.get("/orders/{receipt}", responses=refusals(_NO_ORDER))
def extension_order(
    request: Request,
    receipt: int,
    message: Annotated[BuyerMessageKind | FollowUpKind | None, Query()] = None,
) -> ExtensionOrder:
    """The panel's state for the order: the filled message, the proof's images and the
    buyer's latest reply. ``message`` is the kind a send button handed off. A follow-up shows
    when one was handed off or is due and the custom order, if any, has nothing to send."""
    workspace = app_state.workspace(request)
    follow_kind = as_follow_up_kind(message)
    followed = follow_up_panel(workspace, receipt, follow_kind, now=_now())
    if OrderStore(workspace).load(receipt) is None or follow_kind is not None:
        if followed is None:
            raise HTTPException(
                status_code=404, detail="No custom order or follow-up with that receipt"
            )
        return _follow_up_order(followed)
    shown = panel(workspace, receipt, as_buyer_message_kind(message))
    if shown.message is None and shown.state != "reply_captured" and followed and followed.message:
        return _follow_up_order(followed)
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


_CHIP_GROUP: dict[FollowUpGroup, Group] = {
    "to_send": "needs_you",
    "needs_you": "needs_you",
    "waiting": "waiting",
    "done": "done",
}

_REPLY_ACTION: dict[str, str] = {
    "happy": "The review request is ready to send.",
    "unhappy": "Reply to them yourself, then mark it handled in the app.",
    "question": "Answer them yourself, then mark it handled in the app.",
    "unclear": "Say in the app whether they're happy.",
}


def _follow_up_order(followed: FollowUpPanel) -> ExtensionOrder:
    view, kind = followed.view, followed.kind
    f, shown = view.follow_up, view.progress
    message = PanelMessage(kind=kind, text=followed.message) if kind and followed.message else None
    reply = view.reply if shown.reply_action is not None else None
    state: PanelState = "waiting"
    title = label = shown.label
    if kind is not None and message is not None:
        state, title = "message_ready", f"Send the {FOLLOW_UP_TITLES[kind].lower()}"
        label = f"{FOLLOW_UP_TITLES[kind]} ready"
    elif reply is not None:
        state = "reply_captured"
    return ExtensionOrder(
        receipt=f.receipt,
        status=None,
        label=label,
        group=_CHIP_GROUP[shown.group],
        next=title,
        order_url=f"/orders/{f.receipt}",
        state=state,
        message=message,
        attachments=[],
        reply=PanelReply(
            message_id=reply.message_id,
            text=reply.text,
            classification=reply.reading,
            action=_REPLY_ACTION.get(reply.reading or ""),
        )
        if reply
        else None,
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
    followed = capture_replies(
        workspace, body.receipt, body.messages, at=_now(), conversation_id=body.conversation_id
    )
    if OrderStore(workspace).load(body.receipt) is None:
        if followed is None:
            raise HTTPException(
                status_code=404, detail="No custom order or follow-up with that receipt"
            )
        return Captured(recorded=followed, duplicates=[], classify_run=None)
    runs = QueuedReplyRuns(workspace)
    captured = buyer_replies.capture(workspace, body.receipt, body.messages, runs, at=_now())
    extra = [m for m in followed or [] if m not in captured.recorded]
    return captured.model_copy(update={"recorded": [*captured.recorded, *extra]})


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
def message_sent(request: Request, body: SentReport) -> Sent:
    """The seller pressed Send on Etsy: a follow-up is marked sent; on a custom order a proof
    moves it to Proof sent and starts the reply clock, a reminder or an answer moves it on,
    anything else is logged. A message the order's status doesn't take is logged with a
    warning."""
    workspace = app_state.workspace(request)
    follow_kind = as_follow_up_kind(body.kind)
    if follow_kind is not None:
        follow_up_actions.mark_sent(
            workspace, body.receipt, follow_kind, at=body.at or _now(), message_id=body.message_id
        )
        return Sent(status=None, proof=None, duplicate=False)
    if OrderStore(workspace).load(body.receipt) is None:
        if FollowUpStore(workspace).load(body.receipt) is None:
            raise HTTPException(
                status_code=404, detail="No custom order or follow-up with that receipt"
            )
        return Sent(status=None, proof=None, duplicate=False)
    custom = SentMessage(
        receipt=body.receipt,
        message_id=body.message_id,
        kind=as_buyer_message_kind(body.kind),
        text=body.text,
        at=body.at,
    )
    return proofs.record_sent(workspace, custom, at=_now())


class SentReport(BaseModel):
    """A message the extension saw the seller send."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: int
    message_id: str = Field(min_length=1)
    """Etsy's id for the sent message: the same message is applied once."""
    kind: BuyerMessageKind | FollowUpKind | None
    """The template the panel filled, or ``None`` for the seller's own words."""
    text: str
    at: datetime | None = None
    """When Etsy shows it sent."""


def _now() -> datetime:
    return datetime.now(UTC)


router.include_router(checked)
