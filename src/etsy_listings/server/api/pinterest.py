"""``/api/pinterest``: ``pinterest.yaml``'s settings and occasions, each occasion's matching
listings, and Suggest sections and keywords (technical design, *Review*). Writes take the
``If-Match`` revision a read gave (``absent`` while there is no file)."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import ConfigDict, Field

from etsy_listings.core.application.pinterest import config, suggest
from etsy_listings.core.application.refusals import (
    DocumentRevisionConflictError,
    InvalidDocumentEditError,
)
from etsy_listings.core.application.yaml_documents import DocumentView
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.pinterest import (
    AgentSettings,
    BalanceSettings,
    MixSettings,
    Occasion,
    PinterestSettings,
    PostingSettings,
    ScenesSettings,
    ScheduleSettings,
    Shares,
)
from etsy_listings.core.config.pinterest import Rule as OccasionRule
from etsy_listings.core.pinterest.adjust import AutoValues, mix_slots, read_auto
from etsy_listings.core.pinterest.occasions import ListingText, matches, next_occurrence
from etsy_listings.core.pinterest.scenes import scene_budget
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import (
    SAVE_REFUSALS,
    Refusal,
    refusals,
    save_refused,
)
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/pinterest", tags=["pinterest"])


class SceneUseView(ApiModel):
    """The month's Kittl AI scenes, for the Settings meter and Change image."""

    month: str
    """``2026-12``."""
    used: int
    left: int
    """After the remakes on their way."""
    renews: date
    """The 1st of next month."""


class AutomaticView(ApiModel):
    """Auto-adjust's values after the latest read-back, with why (interactions, *Settings*):
    shown while its switch is on, used by the next week's build."""

    at: datetime
    shares: Shares
    balance_reason: str
    scenes_per_week: int
    """The mix as slots of the current pins per week."""
    videos_per_week: int
    mix_reason: str


class PinterestSettingsResponse(ApiModel):
    revision: str
    """Send it back as ``If-Match`` with the next write."""
    schedule: ScheduleSettings
    balance: BalanceSettings
    mix: MixSettings
    scenes: ScenesSettings
    agent: AgentSettings
    posting: PostingSettings
    logo: str
    scene_use: SceneUseView
    automatic: AutomaticView | None
    """``None`` until the first read-back."""


class PinterestSettingsChanges(ApiModel):
    model_config = ConfigDict(extra="forbid")

    schedule: dict[str, Any] | None = None
    """The keys to change; each replaces its value whole."""
    balance: dict[str, Any] | None = None
    mix: dict[str, Any] | None = None
    scenes: dict[str, Any] | None = None
    agent: dict[str, Any] | None = None
    posting: dict[str, Any] | None = None
    logo: str | None = None


_SETTINGS_PATHS = {name: name for name in (*config.SECTIONS, config.LOGO)}


def _settings(request: Request, view: DocumentView[PinterestSettings]) -> PinterestSettingsResponse:
    model = view.model
    workspace = app_state.workspace(request)
    use = scene_budget(workspace, model.scenes.monthly_budget, now=datetime.now(UTC))
    return PinterestSettingsResponse(
        revision=view.revision,
        schedule=model.schedule,
        balance=model.balance,
        mix=model.mix,
        scenes=model.scenes,
        agent=model.agent,
        posting=model.posting,
        logo=model.logo,
        scene_use=SceneUseView(month=use.month, used=use.used, left=use.left, renews=use.resets_on),
        automatic=_automatic(read_auto(workspace), model.schedule.pins_per_week),
    )


def _automatic(auto: AutoValues | None, per_week: int) -> AutomaticView | None:
    if auto is None:
        return None
    scenes, videos = mix_slots(auto.mix, per_week)
    return AutomaticView(
        at=auto.at,
        shares=auto.shares,
        balance_reason=auto.balance_reason,
        scenes_per_week=scenes,
        videos_per_week=videos,
        mix_reason=auto.mix_reason,
    )


