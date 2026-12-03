"""A custom listing's Buyer messages tab: the files its messages may use, its placeholders and
samples, a preview, and the common-copy edits the tab makes. Which source each message uses
saves with the listing (``custom.messages``) through the listing document API."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from etsy_listings.core.application import listing_messages, workspace_settings
from etsy_listings.core.application.buyer_messages import (
    MESSAGE_TITLES,
    Filled,
    message_text,
    placeholders_for,
)
from etsy_listings.core.application.listing_messages import MessageFile, PreviewRequest
from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.errors import UserFacingError
from etsy_listings.server.api.listings import Target, target
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(tags=["listing-messages"])

MessageSourceKind = Literal["default", "file", "listing"]


class MessageKindInfo(BaseModel):
    kind: BuyerMessageKind
    title: str
    default_ref: str
    """The shop default file (``settings.yaml`` ``custom_designs.messages``)."""


class ListingMessage(BaseModel):
    kind: BuyerMessageKind
    source: MessageSourceKind
    """``default``: the shop's file; ``file``: one the listing names; ``listing``: its own text."""
    ref: str | None
    text: str | None
    """The text drafts are filled from; ``None`` when its file can't be read (``problem``)."""
    problem: str | None = None


class MessageFileBody(BaseModel):
    ref: str
    title: str
    summary: str | None
    targets: list[str]
    message: BuyerMessageKind | None
    """The kind the file was written for; any buyer-message file serves any kind."""
    body: str
    revision: str
    """What the next save must name; ``absent`` while a seeded default isn't written yet."""
    default_body: str | None
    """A seeded default's packaged text, for *Reset to default*."""
    edited: bool
    """A seeded default whose text differs from the packaged one."""
    used_by_others: int
    """Other custom listings whose messages use the file, explicitly or as the shop default."""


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
    """Every common-copy file usable as a source: buyer messages and description snippets."""
    placeholders: PlaceholderGroups
    samples: list[SampleOrderInfo]
    """The listing's samples, which the preview fills as orders. Empty: the preview names
    each placeholder instead."""


class PreviewBody(BaseModel):
    kind: BuyerMessageKind
    text: str
    sample: str | None = None


class FilledSegment(BaseModel):
    text: str
    placeholder: str | None
    """The placeholder this text filled; ``None`` for the message's own words."""


class MessagePreview(BaseModel):
    lines: list[list[FilledSegment]]
    dropped: int
    """Lines left out because a placeholder on them had no value for this order."""


class FileSave(BaseModel):
    ref: str
    revision: str
    body: str


class FileRevision(BaseModel):
    ref: str
    revision: str


class FileCreate(BaseModel):
    kind: BuyerMessageKind
    body: str


def _settings(target: Target) -> CustomDesignsSettings:
    try:
        return workspace_settings.read_settings(target.workspace).settings.custom_designs
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


def _custom(target: Target) -> CustomListing | None:
    try:
        return target.workspace.load_listing(target.name).custom
    except (OSError, ValueError) as exc:
        raise HTTPException(422, detail=str(exc)) from exc


def _file_body(file: MessageFile) -> MessageFileBody:
    document = file.document
    return MessageFileBody(
        ref=file.ref,
        title=document.title,
        summary=document.summary,
        targets=list(document.targets),
        message=document.message,
        body=document.body,
        revision=file.revision,
        default_body=file.default_body,
        edited=file.default_body is not None and document.body != file.default_body,
        used_by_others=file.used_by_others,
    )


def _message(
    target: Target,
    kind: BuyerMessageKind,
    settings: CustomDesignsSettings,
    custom: CustomListing | None,
) -> ListingMessage:
    named = custom.messages.get(kind) if custom else None
    try:
        text = message_text(target.workspace, kind, settings=settings, custom=custom)
    except UserFacingError as exc:
        source: MessageSourceKind = "default" if named is None else "file"
        ref = settings.messages[kind] if named is None else named.ref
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
    settings = _settings(target)
    custom = _custom(target)
    labels = listing_messages.listing_placeholders(custom)
    files = listing_messages.message_files(target.workspace, settings, listing=target.name)
    return ListingBuyerMessages(
        kinds=[
            MessageKindInfo(kind=k, title=MESSAGE_TITLES[k], default_ref=settings.messages[k])
            for k in MESSAGE_TITLES
        ],
        messages=[_message(target, k, settings, custom) for k in BUYER_MESSAGE_KINDS],
        files=[_file_body(f) for f in files],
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
    return _preview(filled)


def _preview(filled: Filled) -> MessagePreview:
    return MessagePreview(
        lines=[
            [FilledSegment(text=s.text, placeholder=s.placeholder) for s in line]
            for line in filled.lines
        ],
        dropped=filled.dropped,
    )


_FILE_REFUSALS = refusals(
    {
        404: "No such listing or file",
        412: "The file changed on disk since `revision`; nothing was overwritten",
        422: "A placeholder this listing doesn't have, or a file that is no buyer message",
    }
)


def _with_usage(target: Target, file: MessageFile) -> MessageFileBody:
    usage = listing_messages.file_usage(target.workspace, _settings(target), excluding=target.name)
    return _file_body(file).model_copy(update={"used_by_others": usage[file.ref]})


@router.post(
    "/api/listings/{name}/buyer-messages/files/save",
    response_model=MessageFileBody,
    responses=_FILE_REFUSALS,
)
def save_message_file(
    target: Annotated[Target, Depends(target)], body: FileSave
) -> MessageFileBody:
    """The file's text, its front matter kept. Every listing using the file gets the new text."""
    saved = listing_messages.save_message_file(
        target.workspace,
        body.ref,
        body=body.body,
        expected_revision=body.revision,
        known=placeholders_for(_custom(target)),
    )
    return _with_usage(target, saved)


@router.post(
    "/api/listings/{name}/buyer-messages/files",
    response_model=MessageFileBody,
    responses=_FILE_REFUSALS,
)
def create_message_file(
    target: Annotated[Target, Depends(target)], body: FileCreate
) -> MessageFileBody:
    """A new ``common-copy/buyer-message-<kind>-<n>.md`` holding ``body``. The editor then
    points the message at it."""
    created = listing_messages.create_message_file(
        target.workspace, body.kind, body=body.body, known=placeholders_for(_custom(target))
    )
    return _file_body(created)


@router.post(
    "/api/listings/{name}/buyer-messages/files/target",
    response_model=MessageFileBody,
    responses=_FILE_REFUSALS,
)
def add_message_target(
    target: Annotated[Target, Depends(target)], body: FileRevision
) -> MessageFileBody:
    """``buyer-message`` added to a description snippet's targets, so a message can use it."""
    saved = listing_messages.add_message_target(
        target.workspace, body.ref, expected_revision=body.revision
    )
    return _with_usage(target, saved)


@router.post(
    "/api/listings/{name}/buyer-messages/files/reset",
    response_model=MessageFileBody,
    responses=_FILE_REFUSALS,
)
def reset_message_file(
    target: Annotated[Target, Depends(target)], body: FileRevision
) -> MessageFileBody:
    """A seeded default file back to the shop's packaged text."""
    saved = listing_messages.reset_message_file(
        target.workspace, body.ref, expected_revision=body.revision
    )
    return _with_usage(target, saved)
