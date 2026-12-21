"""The Pinterest page's review of a pin week (technical design, *Review*; spec, *Review*). Every
write answers with the changed pin or the whole week, so the page doesn't read it again."""

from __future__ import annotations

import hashlib
from datetime import UTC, date, datetime
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Query, Request
from starlette.responses import Response

from etsy_listings.core.application.pinterest import posting, remakes, review
from etsy_listings.core.application.pinterest.config import (
    read_pinterest,
    shop_listings,
)
from etsy_listings.core.application.pinterest.remakes import RemakeRequest
from etsy_listings.core.application.pinterest.review import (
    EDITABLE,
    Fill,
    FillListing,
    ImageChange,
    PinChanges,
    Swatch,
)
from etsy_listings.core.pinterest import stats
from etsy_listings.core.pinterest.model import Pattern, Pin, PinWeek, SeoVariant, WeekStatus
from etsy_listings.core.pinterest.scenes import scene_budget
from etsy_listings.core.pinterest.store import PINNED, PinterestStore
from etsy_listings.server.api import app_state
from etsy_listings.server.api.files import serve_file, thumbnail_response
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/pinterest", tags=["pinterest"])

_PIN = refusals({404: "No such pin", 422: "The pin can't change that way now"})
_WEEK = refusals({404: "No such pin week", 422: "Refused: the slot is taken, or similar"})


class ReviewPin(Pin):
    locked: bool
    """Gone to Pinterest, missed or removed: it doesn't move and nothing on it changes."""
    media_url: str | None
    """The rendered image, or a slideshow's MP4, once there is one."""
    cover_url: str | None
    """A slideshow's cover, its first slide: the picture shown wherever it doesn't play."""
    listing_title: str
    """The listing's title, for Links to; its name when the listing index has none."""


class WeekSlot(ApiModel):
    slot: int
    """1 for the week's first."""
    at: datetime
    """US Eastern."""
    pin: ReviewPin | None


class PinWeekView(ApiModel):
    id: date
    """The week's Monday."""
    status: WeekStatus
    thread_id: str | None
    ready_at: datetime | None
    timed_out: bool
    """The build ran out of time: some slots may have no pin."""
    needs_you: str | None
    """Why the last post or verify turn failed, until one ends well or Try again."""
    slots: list[WeekSlot]
    empty: int
    """Slots with no pin."""


class MockupOption(ApiModel):
    path: str
    """What an image change sends back as ``mockup``."""
    url: str
    """A thumbnail of it."""


class PinOptionsView(ApiModel):
    mockups: list[MockupOption]
    colours: list[Swatch]
    """The shirt colours, then black, white and cream."""
    artwork: bool
    """Artwork alone can be made: the listing has a design file."""
    variants: list[SeoVariant]
    boards: list[str]
    """The account's boards by name, for the board picker."""
    scenes_left: int
    """AI scenes left this month: AI model shot and AI flat lay each use one."""
    scenes_renew: date
    """When the budget renews: the 1st of next month."""


class MoveRequest(ApiModel):
    slot: int


def _titles(request: Request) -> dict[str, str]:
    """Every listing's title by name, from the listing index (no Etsy call)."""
    return {
        listing.name: listing.title
        for listing in shop_listings(app_state.workspace(request))
        if listing.title
    }


def _view_pin(pin: Pin, titles: dict[str, str]) -> ReviewPin:
    # A new source is a new URL, so the page never shows the old picture from its cache.
    version = hashlib.sha256(pin.source.model_dump_json().encode()).hexdigest()[:12]

    def url(part: str, file: str | None) -> str | None:
        return None if file is None else f"/api/pinterest/pins/{quote(pin.id)}/{part}?v={version}"

    return ReviewPin(
        **pin.model_dump(),
        locked=pin.status not in EDITABLE,
        media_url=url("media", pin.media.file),
        cover_url=url("cover", pin.media.cover),
        listing_title=titles.get(pin.listing_name, pin.listing_name),
    )


