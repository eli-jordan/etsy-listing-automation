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

from etsy_listings.core.browser_extension import CaptureReport, Health, built_version, report_health
from etsy_listings.server.api import app_state
from etsy_listings.server.api.schemas import ExtensionVersion, StaleBuild, StaleExtension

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


def _now() -> datetime:
    return datetime.now(UTC)


router.include_router(checked)
