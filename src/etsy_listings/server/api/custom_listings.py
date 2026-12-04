"""The Customisation tab's own routes: the style reference upload and file, and the models
a proof may name with their prices (customizable designs plan, PR 18). The rest of the
``custom:`` block saves through the listing document API like any other field."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from etsy_listings.core.application.style_references import (
    reference_file,
    save_style_reference,
    style_reference_file,
)
from etsy_listings.core.config.custom_listing import PROOF_MODEL_COSTS, PROOF_MODELS
from etsy_listings.server.api.listings import Target, target
from etsy_listings.server.api.media_files import serve_file
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(tags=["custom-listings"])


class ProofModel(BaseModel):
    id: str
    cost: Decimal | None
    """US dollars per generation; ``None`` for a model the app has no price for."""


class StyleReferenceSaved(BaseModel):
    ref: str
    """What ``custom.style_reference`` takes: the file beside ``listing.yaml``."""


@router.get("/api/proof-models", response_model=list[ProofModel])
def proof_models() -> list[ProofModel]:
    """Every model a proof row may name, in the app's order, for the cost per order."""
    return [ProofModel(id=model, cost=PROOF_MODEL_COSTS.get(model)) for model in PROOF_MODELS]


@router.put(
    "/api/listings/{name}/style-reference",
    response_model=StyleReferenceSaved,
    responses=refusals({404: "No such listing", 422: "Not a PNG or JPEG"}),
)
async def upload_style_reference(
    target: Annotated[Target, Depends(target)], file: UploadFile
) -> StyleReferenceSaved:
    """**Replace** or the drop zone: the file lands beside ``listing.yaml``, replacing the
    last upload. The editor then saves the answered ref into ``custom.style_reference``."""
    payload = await file.read()
    return StyleReferenceSaved(ref=save_style_reference(target.workspace, target.name, payload))


@router.get(
    "/api/listings/{name}/style-reference",
    responses=refusals({404: "No such listing, or it has no style reference"}),
)
def get_style_reference(
    target: Annotated[Target, Depends(target)], ref: str | None = None
) -> FileResponse:
    """The image ``ref`` names, else the one ``custom.style_reference`` names, wherever in the
    workspace it is. The editor passes the ref an upload answered, since it shows the image
    before its autosave writes that ref into ``listing.yaml``."""
    if ref is not None:
        found = reference_file(target.workspace, target.name, ref)
    else:
        try:
            custom = target.workspace.load_listing(target.name).custom
        except (OSError, ValueError):
            custom = None
        found = style_reference_file(target.workspace, target.name, custom)
    if found is None:
        raise HTTPException(status_code=404, detail=f"{target.name} has no style reference")
    return serve_file(found)
