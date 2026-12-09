from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request
from fastapi.responses import JSONResponse

from etsy_listings.core.ai.discovery import ModelCatalogs
from etsy_listings.core.application import (
    settings_save,
    template_position_impact,
    workspace_settings,
)
from etsy_listings.core.application.orders import provider_balances, t3_project
from etsy_listings.core.application.refusals import (
    DocumentRevisionConflictError,
    InvalidDocumentEditError,
)
from etsy_listings.core.application.yaml_documents import DocumentView
from etsy_listings.core.clients.etsy.listings import CUSTOM_PROCESSING_DAYS
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.settings import (
    PROVIDER_NAMES,
    AiProviderSettings,
    Settings,
    SettingsProblem,
)
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import SAVE_REFUSALS, SaveRefusal, save_refused
from etsy_listings.server.api.schemas import (
    KittlBalance,
    ListingOutsideBody,
    ProcessingTime,
    ProviderBalances,
    T3ProjectGap,
    T3ProjectStatus,
    TemplatePositionImpactRequest,
    TemplatePositionImpactResponse,
    WorkspaceSettingsChanges,
    WorkspaceSettingsResponse,
    from_object,
)

router = APIRouter(prefix="/api/admin/settings", tags=["admin"])


@router.get("/models")
def model_catalogs(request: Request, *, refresh: bool = False) -> ModelCatalogs:
    discovery = app_state.services(request).model_discovery
    return discovery.read(refresh=refresh)


def _response(view: DocumentView[Settings]) -> WorkspaceSettingsResponse:
    """Every section the Admin page edits, defaults included."""
    return WorkspaceSettingsResponse(
        revision=view.revision,
        template_positions=view.model.template_positions,
        concurrency=view.model.batch_ai.concurrency,
        weights=view.model.market_seo.weights.model_dump(),
        default_weights=workspace_settings.default_weights(),
        providers=list(view.model.ai.providers)
        + [
            AiProviderSettings(name=name, enabled=False)
            for name in PROVIDER_NAMES
            if name not in {p.name for p in view.model.ai.providers}
        ],
        step_limit_minutes=view.model.ai.step_limit_minutes,
        run_limit_minutes=view.model.ai.run_limit_minutes,
        backup=view.model.backup,
        custom_designs=view.model.custom_designs,
        follow_ups=view.model.follow_ups,
        notifications=view.model.notifications,
        custom_processing=ProcessingTime(
            min_days=CUSTOM_PROCESSING_DAYS[0], max_days=CUSTOM_PROCESSING_DAYS[1]
        ),
    )


@router.get("")
def read_settings(request: Request) -> WorkspaceSettingsResponse:
    try:
        return _response(workspace_settings.read_settings(app_state.services(request).workspace))
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


_PATHS = {
    "concurrency": workspace_settings.CONCURRENCY,
    "weights": workspace_settings.WEIGHTS,
    "providers": workspace_settings.PROVIDERS,
    "step_limit_minutes": workspace_settings.STEP_LIMIT,
    "run_limit_minutes": workspace_settings.RUN_LIMIT,
    "template_positions": workspace_settings.TEMPLATE_POSITIONS,
    "backup_destinations": workspace_settings.BACKUP_DESTINATIONS,
    "backup_interval_hours": workspace_settings.BACKUP_INTERVAL,
    "backup_retention": workspace_settings.BACKUP_RETENTION,
    "custom_designs": workspace_settings.CUSTOM_DESIGNS,
    "follow_ups": workspace_settings.FOLLOW_UPS,
    "notifications": workspace_settings.NOTIFICATIONS,
}
"""Each patch field to the settings.yaml key it writes."""