def _read(request: Request) -> DocumentView[PinterestSettings]:
    try:
        return config.read_pinterest(app_state.workspace(request))
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


@router.get("/settings")
def read_settings(request: Request) -> PinterestSettingsResponse:
    return _settings(request, _read(request))


@router.patch("/settings", response_model=PinterestSettingsResponse, responses=SAVE_REFUSALS)
def edit_settings(
    request: Request, body: PinterestSettingsChanges, if_match: Annotated[str, Header()]
) -> PinterestSettingsResponse | JSONResponse:
    """The first save writes every default and the seeded occasions out, with the design
    agent's T3 project, provider, model and options as the pin weeks' agent."""
    try:
        view = config.edit_pinterest_settings(
            app_state.workspace(request),
            expected_revision=if_match,
            changes=body.model_dump(exclude_unset=True),
        )
    except (DocumentRevisionConflictError, InvalidDocumentEditError) as exc:
        return save_refused(exc, _SETTINGS_PATHS)
    return _settings(request, view)


class OccasionRow(ApiModel):
    """One row of This Year: the occasion and its next occurrence from today."""

    occasion: Occasion
    start: date
    """The active window's first day."""
    first: date
    """The occasion's first day; a whole month's 1st."""
    day: date
    """The occasion's day, which ends the window; a whole month's last day."""
    active: bool
    """Today is inside the active window."""
    matches: int
    """Listings the occasion matches, after Never."""


class OccasionsResponse(ApiModel):
    revision: str
    """Send it back as ``If-Match`` with the next write."""
    occasions: list[OccasionRow]
    """By the next occurrence's day, soonest first."""
    sections: list[str]
    """The shop sections the listings file under, for the form's chips."""


class OccasionBody(ApiModel):
    """An occasion as the form saves it; its id is the path's."""

    model_config = ConfigDict(extra="forbid")

    name: str
    rule: OccasionRule
    lead_days: int
    sections: list[str] = Field(default_factory=list)
    keywords: list[str] = Field(default_factory=list)
    always: list[str] = Field(default_factory=list)
    never: list[str] = Field(default_factory=list)


class NeveredListing(ApiModel):
    name: str
    title: str
    thumbnail_url: str
    """The listing's first gallery image; not found when it has none."""


class MatchedListing(NeveredListing):
    reason: str
    """``Always``, ``Section <name>`` or ``Keyword <keyword>``."""


class OccasionListings(ApiModel):
    matches: list[MatchedListing]
    never: list[NeveredListing]
    """Listings kept out by hand, which the matched dialog lists last, struck through."""


_OCCASION_PATHS: dict[str, str] = {}
"""A refused occasion field keeps its own name (``rule.day``)."""


def _today() -> date:
    """The PC's date: occasions are days in the seller's calendar."""
    return datetime.now(UTC).astimezone().date()


def _row(occasion: Occasion, listings: list[ListingText], today: date) -> OccasionRow:
    found = next_occurrence(occasion, today)
    return OccasionRow(
        occasion=occasion,
        start=found.start,
        first=found.first,
        day=found.day,
        active=found.start <= today <= found.day,
        matches=len(matches(occasion, listings)),
    )


def _occasions(request: Request, view: DocumentView[PinterestSettings]) -> OccasionsResponse:
    listings = config.shop_listings(app_state.workspace(request))
    today = _today()
    rows = sorted((_row(o, listings, today) for o in view.model.occasions), key=lambda r: r.day)
    return OccasionsResponse(
        revision=view.revision, occasions=rows, sections=config.shop_sections(listings)
    )


def _occasion(request: Request, occasion_id: str) -> Occasion:
    occasion = _read(request).model.occasion(occasion_id)
    if occasion is None:
        raise config.OccasionMissingError(occasion_id)
    return occasion


_NOT_FOUND = refusals({404: "No occasion with that id"})


