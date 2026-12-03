from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import JSONResponse

from etsy_listings.core.ai.discovery import ModelCatalogs, ModelDiscovery
from etsy_listings.core.application import (
    buyer_messages,
    settings_save,
    template_position_impact,
    workspace_settings,
)
from etsy_listings.core.application.refusals import (
    InvalidSettingsEditError,
    SettingsRevisionConflictError,
)
from etsy_listings.core.clients.etsy.listings import CUSTOM_PROCESSING_DAYS
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.settings import PROVIDER_NAMES, AiProviderSettings, SettingsProblem
from etsy_listings.core.workspace.common_copy import CommonCopyError
from etsy_listings.core.workspace.revisions import RevisionConflictError
from etsy_listings.server.api import app_state
from etsy_listings.server.api.schemas import (
    BuyerMessageSave,
    BuyerMessagesResponse,
    BuyerMessageTemplateBody,
    ListingOutsideBody,
    ProcessingTime,
    SettingsSaveRefusal,
    TemplatePositionImpactRequest,
    TemplatePositionImpactResponse,
    WorkspaceSettingsPatch,
    WorkspaceSettingsResponse,
)

router = APIRouter(prefix="/api/admin/settings", tags=["admin"])


@router.get("/models")
def model_catalogs(request: Request, *, refresh: bool = False) -> ModelCatalogs:
    discovery: ModelDiscovery = request.app.state.model_discovery
    return discovery.read(refresh=refresh)


def _response(view: workspace_settings.SettingsView, currency: str) -> WorkspaceSettingsResponse:
    """Every section the Admin page edits, defaults included."""
    return WorkspaceSettingsResponse(
        revision=view.revision,
        template_positions=view.settings.template_positions,
        concurrency=view.settings.batch_ai.concurrency,
        weights=view.settings.market_seo.weights.model_dump(),
        default_weights=workspace_settings.default_weights(),
        providers=list(view.settings.ai.providers)
        + [
            AiProviderSettings(name=name, enabled=False)
            for name in PROVIDER_NAMES
            if name not in {p.name for p in view.settings.ai.providers}
        ],
        step_limit_minutes=view.settings.ai.step_limit_minutes,
        run_limit_minutes=view.settings.ai.run_limit_minutes,
        backup=view.settings.backup,
        custom_designs=view.settings.custom_designs,
        custom_processing=ProcessingTime(
            min_days=CUSTOM_PROCESSING_DAYS[0], max_days=CUSTOM_PROCESSING_DAYS[1]
        ),
        shop_currency=currency,
    )


@router.get("")
def read_settings(request: Request) -> WorkspaceSettingsResponse:
    try:
        workspace = request.app.state.workspace
        return _response(
            workspace_settings.read_settings(workspace), workspace.defaults.etsy.currency
        )
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


@router.patch(
    "",
    response_model=WorkspaceSettingsResponse,
    responses={
        412: {
            "model": SettingsSaveRefusal,
            "description": "settings.yaml changed since `revision`",
        },
        422: {"model": SettingsSaveRefusal, "description": "An edit it refuses"},
    },
)
def edit_settings(
    request: Request, body: WorkspaceSettingsPatch, background: BackgroundTasks
) -> WorkspaceSettingsResponse | JSONResponse:
    """Save ``changes`` against ``revision``. Coverage jobs the save queues
    run after the response."""
    keys = {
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
    }
    changes = {
        keys[key]: value for key, value in body.changes.model_dump(exclude_unset=True).items()
    }
    coordinators = settings_save.SettingsCoordinators(
        ai_queue=request.app.state.ai.queue,
        backups=app_state.backups(request),
        coverage=app_state.after_response(request, background),
    )
    try:
        view = settings_save.save_settings(
            request.app.state.workspace,
            expected_revision=body.revision,
            changes=changes,
            coordinators=coordinators,
        )
    except SettingsRevisionConflictError as exc:
        return JSONResponse(
            status_code=412,
            content=SettingsSaveRefusal(kind="stale", message=str(exc)).model_dump(),
        )
    except InvalidSettingsEditError as exc:
        return _invalid(exc)
    return _response(view, request.app.state.workspace.defaults.etsy.currency)


@router.post(
    "/template-positions/impact",
    response_model=TemplatePositionImpactResponse,
    responses={422: {"model": SettingsSaveRefusal}},
)
def template_positions_impact(
    request: Request, body: TemplatePositionImpactRequest
) -> TemplatePositionImpactResponse | JSONResponse:
    """A read for Settings' confirmation: who the
    candidate limits would block, and which Marigold templates would need
    model inference to cover them."""
    try:
        limits = template_position_impact.candidate_limits(body.limits)
    except InvalidSettingsEditError as exc:
        return _invalid(exc)
    impact = template_position_impact.template_position_impact(request.app.state.workspace, limits)
    if isinstance(impact, SettingsProblem):
        return JSONResponse(
            status_code=422,
            content=SettingsSaveRefusal(kind="invalid", message=impact.message).model_dump(),
        )
    return TemplatePositionImpactResponse(
        outside=[
            ListingOutsideBody(listing=row.listing, positions=list(row.positions))
            for row in impact.outside
        ],
        templates_needing_inference=list(impact.templates_needing_inference),
    )


@router.get("/buyer-messages")
def read_buyer_messages(request: Request) -> BuyerMessagesResponse:
    workspace = request.app.state.workspace
    try:
        settings = workspace_settings.read_settings(workspace).settings.custom_designs
    except ConfigLoadError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return BuyerMessagesResponse(
        placeholders=sorted(f"{{{name}}}" for name in buyer_messages.PLACEHOLDERS),
        templates=[
            _template(t) for t in buyer_messages.buyer_message_templates(workspace, settings)
        ],
    )


@router.put(
    "/buyer-messages/{kind}",
    response_model=BuyerMessageTemplateBody,
    responses={
        412: {"model": SettingsSaveRefusal, "description": "The file changed since `revision`"},
        422: {"model": SettingsSaveRefusal, "description": "A text it refuses"},
    },
)
def save_buyer_message(
    request: Request, kind: BuyerMessageKind, body: BuyerMessageSave
) -> BuyerMessageTemplateBody | JSONResponse:
    """The template's text, through ``common-copy/``; its front matter is kept."""
    workspace = request.app.state.workspace
    try:
        settings = workspace_settings.read_settings(workspace).settings.custom_designs
        saved = buyer_messages.save_buyer_message(
            workspace, kind, body=body.body, expected_revision=body.revision, settings=settings
        )
    except RevisionConflictError as exc:
        refusal = SettingsSaveRefusal(kind="stale", message=str(exc))
        return JSONResponse(status_code=412, content=refusal.model_dump())
    except (buyer_messages.BuyerMessageError, CommonCopyError, ConfigLoadError) as exc:
        return _invalid(InvalidSettingsEditError({"body": str(exc)}))
    return _template(saved)


def _template(template: buyer_messages.BuyerMessageTemplate) -> BuyerMessageTemplateBody:
    document = template.document
    return BuyerMessageTemplateBody(
        kind=template.kind,
        ref=template.ref,
        revision=template.revision,
        title=None if document is None else document.title,
        summary=None if document is None else document.summary,
        body=None if document is None else document.body,
        problem=template.problem,
    )


def _invalid(exc: InvalidSettingsEditError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content=SettingsSaveRefusal(
            kind="invalid", message=str(exc), field_errors=exc.field_errors
        ).model_dump(),
    )
