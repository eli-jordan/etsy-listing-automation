"""Order follow-ups (order follow-ups spec, *Order page*): one order's shipped message,
delivered check-in and review request, and what the seller does with them. Nothing here sends
on Etsy: **Send on Etsy** hands the message to the extension and the seller presses Send
there. The Orders page lists follow-ups with the orders (``order_list``)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, Request
from pydantic import BaseModel

from etsy_listings.core.application import message_files
from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.messages import draft, preview, product_name
from etsy_listings.core.application.follow_ups.reading_turns import record_reading
from etsy_listings.core.application.follow_ups.templates import FOLLOW_UP_MESSAGES
from etsy_listings.core.application.follow_ups.views import FollowUpView, view
from etsy_listings.core.application.message_files import MessageFile
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts.receipt import Receipt
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FOLLOW_UP_TITLES,
    FollowUpKind,
)
from etsy_listings.core.follow_ups.history import Who, history
from etsy_listings.core.follow_ups.model import FollowUp, ReadBy, Reading, SentOrSkipped
from etsy_listings.core.follow_ups.progress import (
    Group,
    ReplyAction,
    Standing,
    StepSkip,
    StepState,
)
from etsy_listings.core.follow_ups.store import FollowUpNotFoundError, FollowUpStore
from etsy_listings.core.orders.presentation import Tone
from etsy_listings.core.orders.runs import order_thread
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.message_previews import MessagePreview, message_preview
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(prefix="/api/follow-ups", tags=["follow-ups"])

_MISSING: Final = {404: "The app doesn't follow up that order"}
_REFUSED: Final = {404: "The app doesn't follow up that order", 422: "Refused, with the reason"}


class FollowUpParcel(BaseModel):
    number: str
    carrier: str
    url: str | None


class FollowUpStep(BaseModel):
    kind: FollowUpKind
    title: str
    state: StepState
    note: str
    """Shown before :attr:`at` when there is one: "Sent", "From", "Off"."""
    at: datetime | None
    skipped: StepSkip | None
    """Why the step is skipped; ``seller`` is the seller's own skip, which they can undo."""


class FollowUpReply(BaseModel):
    text: str
    at: datetime
    reading: Reading | None
    """``None`` while it is being read, or when reading failed."""
    read_by: ReadBy | None
    note: str | None
    read_error: str | None


class FollowUpReview(BaseModel):
    rating: int
    text: str | None
    at: datetime


class FollowUpItem(BaseModel):
    title: str
    variant: str | None
    quantity: int
    listing: str | None
    """The workspace listing it was bought from, whose design is its picture."""


class FollowUpEvent(BaseModel):
    at: datetime
    who: Who
    title: str | None
    """What happened; ``None`` on a message shown with its words."""
    detail: str | None
    message: str | None
    """What the seller sent or the buyer wrote."""
    reading: Reading | None
    """How a reply to the check-in reads."""
    read_by: ReadBy | None
    kind: FollowUpKind | None
    """Which message the seller sent."""


class FollowUpRow(BaseModel):
    """One order's follow-ups, as its order page shows them."""

    receipt: int
    buyer_first_name: str | None
    product: str | None
    """The first item's lead title phrase, "and N more" for the rest."""
    items: list[FollowUpItem]
    ordered_at: datetime
    ship_by: datetime | None
    shipped_at: datetime | None
    delivered_at: datetime | None
    parcels: list[FollowUpParcel]
    custom: bool
    """Also a custom order, with its proof steps on the same page."""
    conversation_id: int | None
    """The buyer's Etsy conversation, once the extension has read it."""
    standing: Standing
    """Where the follow-ups stand; :attr:`label` says it for the seller."""
    group: Group
    label: str
    tone: Tone
    """The status tag's colour, as the Orders page shows it."""
    next: str
    due: FollowUpKind | None
    due_since: datetime | None
    message: str | None
    """The due message, filled for this order: what *Send on Etsy* puts in the reply box."""
    reply: FollowUpReply | None
    reply_action: ReplyAction | None
    review: FollowUpReview | None
    steps: list[FollowUpStep]
    events: list[FollowUpEvent]
    """The order's timeline, oldest first."""
    thread_link: str | None
    """The T3 Code thread its replies are read in, once one is."""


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


@router.get("/{receipt}", responses=refusals(_MISSING))
def get_follow_up(request: Request, receipt: int) -> FollowUpRow:
    return _detail(request, receipt)


