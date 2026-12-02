"""The Chrome extension's endpoints (technical design, *Chrome extension*; ADR-0066;
extension-updates.md). The extension's service worker reports what it sees on Etsy
Messages; the app applies it through the transition table and never sends on Etsy.

Every request but ``/version`` carries the extension's build in ``X-Extension-Version``;
another build gets 409, so a stale extension reloads instead of writing (*No silent
drift*). Before any build there is nothing to compare, and nothing is refused.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from etsy_listings.core.application.orders import proofs, replies
from etsy_listings.core.application.orders.proofs import Sent, SentMessage
from etsy_listings.core.application.orders.replies import Captured
from etsy_listings.core.browser_extension import CaptureReport, Health, built_version, report_health
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    CapturedMessages,
    ExtensionVersion,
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


@checked.post("/messages", responses=refusals(_NO_ORDER))
def capture_messages(request: Request, body: CapturedMessages) -> Captured:
    """Messages read from the buyer's conversation, deduplicated by Etsy message id; new
    buyer messages on an order waiting on the buyer queue a classify run."""
    return replies.capture_messages(
        app_state.workspace(request), body.receipt, body.messages, at=_now()
    )


@checked.post(
    "/sent",
    responses=refusals(_NO_ORDER | {409: "The order's status doesn't take what was sent"}),
)
def message_sent(request: Request, body: SentMessage) -> Sent:
    """The seller pressed Send on Etsy: a proof moves the order to Proof sent and starts the
    reply clock, a reminder or an answer moves it on, anything else is logged."""
    return proofs.record_sent(app_state.workspace(request), body, at=_now())


def _now() -> datetime:
    return datetime.now(UTC)


router.include_router(checked)
