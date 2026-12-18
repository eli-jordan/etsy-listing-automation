"""The shop's graphic components: the library, each component, its usages, and deleting one in
use (technical design, *API*; spec, *Graphic components*)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Request, Response

from etsy_listings.core.config.layers import GraphicComponent, Layer, LayerFile
from etsy_listings.core.layers import components
from etsy_listings.core.layers.files import GalleryImage, LayerSave
from etsy_listings.core.layers.versioned import Versioned
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/graphic-components", tags=["graphic-components"])

_MISSING = {404: "No such graphic component"}
_STALE = {412: "The file changed since `version`; nothing was written"}


class ComponentBody(ApiModel):
    component: GraphicComponent
    version: str
    """The file's content hash: what the next save names."""


class ComponentSummaryBody(ComponentBody):
    variable_count: int
    usage_count: int
    """Images with a copy of it, each counted once."""


class ComponentSave(ApiModel):
    component: GraphicComponent
    """Its ``id`` must be the one in the path: an id never changes."""
    version: str


class ComponentUsage(ApiModel):
    listing: str
    entry: str
    """The gallery entry's id."""


class RewrittenLayerFile(ApiModel):
    listing: str
    entry: str
    layers: list[Layer]
    """The file with every copy of the component detached (``ops.deleteComponent``)."""
    version: str
    """The version of the file the client rewrote."""


class ComponentDelete(ApiModel):
    files: list[RewrittenLayerFile]
    """Every image that uses the component, rewritten; empty for an unused one."""


def _workspace(request: Request) -> Workspace:
    return app_state.workspace(request)


def _body(read: Versioned[GraphicComponent]) -> ComponentBody:
    return ComponentBody(component=read.value, version=read.version)


@router.get("")
def list_graphic_components(
    request: Request, *, include_usage: Annotated[bool, Query()] = True
) -> list[ComponentSummaryBody]:
    """Every readable component. ``include_usage=false`` skips counting the images using
    each one, and reports every ``usage_count`` as 0."""
    return [
        ComponentSummaryBody(
            component=summary.component,
            version=summary.version,
            variable_count=len(summary.component.variables),
            usage_count=summary.usage_count,
        )
        for summary in components.list_components(_workspace(request), include_usage=include_usage)
    ]


@router.post("", status_code=201)
def create_graphic_component(request: Request) -> ComponentBody:
    """An empty 800 x 600 ``New component N``."""
    return _body(components.create_component(_workspace(request)))


@router.get("/{component_id}", responses=refusals(_MISSING | {422: "The file can't be read"}))
def get_graphic_component(request: Request, component_id: str) -> ComponentBody:
    return _body(components.read_component(_workspace(request), component_id))


@router.put(
    "/{component_id}",
    responses=refusals(_MISSING | _STALE | {422: "A component the schema refuses"}),
)
def put_graphic_component(
    request: Request, component_id: str, body: ComponentSave
) -> ComponentBody:
    if body.component.id != component_id:
        body = body.model_copy(
            update={"component": body.component.model_copy(update={"id": component_id})}
        )
    saved = components.save_component(_workspace(request), body.component, version=body.version)
    return _body(saved)


@router.get("/{component_id}/usages")
def graphic_component_usages(request: Request, component_id: str) -> list[ComponentUsage]:
    return [
        ComponentUsage(listing=image.listing, entry=image.entry)
        for image in components.usages(_workspace(request), component_id)
    ]


@router.post(
    "/{component_id}/delete",
    status_code=204,
    responses=refusals(
        _MISSING
        | {
            409: "Another image uses the component now; nothing was written",
            412: "A layer file changed since the client read it; nothing was written",
            422: "A rewritten file still uses the component, an image that may use it can't be "
            "read, or the schema refuses a layer; nothing was written",
        }
    ),
)
def delete_graphic_component(
    request: Request, component_id: str, body: ComponentDelete
) -> Response:
    """Saves the rewritten layer files, then deletes the component; all or nothing."""
    rewritten = [
        LayerSave(
            GalleryImage(file.listing, file.entry),
            layers=LayerFile(layers=file.layers),
            version=file.version,
        )
        for file in body.files
    ]
    components.delete_component(_workspace(request), component_id, rewritten)
    return Response(status_code=204)
