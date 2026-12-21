"""The pin-week agent's endpoints, behind ``etsy-listings pinterest …`` (technical design,
*The CLI*; ADR-0079): the agent changes a pin week only through these, so the server stays the
only writer. A refused pin answers 200 with ``ok: false`` and every field's refusal."""

from __future__ import annotations

from datetime import UTC, date, datetime

from fastapi import APIRouter, Request, UploadFile

from etsy_listings.core.application.pinterest import posting, readback, seo, weeks
from etsy_listings.core.application.pinterest.posting import Uploaded, Verified
from etsy_listings.core.application.pinterest.readback import ReadBack, ReadbackAnswer
from etsy_listings.core.application.pinterest.seo import SeoAnswer, SeoVariants
from etsy_listings.core.application.pinterest.weeks import (
    AgentAnswer,
    NewPin,
    PinFields,
    SceneStored,
)
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/pinterest", tags=["pinterest"])

_NO_WEEK = refusals({404: "No such pin week"})
_NO_LISTING = refusals({404: "No such listing"})


class TurnFailedRequest(ApiModel):
    reason: str
    """Why the turn can't be finished, in the seller's words: it is the push's text."""
    pin: str | None = None
    """The pin whose remake failed: the pin keeps its image."""


def _pushes(request: Request) -> weeks.PinterestPushes:
    services = app_state.services(request)
    return weeks.PinterestPushes(services.push_devices, services.push_sender)


@router.post("/weeks/{week}/pins", responses=_NO_WEEK)
def add_pin(request: Request, week: date, body: NewPin) -> AgentAnswer:
    """``pinterest pin add``: a pin in an empty slot, its render queued."""
    services = app_state.services(request)
    return weeks.add_pin(
        services.workspace, services.pin_renders, week, body, now=datetime.now(UTC)
    )


@router.post("/pins/{pin}/replace", responses=refusals({404: "No such pin"}))
def replace_pin(request: Request, pin: str, body: PinFields) -> AgentAnswer:
    """``pinterest pin replace``: a remake, its slot kept and back to review."""
    services = app_state.services(request)
    return weeks.replace_pin(
        services.workspace, services.pin_renders, pin, body, now=datetime.now(UTC)
    )


@router.post("/weeks/{week}/ready", responses=_NO_WEEK)
def week_ready(request: Request, week: date) -> AgentAnswer:
    """``pinterest week ready``: ends the build and tells the seller."""
    return weeks.week_ready(
        app_state.workspace(request), _pushes(request), week, now=datetime.now(UTC)
    )


@router.post("/weeks/{week}/turn-failed", responses=_NO_WEEK)
def turn_failed(request: Request, week: date, body: TurnFailedRequest) -> AgentAnswer:
    """``pinterest turn failed``: the agent can't finish its turn; the seller hears why."""
    return weeks.turn_failed(
        app_state.workspace(request),
        _pushes(request),
        week,
        body.reason,
        now=datetime.now(UTC),
        pin_id=body.pin,
    )


@router.post("/weeks/{week}/scenes", responses=_NO_WEEK)
def store_scene(request: Request, week: date, image: UploadFile) -> SceneStored:
    """``pin add`` and ``pin replace`` with ``--image``: the Kittl scene, kept under the week
    once it is a 2:3 image; the pin then names what this answers."""
    name = image.filename or ""
    return weeks.store_scene(app_state.workspace(request), week, name, image.file.read())


@router.post("/weeks/{week}/uploaded", responses=_NO_WEEK)
def week_uploaded(request: Request, week: date, body: Uploaded) -> AgentAnswer:
    """``pinterest week uploaded``: ends a post turn; the check follows in 3 hours."""
    return posting.week_uploaded(app_state.workspace(request), week, body, now=datetime.now(UTC))


@router.post("/weeks/{week}/verified", responses=_NO_WEEK)
def week_verified(request: Request, week: date, body: Verified) -> AgentAnswer:
    """``pinterest week verified``: ends a verify turn with what the agent found."""
    return posting.week_verified(
        app_state.workspace(request), _pushes(request), week, body, now=datetime.now(UTC)
    )


@router.post("/weeks/{week}/readback", responses=_NO_WEEK)
def week_readback(request: Request, week: date, body: ReadBack) -> ReadbackAnswer:
    """``pinterest week readback``: ends Monday's read-back with what the agent found."""
    return readback.week_readback(app_state.workspace(request), week, body, now=datetime.now(UTC))


@router.get("/seo/{listing}", responses=_NO_LISTING)
def seo_show(request: Request, listing: str) -> SeoAnswer:
    """``pinterest seo show``: the listing's SEO variants, used ones included."""
    return seo.show(app_state.workspace(request), listing)


@router.put(
    "/seo/{listing}",
    responses=refusals(
        {404: "No such listing", 409: "A pin not yet uploaded holds one of its variants"}
    ),
)
def seo_set(request: Request, listing: str, body: SeoVariants) -> SeoAnswer:
    """``pinterest seo set``: replaces the listing's variants, or answers every refusal."""
    return seo.replace(app_state.workspace(request), listing, body, now=datetime.now(UTC))