def _view_week(request: Request, week: PinWeek) -> PinWeekView:
    pins = review.week_pins(app_state.workspace(request), week)
    held = {pin.slot_at: pin for pin in pins}
    titles = _titles(request)
    slots = [
        WeekSlot(slot=n, at=at, pin=None if at not in held else _view_pin(held[at], titles))
        for n, at in enumerate(week.slots, start=1)
    ]
    return PinWeekView(
        id=week.id,
        status=week.status,
        thread_id=week.thread_id,
        ready_at=week.ready_at,
        timed_out=week.timed_out,
        needs_you=None if week.needs_you is None else week.needs_you.reason,
        slots=slots,
        empty=sum(slot.pin is None for slot in slots),
    )


@router.get("/weeks/current", responses=refusals({404: "No pin week yet"}))
def current_week(request: Request) -> PinWeekView:
    """The week ready for review, else the one building, else the one posting."""
    return _view_week(request, review.current_week(app_state.workspace(request)))


@router.get("/weeks/{week}", responses=refusals({404: "No such pin week"}))
def read_week(request: Request, week: date) -> PinWeekView:
    return _view_week(request, review.read_week(app_state.workspace(request), week))


@router.patch("/pins/{pin}", responses=_PIN)
def edit_pin(request: Request, pin: str, body: PinChanges) -> ReviewPin:
    """Approve, Skip, Undo, Remove; the wording, a variant's wording, the board."""
    now = datetime.now(UTC)
    changed = review.edit_pin(app_state.workspace(request), pin, body, now=now)
    return _view_pin(changed, _titles(request))


@router.post("/pins/{pin}/move", responses=_PIN)
def move_pin(request: Request, pin: str, body: MoveRequest) -> PinWeekView:
    """To an empty slot, or swapping with the slot's pin."""
    return _view_week(request, review.move_pin(app_state.workspace(request), pin, body.slot))


@router.post("/pins/{pin}/image", responses=_PIN)
def change_image(request: Request, pin: str, body: ImageChange) -> ReviewPin:
    """Another mockup, or artwork alone on a colour; the pin re-renders and waits for review."""
    services = app_state.services(request)
    changed = review.change_image(services.workspace, services.pin_renders, pin, body)
    return _view_pin(changed, _titles(request))


@router.post("/pins/{pin}/remake", responses=_PIN)
def remake_pin(request: Request, pin: str, body: RemakeRequest) -> ReviewPin:
    """A new AI model shot or flat lay: a ``remake`` turn to the week's agent; the pin shows
    Remaking… and waits for review again."""
    services = app_state.services(request)
    made = remakes.remake(services.workspace, services.pin_t3, pin, body, now=datetime.now(UTC))
    return _view_pin(made, _titles(request))


@router.get("/pins/{pin}/media", responses=refusals({404: "No such pin, or no image yet"}))
def pin_media(request: Request, pin: str) -> Response:
    found = review.media_file(app_state.workspace(request), pin)
    return serve_file(found, if_none_match=request.headers.get("if-none-match"))


@router.get("/pins/{pin}/cover", responses=refusals({404: "No such pin, or no cover"}))
def pin_cover(request: Request, pin: str) -> Response:
    """A slideshow's cover."""
    found = review.media_file(app_state.workspace(request), pin, cover=True)
    return serve_file(found, if_none_match=request.headers.get("if-none-match"))


@router.post("/weeks/{week}/approve-all", responses=_WEEK)
def approve_all(request: Request, week: date) -> PinWeekView:
    """Approves every pin waiting for review whose image is done."""
    now = datetime.now(UTC)
    return _view_week(request, review.approve_all(app_state.workspace(request), week, now=now))


@router.post("/weeks/{week}/fill", responses=_WEEK)
def fill(request: Request, week: date, body: Fill) -> ReviewPin:
    """An app-made pin for an empty slot, from any eligible listing."""
    services = app_state.services(request)
    made = review.fill(services.workspace, services.pin_renders, week, body, now=datetime.now(UTC))
    return _view_pin(made, _titles(request))


@router.get("/listings")
def fill_listings(request: Request, q: str = "") -> list[FillListing]:
    """The listings Fill may use, the week's shortlist first."""
    return review.fill_listings(app_state.workspace(request), q, now=datetime.now(UTC))


