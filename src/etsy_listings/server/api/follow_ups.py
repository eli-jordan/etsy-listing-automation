"""Order follow-ups (order follow-ups spec, *UI*): every Etsy order's shipped message,
delivered check-in and review request. Nothing here sends on Etsy: **Send on Etsy** hands the
message to the extension and the seller presses Send there."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from etsy_listings.core.application.follow_up_jobs import FOLLOW_UPS_JOB
from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.messages import product_name, sample_values
from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.follow_ups.views import FollowUpView, follow_up_views
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FOLLOW_UP_PLACEHOLDERS,
    FOLLOW_UP_TITLES,
    FollowUpKind,
    default_follow_up_text,
)
from etsy_listings.core.follow_ups.model import ReadBy, Reading
from etsy_listings.core.follow_ups.progress import Group, ReplyAction, StepState
from etsy_listings.server.api import app_state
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


class FollowUpRow(BaseModel):
    """One order on the Follow-ups page."""

    receipt: int
    buyer_first_name: str | None
    product: str | None
    """The first item's lead title phrase, "and N more" for the rest."""
    ordered_at: datetime
    shipped_at: datetime | None
    delivered_at: datetime | None
    parcels: list[FollowUpParcel]
    custom: bool
    """Also a custom order, with its own page."""
    group: Group
    label: str
    due: FollowUpKind | None
    due_since: datetime | None
    message: str | None
    """The due message, filled for this order: what *Send on Etsy* puts in the reply box."""
    reply: FollowUpReply | None
    reply_action: ReplyAction | None
    review: FollowUpReview | None
    steps: list[FollowUpStep]


class FollowUpList(BaseModel):
    follow_ups: list[FollowUpRow]
    """To send (oldest first), Needs you, Waiting, then the most recent Done."""
    to_send: int
    needs_you: int
    """The nav badge is ``to_send + needs_you``."""
    synced_at: datetime | None
    sync_error: str | None
    """What the last sync couldn't do: Etsy, Printify or the reviews."""
    extension_alert: str | None


class FollowUpKindBody(BaseModel):
    kind: FollowUpKind


class ReadingBody(BaseModel):
    reading: Reading


class FollowUpTemplate(BaseModel):
    kind: FollowUpKind
    title: str
    default_text: str


class FollowUpPlaceholder(BaseModel):
    name: str
    label: str


class FollowUpMessages(BaseModel):
    """What the Messages tab needs beside ``settings.yaml``'s ``follow_ups`` section."""

    templates: list[FollowUpTemplate]
    placeholders: list[FollowUpPlaceholder]
    sample: dict[str, str | int | None]
    """The values the preview fills, the shop's name and signature included."""


@router.get("")
def list_follow_ups(request: Request) -> FollowUpList:
    workspace = app_state.workspace(request)
    rows = [_row(v) for v in follow_up_views(workspace, now=_now())]
    state = sync_state(workspace)
    return FollowUpList(
        follow_ups=rows,
        to_send=sum(row.group == "to_send" for row in rows),
        needs_you=sum(row.group == "needs_you" for row in rows),
        synced_at=state.synced_at,
        sync_error=state.error,
        extension_alert=capture_alert(workspace),
    )


@router.post(
    "/sync",
    responses=refusals(
        {502: "The sync didn't finish; the server log says why", 503: "No follow-ups job here"}
    ),
)
def sync_follow_ups(request: Request) -> FollowUpList:
    """**Check now**: read Etsy and Printify now, after any hourly run already going."""
    scheduler = app_state.scheduler(request)
    if FOLLOW_UPS_JOB not in scheduler.job_names:
        raise HTTPException(status_code=503, detail="This server doesn't follow up orders.")
    if not scheduler.run_now(FOLLOW_UPS_JOB):
        raise HTTPException(
            status_code=502, detail="The check didn't finish; the server log says why."
        )
    return list_follow_ups(request)


@router.get("/messages")
def follow_up_messages(request: Request) -> FollowUpMessages:
    workspace = app_state.workspace(request)
    settings = workspace.capture_settings().follow_ups
    return FollowUpMessages(
        templates=[
            FollowUpTemplate(
                kind=k, title=FOLLOW_UP_TITLES[k], default_text=default_follow_up_text(k)
            )
            for k in FOLLOW_UP_KINDS
        ],
        placeholders=[
            FollowUpPlaceholder(name=n, label=label) for n, label in FOLLOW_UP_PLACEHOLDERS.items()
        ],
        sample=sample_values(workspace, settings),
    )


@router.post("/{receipt}/sent", responses=refusals(_MISSING))
def mark_sent(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpList:
    """**Mark as sent**: the seller sent it some other way than through the extension."""
    actions.mark_sent(app_state.workspace(request), receipt, body.kind, at=_now())
    return list_follow_ups(request)


@router.post("/{receipt}/skip", responses=refusals(_REFUSED))
def skip(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpList:
    actions.skip(app_state.workspace(request), receipt, body.kind)
    return list_follow_ups(request)


@router.post("/{receipt}/unskip", responses=refusals(_MISSING))
def unskip(request: Request, receipt: int, body: FollowUpKindBody) -> FollowUpList:
    """Undo a skip."""
    actions.unskip(app_state.workspace(request), receipt, body.kind)
    return list_follow_ups(request)


@router.post("/{receipt}/reading", responses=refusals(_REFUSED))
def read_as(request: Request, receipt: int, body: ReadingBody) -> FollowUpList:
    """The seller's reading of the buyer's reply; *happy* queues the review request."""
    actions.read_as(app_state.workspace(request), receipt, body.reading)
    return list_follow_ups(request)


@router.post("/{receipt}/handled", responses=refusals(_REFUSED))
def handled(request: Request, receipt: int) -> FollowUpList:
    """The seller answered the buyer themselves."""
    actions.handled(app_state.workspace(request), receipt, at=_now())
    return list_follow_ups(request)


def _row(v: FollowUpView) -> FollowUpRow:
    f, shown = v.follow_up, v.progress
    return FollowUpRow(
        receipt=f.receipt,
        buyer_first_name=f.buyer_first_name,
        product=product_name(f),
        ordered_at=f.ordered_at,
        shipped_at=f.shipped_at,
        delivered_at=f.delivered_at,
        parcels=[FollowUpParcel(number=p.number, carrier=p.carrier, url=p.url) for p in f.parcels],
        custom=f.custom,
        group=shown.group,
        label=shown.label,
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
                kind=s.kind, title=FOLLOW_UP_TITLES[s.kind], state=s.state, note=s.note, at=s.at
            )
            for s in shown.steps
        ],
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