@router.get("/occasions")
def list_occasions(request: Request) -> OccasionsResponse:
    """This Year: every occasion with its next occurrence and match count."""
    return _occasions(request, _read(request))


@router.get("/occasions/{occasion_id}", responses=_NOT_FOUND)
def read_occasion(request: Request, occasion_id: str) -> OccasionRow:
    listings = config.shop_listings(app_state.workspace(request))
    return _row(_occasion(request, occasion_id), listings, _today())


@router.put("/occasions/{occasion_id}", response_model=OccasionsResponse, responses=SAVE_REFUSALS)
def put_occasion(
    request: Request,
    occasion_id: str,
    body: OccasionBody,
    if_match: Annotated[str, Header()],
) -> OccasionsResponse | JSONResponse:
    """Saves the occasion in its place, or adds it last. The first save writes the seeded
    occasions out with it."""
    workspace = app_state.workspace(request)
    try:
        occasion = config.occasion_from(occasion_id, body.model_dump())
        view = config.put_occasion(workspace, expected_revision=if_match, occasion=occasion)
    except (DocumentRevisionConflictError, InvalidDocumentEditError) as exc:
        return save_refused(exc, _OCCASION_PATHS)
    return _occasions(request, view)


@router.delete(
    "/occasions/{occasion_id}",
    response_model=OccasionsResponse,
    responses={**SAVE_REFUSALS, **_NOT_FOUND},
)
def delete_occasion(
    request: Request, occasion_id: str, if_match: Annotated[str, Header()]
) -> OccasionsResponse | JSONResponse:
    workspace = app_state.workspace(request)
    try:
        view = config.delete_occasion(
            workspace, expected_revision=if_match, occasion_id=occasion_id
        )
    except (DocumentRevisionConflictError, InvalidDocumentEditError) as exc:
        return save_refused(exc, _OCCASION_PATHS)
    return _occasions(request, view)


@router.get("/occasions/{occasion_id}/listings", responses=_NOT_FOUND)
def occasion_listings(request: Request, occasion_id: str) -> OccasionListings:
    """The occasion's matches, by the same rule as its count and the shortlist."""
    occasion = _occasion(request, occasion_id)
    listings = config.shop_listings(app_state.workspace(request))
    return OccasionListings(
        matches=[
            MatchedListing(
                name=m.listing.name,
                title=m.listing.title,
                thumbnail_url=_thumbnail(m.listing.name),
                reason=m.reason,
            )
            for m in matches(occasion, listings)
        ],
        never=[
            NeveredListing(
                name=listing.name, title=listing.title, thumbnail_url=_thumbnail(listing.name)
            )
            for listing in listings
            if listing.name in occasion.never
        ],
    )


def _thumbnail(listing: str) -> str:
    # Resolved when the dialog asks for it, so listing every match reads no listing files.
    return f"/api/pinterest/listings/{quote(listing)}/thumbnail"


class SuggestRequest(ApiModel):
    name: str = Field(min_length=1)
    """The occasion's name as the form has it."""


class SuggestResponse(ApiModel):
    sections: list[str]
    """Only the shop's own sections."""
    keywords: list[str]


@router.post(
    "/occasions/suggest",
    response_model=SuggestResponse,
    responses={502: {"model": Refusal, "description": "The T3 turn failed or answered nonsense"}},
)
def suggest_sections_and_keywords(
    request: Request, body: SuggestRequest
) -> SuggestResponse | JSONResponse:
    """Asks AI, in one waited T3 turn, for the occasion's sections and keywords; nothing is
    saved until the form is."""
    client = T3Client(app_state.services(request).clients.cli_host)
    try:
        found = suggest.suggest(app_state.workspace(request), client, body.name)
    except suggest.SuggestFailedError as exc:
        return JSONResponse(status_code=502, content=Refusal(detail=str(exc)).model_dump())
    return SuggestResponse(sections=list(found.sections), keywords=list(found.keywords))
