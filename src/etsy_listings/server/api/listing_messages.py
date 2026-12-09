"""A custom listing's Buyer messages tab: the files its messages may use, its placeholders and
samples, and a preview; it edits the files through ``/api/message-files/buyer-messages``.
Which source each message uses saves with the listing (``custom.messages``) through the
listing document API."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from etsy_listings.core.application import listing_messages, message_files, workspace_settings
from etsy_listings.core.application.buyer_messages import (
    BUYER_MESSAGES,
    MESSAGE_TITLES,
    message_text,
)
from etsy_listings.core.application.listing_messages import PreviewRequest
from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    DEFAULT_MESSAGE_REFS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.errors import UserFacingError
from etsy_listings.server.api.listings import Target, target
from etsy_listings.server.api.message_files import MessageFileBody, file_body
from etsy_listings.server.api.message_previews import MessagePreview, message_preview
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(tags=["listing-messages"])

MessageSourceKind = Literal["default", "file", "listing"]


class MessageKindInfo(BaseModel):
    kind: BuyerMessageKind
    title: str
    default_ref: str
    """The shop default file, ``common-copy/buyer_messages/default-<kind>.md``."""


class ListingMessage(BaseModel):
    kind: BuyerMessageKind
    source: MessageSourceKind
    """``default``: the shop's file; ``file``: one the listing names; ``listing``: its own text."""
    ref: str | None
    text: str | None
    """The text drafts are filled from; ``None`` when its file can't be read (``problem``)."""
    problem: str | None = None


class PlaceholderInfo(BaseModel):
    key: str
    label: str


class PlaceholderGroups(BaseModel):
    order: list[PlaceholderInfo]
    questions: list[PlaceholderInfo]
    """What this listing's text and choice questions fill, labelled by the question."""


class SampleOrderInfo(BaseModel):
    id: str
    label: str


class ListingBuyerMessages(BaseModel):
    kinds: list[MessageKindInfo]
    messages: list[ListingMessage]
    files: list[MessageFileBody]
    """Every buyer message file in common copy, and each shop default not yet written."""
    placeholders: PlaceholderGroups
    samples: list[SampleOrderInfo]
    """The listing's samples, which the preview fills as orders. Empty: the preview names
    each placeholder instead."""


class PreviewBody(BaseModel):
    kind: BuyerMessageKind
    text: str
    sample: str | None = None


def _settings(target: Target) -> CustomDesignsSettings:
    try:
        return workspace_settings.read_settings(target.workspace).model.custom_designs
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


def _custom(target: Target) -> CustomListing | None:
    try:
        return target.workspace.load_listing(target.name).custom
    except (OSError, ValueError) as exc:
        raise HTTPException(422, detail=str(exc)) from exc


def _message(
    target: Target,
    kind: BuyerMessageKind,
    custom: CustomListing | None,
) -> ListingMessage:
    named = custom.messages.get(kind) if custom else None
    try:
        text = message_text(target.workspace, kind, custom=custom)
    except UserFacingError as exc:
        source: MessageSourceKind = "default" if named is None else "file"
        ref = DEFAULT_MESSAGE_REFS[kind] if named is None else named.ref
        return ListingMessage(kind=kind, source=source, ref=ref, text=None, problem=str(exc))
    return ListingMessage(kind=kind, source=text.source, ref=text.ref, text=text.body)


@router.get(
    "/api/listings/{name}/buyer-messages",
    response_model=ListingBuyerMessages,
    responses=refusals({404: "No such listing"}),
)
def read_listing_messages(target: Annotated[Target, Depends(target)]) -> ListingBuyerMessages:
    """The listing's seven messages and where each takes its text from, the files they may
    use, the placeholders they may name, and the samples the preview fills them from."""
    custom = _custom(target)
    labels = listing_messages.listing_placeholders(custom)
    usage = listing_messages.file_usage(target.workspace, excluding=target.name)
    files = message_files.list_files(BUYER_MESSAGES, target.workspace)
    return ListingBuyerMessages(
        kinds=[
            MessageKindInfo(kind=k, title=MESSAGE_TITLES[k], default_ref=DEFAULT_MESSAGE_REFS[k])
            for k in MESSAGE_TITLES
        ],
        messages=[_message(target, k, custom) for k in BUYER_MESSAGE_KINDS],
        files=[file_body(f, usage[f.ref]) for f in files],
        placeholders=PlaceholderGroups(
            order=[PlaceholderInfo(key=k, label=v) for k, v in labels.order.items()],
            questions=[PlaceholderInfo(key=k, label=v) for k, v in labels.questions.items()],
        ),
        samples=[
            SampleOrderInfo(id=s.id, label=s.label)
            for s in listing_messages.sample_orders(target.workspace, target.name)
        ],
    )


@router.post(
    "/api/listings/{name}/buyer-messages/preview",
    response_model=MessagePreview,
    responses=refusals({404: "No such listing", 422: "A placeholder this listing doesn't have"}),
)
def preview_listing_message(
    target: Annotated[Target, Depends(target)], body: PreviewBody
) -> MessagePreview:
    """``text`` filled as one of the listing's samples would read it, by the rule drafts use:
    a line whose placeholder is empty is left out."""
    filled = listing_messages.preview(
        target.workspace,
        target.name,
        PreviewRequest(kind=body.kind, text=body.text, sample=body.sample),
        settings=_settings(target),
    )
    return message_preview(filled)