@router.get("/options/{pin}", responses=refusals({404: "No such pin"}))
def pin_options(request: Request, pin: str) -> PinOptionsView:
    """The pin's listing's mockups, colours and variants, for Change image and the wording."""
    workspace = app_state.workspace(request)
    found = review.options(workspace, pin)
    listing = found.listing
    monthly = read_pinterest(workspace).model.scenes.monthly_budget
    budget = scene_budget(workspace, monthly, now=datetime.now(UTC))
    return PinOptionsView(
        mockups=[
            MockupOption(
                path=path,
                url=f"/api/pinterest/listings/{quote(listing)}/mockup?path={quote(path)}",
            )
            for path in found.mockups
        ],
        colours=list(found.colours),
        artwork=found.artwork,
        variants=list(found.variants),
        boards=list(found.boards),
        scenes_left=budget.left,
        scenes_renew=budget.resets_on,
    )


@router.get(
    "/listings/{listing}/mockup", responses=refusals({404: "Not one of the listing's mockups"})
)
def listing_mockup(request: Request, listing: str, path: str) -> Response:
    """A thumbnail of one of the listing's gallery images."""
    workspace = app_state.workspace(request)
    return thumbnail_response(
        review.mockup_file(workspace, listing, path),
        if_none_match=request.headers.get("if-none-match"),
        cache_dir=workspace.cache("thumbnails"),
    )


@router.get("/listings/{listing}/thumbnail", responses=refusals({404: "No gallery image"}))
def listing_thumbnail(request: Request, listing: str) -> Response:
    """A thumbnail of the listing's first gallery image."""
    workspace = app_state.workspace(request)
    return thumbnail_response(
        review.first_image(workspace, listing),
        if_none_match=request.headers.get("if-none-match"),
        cache_dir=workspace.cache("thumbnails"),
    )


@router.post("/weeks/{week}/retry", responses=refusals({404: "No such pin week"}))
def retry_week(request: Request, week: date) -> PinWeekView:
    """The posting-needs-you banner's Try again: the turn goes again on the job's next run."""
    return _view_week(request, posting.retry_week(app_state.workspace(request), week))


@router.post("/pins/{pin}/retry", responses=_PIN)
def retry_pin(request: Request, pin: str) -> ReviewPin:
    """Try again on a pin that didn't post: approved again, for the next post turn."""
    return _view_pin(posting.retry_pin(app_state.workspace(request), pin), _titles(request))


class WeekClicksView(ApiModel):
    start: date
    """The week's Monday."""
    app_made: int
    scenes: int
    videos: int


class TopPin(ApiModel):
    id: str
    week_id: date
    title: str
    pattern: Pattern
    clicks: int
    """Outbound clicks in the range."""
    image_url: str | None
    """Its image, or a slideshow's cover."""


class PinStatsView(ApiModel):
    read: bool
    """Any read-back has recorded stats: before the first, the tab says they're coming."""
    pins: int
    """Pins posted in the range."""
    impressions: int
    outbound_clicks: int
    saves: int
    weeks: list[WeekClicksView]
    """Outbound clicks by pin type, one entry per week from ``from``'s Monday to ``to``'s."""
    top: list[TopPin]


@router.get("/stats")
def pin_stats(
    request: Request,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
) -> PinStatsView:
    """Pin stats for whole weeks, from the read-backs' weekly snapshots."""
    store = PinterestStore(app_state.workspace(request))
    found = stats.pin_stats(store.pins_with(PINNED), min(start, end), max(start, end))
    top = []
    for pin, clicks in found.top:
        view = _view_pin(pin, {})  # for its image URLs only: no titles needed
        image = view.cover_url or view.media_url
        top.append(
            TopPin(
                id=pin.id,
                week_id=pin.week_id,
                title=pin.title,
                pattern=pin.pattern,
                clicks=clicks,
                image_url=image,
            )
        )
    return PinStatsView(
        read=found.read,
        pins=found.pins,
        impressions=found.impressions,
        outbound_clicks=found.outbound_clicks,
        saves=found.saves,
        weeks=[WeekClicksView(start=w.start, **w.clicks) for w in found.weeks],
        top=top,
    )
