"""Order follow-ups (order follow-ups spec, *Order page*): one order's shipped message,
delivered check-in and review request, and what the seller does with them. Nothing here sends
on Etsy: **Send on Etsy** hands the message to the extension and the seller presses Send
there. Each action answers with the order page (ADR-0074); the Orders page lists follow-ups
with the orders (``order_list``)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, Request
from pydantic import BaseModel

from etsy_listings.core.application import message_files
from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.messages import draft, preview
from etsy_listings.core.application.follow_ups.templates import FOLLOW_UP_MESSAGES
from etsy_listings.core.application.message_files import MessageFile
from etsy_listings.core.application.receipts import readings
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FOLLOW_UP_TITLES,
    FollowUpKind,
)
from etsy_listings.core.follow_ups.model import FollowUp, Reading
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.server.api import app_state
from etsy_listings.server.api.message_previews import MessagePreview, message_preview
from etsy_listings.server.api.order_page import OrderPage, order_page
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(prefix="/api/follow-ups", tags=["follow-ups"])

_MISSING: Final = {404: "The app doesn't follow up that order"}
_REFUSED: Final = {404: "The app doesn't follow up that order", 422: "Refused, with the reason"}


class FollowUpKindBody(BaseModel):
    kind: FollowUpKind


class ReadingBody(BaseModel):
    reading: Reading


class AgentReadingBody(BaseModel):
    message_id: str
    """The reply the turn named."""
    reading: Reading
    note: str = ""
    """Why, in a few words."""


class FollowUpTemplate(BaseModel):
    """One message's packaged default, which its shop-default file starts as."""

    kind: FollowUpKind
    title: str
    default_ref: str
    """The shop default file, used while ``settings.yaml`` names no other."""
    default_text: str


class FollowUpTemplateFile(BaseModel):
    """A common-copy file a follow-up can take its text from."""

    ref: str
    title: str
    summary: str | None
    kinds: list[FollowUpKind]
    """The follow-ups it serves."""
    text: str
    revision: str
    """What a save names, so it never overwrites an edit made meanwhile."""


class FileSave(BaseModel):
    ref: str
    text: str
    revision: str


class FileCreate(BaseModel):
    kind: FollowUpKind
    text: str


class FollowUpPlaceholder(BaseModel):
    name: str
    label: str


class FollowUpPreviewBody(BaseModel):
    text: str


class FollowUpMessages(BaseModel):
    """What the Follow-up messages tab needs beside ``settings.yaml``'s ``follow_ups`` section:
    the packaged defaults and the common-copy files the messages can use."""

    templates: list[FollowUpTemplate]
    files: list[FollowUpTemplateFile]
    """Every common-copy file that serves a follow-up; ``settings.yaml``'s
    ``follow_ups.<kind>.ref`` picks one per message."""
    placeholders: list[FollowUpPlaceholder]


@router.get("/messages")
def follow_up_messages(request: Request) -> FollowUpMessages:
    workspace = app_state.workspace(request)
    return FollowUpMessages(
        templates=[
            FollowUpTemplate(
                kind=k,
                title=FOLLOW_UP_TITLES[k],
                default_ref=FOLLOW_UP_MESSAGES.default_refs[k],
                default_text=FOLLOW_UP_MESSAGES.default_body(k),
            )
            for k in FOLLOW_UP_KINDS
        ],
        files=[_file(f) for f in message_files.list_files(FOLLOW_UP_MESSAGES, workspace)],
        placeholders=[
            FollowUpPlaceholder(name=n, label=label) for n, label in FOLLOW_UP_PLACEHOLDERS.items()
        ],
    )


@router.post("/messages/preview", responses=refusals({422: "A placeholder no follow-up fills"}))
def preview_follow_up_message(request: Request, body: FollowUpPreviewBody) -> MessagePreview:
    """``text`` filled for a sample order, signed as ``settings.yaml`` says, by the rule drafts
    use: a line whose placeholder is empty is left out."""
    return message_preview(preview(app_state.workspace(request), body.text))


_FILE_REFUSALS: Final = {
    404: "No such file",
    412: "Changed on disk since it was read",
    422: "Refused, with the reason",
}


@router.put("/files", responses=refusals(_FILE_REFUSALS))
def save_follow_up_file(request: Request, body: FileSave) -> FollowUpTemplateFile:
    """A follow-up file's text, its front matter kept."""
    saved = message_files.save_file(
        FOLLOW_UP_MESSAGES,
        app_state.workspace(request),
        body.ref,
        body=body.text,
        expected_revision=body.revision,
    )
    return _file(saved)


@router.post("/files", responses=refusals({422: "Refused, with the reason"}))
def create_follow_up_file(request: Request, body: FileCreate) -> FollowUpTemplateFile:
    """A new common-copy file for the message, holding ``text``; choosing it is a settings
    change."""
    workspace = app_state.workspace(request)
    return _file(
        message_files.create_file(FOLLOW_UP_MESSAGES, workspace, body.kind, body=body.text)
    )


def _file(f: MessageFile[FollowUpKind]) -> FollowUpTemplateFile:
    return FollowUpTemplateFile(
        ref=f.ref,
        title=f.document.title,
        summary=f.document.summary,
        kinds=list(f.kinds),
        text=f.document.body,
        revision=f.revision,
    )


@router.post("/{receipt}/sent", responses=refusals(_MISSING))
def mark_sent(request: Request, receipt: int, body: FollowUpKindBody) -> OrderPage:
    """**Mark as sent**: the seller sent it some other way than through the extension. The
    timeline keeps the message as drafted now, until the extension reads it on Etsy."""
    workspace = app_state.workspace(request)
    f = FollowUp.of(OrderStore(workspace).require(receipt))
    text = draft(workspace, f, body.kind, workspace.capture_settings().follow_ups)
    actions.mark_sent_by_hand(workspace, receipt, body.kind, text=text, at=_now())
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/skip", responses=refusals(_REFUSED))
def skip(request: Request, receipt: int, body: FollowUpKindBody) -> OrderPage:
    actions.skip(app_state.workspace(request), receipt, body.kind)
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/prepare-review-request", responses=refusals(_REFUSED))
def prepare_review_request(request: Request, receipt: int) -> OrderPage:
    """Prepare the review request while an order is waiting for a reply."""
    actions.prepare_review_request(app_state.workspace(request), receipt, at=_now())
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/unskip", responses=refusals(_MISSING))
def unskip(request: Request, receipt: int, body: FollowUpKindBody) -> OrderPage:
    """Undo a skip."""
    actions.unskip(app_state.workspace(request), receipt, body.kind)
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/reading", responses=refusals(_REFUSED))
def read_as(request: Request, receipt: int, body: ReadingBody) -> OrderPage:
    """The seller's reading of the buyer's reply: *happy* queues the review request, and any
    other closes the order."""
    workspace = app_state.workspace(request)
    readings.read_as_seller(workspace, receipt, "follow_up", body.reading, message=None, at=_now())
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/agent-reading", responses=refusals(_REFUSED))
def agent_reading(request: Request, receipt: int, body: AgentReadingBody) -> OrderPage:
    """A T3 Code turn's reading of a reply, as ``etsy-listings design reading`` records it at
    ``/api/orders/{receipt}/messages/{message}/reading``; kept for one release (ADR-0070)."""
    readings.record_reading(
        app_state.workspace(request),
        receipt,
        message=body.message_id,
        value=body.reading,
        note=body.note,
        at=_now(),
    )
    return order_page(app_state.workspace(request), receipt)


def _now() -> datetime:
    return datetime.now(UTC)