@router.post("/{receipt}/sent", responses=refusals(_MISSING))
def mark_sent(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpRow:
    """**Mark as sent**: the seller sent it some other way than through the extension. The
    timeline keeps the message as drafted now."""
    workspace = app_state.workspace(request)
    f = FollowUpStore(workspace).require(receipt)
    text = draft(workspace, f, body.kind, workspace.capture_settings().follow_ups)
    actions.mark_sent(workspace, receipt, body.kind, SentOrSkipped(sent_at=_now(), text=text))
    return _detail(request, receipt)


@router.post("/{receipt}/skip", responses=refusals(_REFUSED))
def skip(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpRow:
    actions.skip(app_state.workspace(request), receipt, body.kind)
    return _detail(request, receipt)


@router.post("/{receipt}/unskip", responses=refusals(_MISSING))
def unskip(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpRow:
    """Undo a skip."""
    actions.unskip(app_state.workspace(request), receipt, body.kind)
    return _detail(request, receipt)


@router.post("/{receipt}/reading", responses=refusals(_REFUSED))
def read_as(request: Request, receipt: int, body: ReadingBody) -> FollowUpRow:
    """The seller's reading of the buyer's reply: *happy* queues the review request, and any
    other closes the order."""
    actions.read_as(app_state.workspace(request), receipt, body.reading)
    return _detail(request, receipt)


@router.post("/{receipt}/agent-reading", responses=refusals(_REFUSED))
def agent_reading(request: Request, receipt: int, body: AgentReadingBody) -> FollowUpRow:
    """A T3 Code turn's reading of a reply, by ``etsy-listings design reply-reading``."""
    record_reading(
        app_state.workspace(request),
        receipt,
        message=body.message_id,
        reading=body.reading,
        note=body.note,
    )
    return _detail(request, receipt)


def _detail(request: Request, receipt: int) -> FollowUpRow:
    workspace = app_state.workspace(request)
    found = receipts.load(workspace, receipt)
    if found is None or found.follow_up is None:
        raise FollowUpNotFoundError(receipt)
    f = found.follow_up
    shown = view(workspace, f, workspace.capture_settings().follow_ups, _now())
    return _row(shown, custom=found.custom, thread_link=_thread_link(workspace, found, f))


def _thread_link(workspace: Workspace, found: Receipt, f: FollowUp) -> str | None:
    """The follow-up's own thread, else a custom order's design thread it reads replies in."""
    if f.thread is not None:
        return f.thread.link
    design = order_thread(workspace, f.receipt) if found.custom and f.replies else None
    return design.link if design else None


def _row(v: FollowUpView, *, custom: bool, thread_link: str | None) -> FollowUpRow:
    f, shown = v.follow_up, v.progress
    return FollowUpRow(
        receipt=f.receipt,
        buyer_first_name=f.buyer_first_name,
        product=product_name(f),
        items=[
            FollowUpItem(title=i.title, variant=i.variant, quantity=i.quantity, listing=i.listing)
            for i in f.items
        ],
        ordered_at=f.ordered_at,
        ship_by=f.ship_by,
        shipped_at=f.shipped_at,
        delivered_at=f.delivered_at,
        parcels=[FollowUpParcel(number=p.number, carrier=p.carrier, url=p.url) for p in f.parcels],
        custom=custom,
        conversation_id=f.conversation_id,
        standing=shown.standing,
        group=shown.group,
        label=shown.label,
        tone=shown.tone,
        next=shown.next,
        due=shown.due,
        due_since=shown.due_since,
        message=v.message,
        reply=_reply(v),
        reply_action=shown.reply_action,
        review=FollowUpReview(rating=f.review.rating, text=f.review.text, at=f.review.at)
        if f.review
        else None,
        steps=[
            FollowUpStep(
                kind=s.kind,
                title=FOLLOW_UP_TITLES[s.kind],
                state=s.state,
                note=s.note,
                at=s.at,
                skipped=s.skipped,
            )
            for s in shown.steps
        ],
        events=[
            FollowUpEvent(
                at=e.at,
                who=e.who,
                title=e.title,
                detail=e.detail,
                message=e.message,
                reading=e.reading,
                read_by=e.read_by,
                kind=e.kind,
            )
            for e in history(f)
        ],
        thread_link=thread_link,
    )


def _reply(v: FollowUpView) -> FollowUpReply | None:
    reply = v.reply
    if reply is None:
        return None
    return FollowUpReply(
        text=reply.text,
        at=reply.at,
        reading=reply.reading,
        read_by=reply.read_by,
        note=reply.note,
        read_error=reply.read_error,
    )


def _now() -> datetime:
    return datetime.now(UTC)
