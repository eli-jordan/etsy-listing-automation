"""The Chrome extension's endpoints (technical design, *Chrome extension*; ADR-0066;
extension-updates.md). The extension's service worker reports what it sees on Etsy
Messages; the app applies it through the transition table. The extension sends on Etsy only
the messages the seller approved in the app (ADR-0079): ``/outbox/...`` claims and reports
them.

Every request but ``/version`` and a send's report must carry the app's build in
``X-Extension-Version``; another build gets 409, so a stale extension reloads instead of
writing (*No silent drift*). Before any build there is nothing to compare, and nothing is
refused.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Form, Header, HTTPException, Query, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.orders import attachments, ship_by
from etsy_listings.core.application.orders.buyer_replies import Captured
from etsy_listings.core.application.orders.proofs import (
    Sent,
)
from etsy_listings.core.application.receipts import outbox, panel, reports, send_watch, sent
from etsy_listings.core.application.receipts import shown as receipts
from etsy_listings.core.application.receipts.outbox import Outgoing
from etsy_listings.core.application.receipts.receipt import load
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.browser_extension import CaptureReport, Health, built_version, report_health
from etsy_listings.core.clock import utc_now
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.proof_attachments import approved_with, proof_attachments
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    AttachmentSaved,
    CapturedMessages,
    ExtensionNeedsYou,
    ExtensionOrder,
    ExtensionShipBy,
    ExtensionVersion,
    NeedsYouOrder,
    OutboxClaim,
    OutboxFailed,
    OutboxSend,
    OutboxSent,
    SendWatch,
    ShipByMoved,
    StaleBuild,
    StaleExtension,
    from_object,
)

VERSION_HEADER = "X-Extension-Version"
STALE = "Extension out of date, reloading"
"""extension-updates.md: what the app shows until the versions match."""


def _same_build(
    request: Request,
    stamp: Annotated[str | None, Header(alias=VERSION_HEADER)] = None,
) -> None:
    expected = built_version(app_state.services(request).extension_dir)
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
    """The built extension's stamp, which the extension reloads itself to match, and whether
    this app is a buyer simulator, whose pages the extension uses in place of Etsy's."""
    services = app_state.services(request)
    return ExtensionVersion(
        version=built_version(services.extension_dir), simulator=services.simulator is not None
    )


@checked.post("/health")
def extension_health(request: Request, report: CaptureReport) -> Health:
    """A capture's counts; zero messages, or an empty inbox, raises the alert."""
    return report_health(
        app_state.workspace(request),
        report,
        version=built_version(app_state.services(request).extension_dir),
        at=utc_now(),
    )


_NO_RECORD = "No custom order or follow-up with that receipt"
_NO_ORDER = {404: _NO_RECORD}


@checked.get("/needs-you")
def extension_needs_you(request: Request) -> ExtensionNeedsYou:
    """The orders waiting on the seller, for the toolbar popup's *Waiting on you* list: each
    as the Orders page's *Needs you* group lists it."""
    waiting = receipts.waiting_on_seller(app_state.workspace(request), now=utc_now())
    return ExtensionNeedsYou(
        orders=[
            NeedsYouOrder(
                receipt=shown.receipt.receipt,
                buyer_first_name=shown.receipt.buyer_first_name,
                label=shown.label,
                message=shown.followed.progress.due if shown.followed else None,
            )
            for shown in waiting
        ]
    )


@checked.get("/send-watch")
def extension_send_watch(request: Request) -> SendWatch:
    """Polled every minute: what to check after sends the extension couldn't see, and the
    messages the seller approved for it to send. Each poll marks the extension
    online."""
    workspace = app_state.workspace(request)
    now = utc_now()
    outbox.seen(workspace, now=now)
    watching = send_watch.watching(workspace, now=now)
    sends = [_outbox_send(workspace, o) for o in outbox.approved(workspace, now=now)]
    return from_object(SendWatch, watching, outbox=sends)


def _outbox_send(workspace: Workspace, outgoing: Outgoing) -> OutboxSend:
    found = load(workspace, outgoing.receipt)
    to = outgoing.ship_by_to
    return from_object(
        OutboxSend,
        outgoing,
        conversation_id=found.conversation_id if found else None,
        ship_by_to=int(to.timestamp()) if to else None,
        attachments=approved_with(workspace, outgoing),
        since=int(outgoing.looked_for_since.timestamp()),
    )


_UNCLAIMED = {409: "The order has no approved message waiting, or it wasn't claimed"}


@checked.post("/outbox/{receipt}/claim", responses=refusals(_UNCLAIMED))
def claim_outbox(request: Request, receipt: int) -> OutboxClaim:
    """The extension starts sending the order's approved message, as it reads now; a second
    claim is refused, so it goes once."""
    workspace = app_state.workspace(request)
    claimed = outbox.claim(workspace, receipt, now=utc_now())
    assert claimed.claim is not None, "a claimed message names its claim"
    return OutboxClaim(send=_outbox_send(workspace, claimed), claim=claimed.claim)


