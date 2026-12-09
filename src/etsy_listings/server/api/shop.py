"""The Admin page's Shop tab over HTTP: ``/api/admin/shop``."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from etsy_listings.core.application import shop_settings
from etsy_listings.core.application.refusals import (
    DocumentRevisionConflictError,
    InvalidDocumentEditError,
)
from etsy_listings.core.application.yaml_documents import DocumentView
from etsy_listings.core.config.currencies import OFFERED_CURRENCIES
from etsy_listings.core.config.defaults import Defaults
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import SAVE_REFUSALS, save_refused
from etsy_listings.server.api.schemas import (
    CurrencyOption,
    ShopPatchRequest,
    ShopSettingsResponse,
)

router = APIRouter(prefix="/api/admin/shop", tags=["admin"])

_CHANGE_KEYS = {
    "currency": "etsy.currency",
    "preferred_print_provider": "printify.preferred_print_provider",
}
"""Request field to shop.yaml key; every other field is a listing default."""


def _response(view: DocumentView[Defaults]) -> ShopSettingsResponse:
    etsy = view.model.etsy
    return ShopSettingsResponse(
        revision=view.revision,
        currency=etsy.currency,
        supported_currencies=[
            CurrencyOption(code=code, name=name) for code, name in OFFERED_CURRENCIES.items()
        ],
        listing_defaults=etsy.listing_defaults,
        preferred_print_provider=view.model.printify.preferred_print_provider,
    )


@router.get("", response_model=ShopSettingsResponse)
def read_shop(request: Request) -> ShopSettingsResponse:
    try:
        return _response(shop_settings.read_shop(app_state.workspace(request)))
    except ConfigLoadError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.patch("", response_model=ShopSettingsResponse, responses=SAVE_REFUSALS)
def edit_shop(request: Request, body: ShopPatchRequest) -> ShopSettingsResponse | JSONResponse:
    sent = body.changes.model_dump(exclude_unset=True)
    changes = {
        _CHANGE_KEYS.get(field, f"etsy.listing_defaults.{field}"): value
        for field, value in sent.items()
    }
    try:
        view = shop_settings.edit_shop(
            app_state.workspace(request), expected_revision=body.revision, changes=changes
        )
    except (DocumentRevisionConflictError, InvalidDocumentEditError) as exc:
        return save_refused(exc)
    return _response(view)


@router.get("/connections", response_model=shop_settings.ShopConnections)
def read_connections(request: Request) -> shop_settings.ShopConnections:
    workspace = app_state.workspace(request)
    clients = app_state.services(request).clients
    return shop_settings.shop_connections(
        workspace,
        etsy=clients.etsy_shop(workspace.root),
        printify=clients.printify(workspace),
    )


@router.get("/lookups", response_model=shop_settings.ShopLookups)
def read_lookups(request: Request) -> shop_settings.ShopLookups:
    """Fresh on every call: the page asks again when its window regains
    focus or the seller retries (ADR-0033 forbids a disk cache for Etsy's)."""
    workspace = app_state.workspace(request)
    clients = app_state.services(request).clients
    return shop_settings.shop_lookups(
        workspace,
        etsy=clients.etsy_listing(workspace.root),
        catalog=clients.catalog(workspace),
    )
