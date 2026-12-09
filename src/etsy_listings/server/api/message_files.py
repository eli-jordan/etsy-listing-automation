"""Common-copy message files over HTTP, one API for both families: ``follow-ups`` (the Orders
page's Messages tab) and ``buyer-messages`` (a custom listing's Buyer messages tab). A save
names the revision it read in ``If-Match``, so it never overwrites an edit made meanwhile; it
keeps the file's front matter, and every listing or follow-up using the file gets the text."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel

from etsy_listings.core.application import listing_messages, message_files
from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES
from etsy_listings.core.application.follow_ups.templates import FOLLOW_UP_MESSAGES
from etsy_listings.core.application.message_files import MessageFamily, MessageFile
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.errors import RefusedError
from etsy_listings.server.api import app_state
from etsy_listings.server.api.listings import target
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(prefix="/api/message-files", tags=["message-files"])

FamilyName = Literal["follow-ups", "buyer-messages"]
MessageKind = FollowUpKind | BuyerMessageKind


class MessageKindRefusedError(RefusedError): ...


class MessageFileBody(BaseModel):
    ref: str
    title: str
    summary: str | None
    targets: list[str]
    kinds: list[MessageKind]
    """The messages the file serves, from its targets: the picker offers it for these."""
    body: str
    revision: str
    """What the next save must name; ``absent`` while a shop default isn't written yet."""
    default_body: str | None
    """A shop default's packaged text; the Buyer messages tab can't edit a shop default."""
    edited: bool
    """A shop default whose text in the workspace differs from the packaged one."""
    used_by_others: int
    """Other custom listings whose messages use the file, explicitly or as the shop default."""


class MessageFileSave(BaseModel):
    ref: str
    body: str


class MessageFileCreate(BaseModel):
    kind: MessageKind
    body: str


def file_body(
    file: MessageFile[FollowUpKind] | MessageFile[BuyerMessageKind], used_by_others: int = 0
) -> MessageFileBody:
    document = file.document
    return MessageFileBody(
        ref=file.ref,
        title=document.title,
        summary=document.summary,
        targets=list(document.targets),
        kinds=list(file.kinds),
        body=document.body,
        revision=file.revision,
        default_body=file.default_body,
        edited=file.default_body is not None and document.body != file.default_body,
        used_by_others=used_by_others,
    )


def _listing_family(
    request: Request, listing: str | None
) -> tuple[MessageFamily[BuyerMessageKind], Callable[[str], int]]:
    """A listing's buyer messages allow its questions' placeholders beside every order's, and
    count the other listings using a file."""
    if listing is None:
        return BUYER_MESSAGES, lambda _: 0
    found = target(request, listing)
    custom = found.workspace.load_listing(found.name).custom
    usage = listing_messages.file_usage(found.workspace, excluding=found.name)
    return listing_messages.listing_family(custom), lambda ref: usage[ref]


def _save[K: str](
    messages: MessageFamily[K], request: Request, body: MessageFileSave, revision: str
) -> MessageFile[K]:
    workspace = app_state.workspace(request)
    return message_files.save_file(
        messages, workspace, body.ref, body=body.body, expected_revision=revision
    )


def _create[K: str](
    messages: MessageFamily[K], request: Request, body: MessageFileCreate
) -> MessageFile[K]:
    kinds = {kind: kind for kind in messages.kinds}
    if body.kind not in kinds:
        raise MessageKindRefusedError(f"{body.kind!r} is not a {messages.name} kind")
    return message_files.create_file(
        messages, app_state.workspace(request), kinds[body.kind], body=body.body
    )


_REFUSALS = refusals(
    {
        404: "No such listing or file",
        412: "The file changed on disk since the `If-Match` revision; nothing was overwritten",
        422: "A placeholder the messages don't have, or a file or kind the family doesn't hold",
    }
)


@router.patch("/{family}", responses=_REFUSALS)
def save_message_file(
    request: Request,
    family: FamilyName,
    body: MessageFileSave,
    if_match: Annotated[str, Header()],
    listing: str | None = None,
) -> MessageFileBody:
    """The file's text. ``listing``: the buyer messages as that listing edits them."""
    if family == "follow-ups":
        return file_body(_save(FOLLOW_UP_MESSAGES, request, body, if_match))
    messages, usage = _listing_family(request, listing)
    saved = _save(messages, request, body, if_match)
    return file_body(saved, usage(saved.ref))


@router.post("/{family}", responses=_REFUSALS)
def create_message_file(
    request: Request, family: FamilyName, body: MessageFileCreate, listing: str | None = None
) -> MessageFileBody:
    """A new ``<kind>-<n>.md`` in the family's folder holding ``body``; pointing a message at
    it is the page's next save."""
    if family == "follow-ups":
        return file_body(_create(FOLLOW_UP_MESSAGES, request, body))
    messages, _ = _listing_family(request, listing)
    return file_body(_create(messages, request, body))