@router.patch("", response_model=WorkspaceSettingsResponse, responses=SAVE_REFUSALS)
def edit_settings(
    request: Request,
    body: WorkspaceSettingsChanges,
    if_match: Annotated[str, Header()],
    background: BackgroundTasks,
) -> WorkspaceSettingsResponse | JSONResponse:
    """Merge the fields sent into settings.yaml against the ``If-Match`` revision (``absent``
    while there is no file). Coverage jobs the save queues run after the response."""
    changes = {_PATHS[key]: value for key, value in body.model_dump(exclude_unset=True).items()}
    coordinators = settings_save.SettingsCoordinators(
        ai_queue=app_state.services(request).ai.queue,
        backups=app_state.services(request).backups,
        coverage=app_state.after_response(request, background),
    )
    try:
        view = settings_save.save_settings(
            app_state.services(request).workspace,
            expected_revision=if_match,
            changes=changes,
            coordinators=coordinators,
        )
    except (DocumentRevisionConflictError, InvalidDocumentEditError) as exc:
        return save_refused(exc, _PATHS)
    return _response(view)


@router.post(
    "/template-positions/impact",
    response_model=TemplatePositionImpactResponse,
    responses={422: SAVE_REFUSALS[422]},
)
def template_positions_impact(
    request: Request, body: TemplatePositionImpactRequest
) -> TemplatePositionImpactResponse | JSONResponse:
    """A read for Settings' confirmation: who the
    candidate limits would block, and which Marigold templates would need
    model inference to cover them."""
    try:
        limits = template_position_impact.candidate_limits(body.limits)
    except InvalidDocumentEditError as exc:
        return save_refused(exc, {})
    impact = template_position_impact.template_position_impact(
        app_state.services(request).workspace, limits
    )
    if isinstance(impact, SettingsProblem):
        return JSONResponse(
            status_code=422,
            content=SaveRefusal(kind="invalid", message=impact.message).model_dump(),
        )
    return TemplatePositionImpactResponse(
        outside=[
            ListingOutsideBody(listing=row.listing, positions=list(row.positions))
            for row in impact.outside
        ],
        templates_needing_inference=list(impact.templates_needing_inference),
    )


def _status(request: Request, *, write: bool) -> T3ProjectStatus:
    workspace = app_state.workspace(request)
    root = workspace.root
    try:
        project = workspace.capture_settings().custom_designs.design_runs.t3_project
    except ConfigLoadError:
        project = None
    host = t3_project.agent_host(
        app_state.services(request).clients.cli_host,
        project=project,
        title=workspace.defaults.etsy.shop_name or root.name,
    )
    state = t3_project.set_up(root, host) if write else t3_project.check(root, host)
    return T3ProjectStatus(
        root=str(state.root),
        project=project,
        title=workspace.defaults.etsy.shop_name or root.name,
        ready=state.ready,
        gaps=[from_object(T3ProjectGap, g) for g in state.gaps],
    )


@router.get("/t3-project")
def t3_project_status(request: Request) -> T3ProjectStatus:
    """Whether T3 Code has a project for the workspace, and whether it lets design runs find
    the skill and the ``t3`` command. Each run's brief names the repo and this app."""
    return _status(request, write=False)


@router.post("/t3-project/set-up")
def set_up_t3_project(request: Request) -> T3ProjectStatus:
    """Write what the T3 project lacks and can be written: the project itself (``t3 project
    add`` with the shop's name), the skill link, the design runs note in
    ``AGENTS.md`` (imported by ``CLAUDE.md``), and ``.claude/settings.json``'s ``PATH``, with
    no checkout's ``etsy-listings`` or server address pinned. Answers what is still missing."""
    return _status(request, write=True)


@router.get("/provider-balances")
def read_provider_balances(request: Request) -> ProviderBalances:
    """Kittl's and Kie's balances as the newest design run recorded them; the app can't read
    Kittl itself."""
    workspace = app_state.workspace(request)
    seen = provider_balances.last_seen(workspace)
    key_set = provider_balances.kie_key_set(workspace)
    if seen is None:
        return ProviderBalances(kie_key_set=key_set)
    kittl = seen.kittl
    return ProviderBalances(
        seen_at=seen.seen_at,
        kittl=None
        if kittl is None
        else KittlBalance(remaining=kittl.remaining, expires=kittl.expires),
        kie_credits=None if seen.kie is None else seen.kie.credits,
        kie_key_set=key_set,
    )