@router.post("/outbox/{receipt}/sent", status_code=204, responses=refusals(_UNCLAIMED))
def outbox_sent(request: Request, receipt: int, body: OutboxSent) -> None:
    """The approved message, read back from the conversation, moves the order as the kind the
    seller approved; a ship-by date Etsy took is recorded. Without a message read back, the
    extension checks the order's conversation each minute and its read places the message. Taken
    from any build: the message went, whatever the app was updated to meanwhile."""
    said = (
        sent.SellerMessage(message_id=body.message_id, text=body.text, at=body.at)
        if body.message_id
        else None
    )
    outbox.report_sent(app_state.workspace(request), receipt, body.claim, said, now=utc_now())


@router.post("/outbox/{receipt}/failed", status_code=204, responses=refusals(_UNCLAIMED))
def outbox_failed(request: Request, receipt: int, body: OutboxFailed) -> None:
    """The extension couldn't send it: the order's timeline says why, and the seller decides.
    Taken from any build, as a send is."""
    outbox.report_failed(
        app_state.workspace(request),
        receipt,
        body.claim,
        body.error,
        maybe_sent=body.maybe_sent,
        now=utc_now(),
    )


@checked.get("/orders/{receipt}", responses=refusals(_NO_ORDER))
def extension_order(
    request: Request,
    receipt: int,
    message: Annotated[PanelKind | None, Query()] = None,
) -> ExtensionOrder:
    """The panel's state for the order: the filled message, the proof's images and the
    buyer's latest reply. ``message`` is the kind a send button handed off. The custom order
    shows until it ships and the follow-up from then on, unless the hand-off is the other's."""
    workspace = app_state.workspace(request)
    shown = panel.panel(workspace, receipt, message, now=utc_now())
    if shown is None:
        raise HTTPException(status_code=404, detail=_NO_RECORD)
    return from_object(
        ExtensionOrder,
        shown,
        order_url=f"/orders/{shown.receipt}",
        attachments=proof_attachments(workspace, shown.proof) if shown.proof else [],
    )


@checked.get("/orders/{receipt}/ship-by", responses=refusals(_NO_ORDER))
def extension_ship_by(request: Request, receipt: int, to: int) -> ExtensionShipBy:
    """The note to the buyer Etsy's *Update ship by date* dialog is filled with. ``to`` is the
    new date as Etsy writes its dates, in epoch seconds."""
    workspace = app_state.workspace(request)
    date = datetime.fromtimestamp(to, UTC)
    return ExtensionShipBy(to=to, note=ship_by.buyer_note(workspace, receipt, date, at=utc_now()))


@checked.post(
    "/orders/{receipt}/ship-by",
    responses=refusals({**_NO_ORDER, 422: "Etsy wouldn't take that date"}),
)
def extension_ship_by_moved(request: Request, receipt: int, body: ShipByMoved) -> ShipByMoved:
    """The seller pressed the dialog's button, so Etsy has the new date and sent the note."""
    workspace = app_state.workspace(request)
    date = datetime.fromtimestamp(body.to, UTC)
    ship_by.record_extension(workspace, receipt, date, at=utc_now())
    outbox.withdraw(workspace, receipt, outbox.SHIP_BY, now=utc_now())
    return body


@checked.post("/messages", responses=refusals(_NO_ORDER))
def capture_messages(request: Request, body: CapturedMessages) -> Captured:
    """Messages read from the buyer's conversation, deduplicated by Etsy message id. The
    custom order's log keeps them all; a new buyer reply is read in the custom order's words
    before it ships, and in the follow-up's after (ADR-0070)."""
    workspace = app_state.workspace(request)
    captured = reports.record_captured(
        workspace,
        body.receipt,
        body.messages,
        at=utc_now(),
        conversation_id=body.conversation_id,
        history_complete=body.history_complete,
    )
    if captured is None:
        raise HTTPException(status_code=404, detail=_NO_RECORD)
    return captured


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
        at=utc_now(),
    )
    return AttachmentSaved(status=order.status)


@checked.post("/sent", responses=refusals(_NO_ORDER))
def message_sent(request: Request, body: SentReport) -> Sent:
    """The seller pressed Send on Etsy. The message's kind is the panel's while the words read
    alike its draft, else the draft of what the order could send now that they read alike
    (ADR-0070): a follow-up is marked sent; on a custom order a proof moves it to Proof sent
    and starts the reply clock, a reminder or an answer moves it on, anything else is logged.
    A message the order's status doesn't take is logged with a warning."""
    sent = reports.record_sent(app_state.workspace(request), body, now=utc_now())
    if sent is None:
        raise HTTPException(status_code=404, detail=_NO_RECORD)
    return sent


router.include_router(checked)
