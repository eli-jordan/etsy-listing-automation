from __future__ import annotations

import dataclasses
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Annotated, Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.responses import Response
from PIL import Image

from etsy_listings.core.application.ai.registry import AiRunRegistry
from etsy_listings.core.application.deleted_on_etsy import Relink, relink_deleted
from etsy_listings.core.application.dependencies import EtsyStates
from etsy_listings.core.application.layer_previews import layered_scene
from etsy_listings.core.application.listing_creation import create_listing as create
from etsy_listings.core.application.listing_designs import save_listing_design
from etsy_listings.core.application.listing_edits import edit_listing
from etsy_listings.core.application.listing_identity import delete_listing as delete
from etsy_listings.core.application.listing_identity import rename_listing as rename
from etsy_listings.core.application.listing_reads import (
    ListingRow,
    ListingView,
    PhaseTimer,
    describe_draft,
    listing_row,
    listing_scenes,
    read_listing,
)
from etsy_listings.core.application.listing_reads import (
    list_listings as listing_rows,
)
from etsy_listings.core.application.position_coverage import cover_listing_positions
from etsy_listings.core.application.pricing_plans import (
    load_candidate_pricing_plans,
    pricing_plan_options,
    pricing_plan_ref,
)
from etsy_listings.core.application.refusals import (
    ListingMissingError,
)
from etsy_listings.core.application.scene_previews import (
    RenderedScene,
    SceneFrame,
    SceneLayers,
    layer_artwork,
    peek_scene_identity,
    remembered_scene_was_wrong,
    saved_scene,
)
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError, EtsyRefreshBusyError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.artwork import representative
from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing import EMPTY_DRAFT, Listing
from etsy_listings.core.config.listing_validation import Issue as ValidationIssue
from etsy_listings.core.config.media import CanvasMediaEntry
from etsy_listings.core.config.secrets import MissingCredentialError
from etsy_listings.core.engine.preview import lookup_preview
from etsy_listings.core.engine.status import deploy_change
from etsy_listings.core.layers.canvas import blank_png, canvas_identity
from etsy_listings.core.layers.context import find_entry
from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.layers.images import ImageLayers, LayeredImages, NoLayers
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.common_copy import CommonCopyError
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.listing_documents import ListingDocuments, gallery_version
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state, etsystate
from etsy_listings.server.api.editor_projections import garment_fields, wire_prices
from etsy_listings.server.api.etsystate import CachedStates, etsy_states
from etsy_listings.server.api.imagecache import LIVE_ARTWORK_EDGE, PREVIEW_IMAGES
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.scene_responses import (
    ScenePreviewQuery,
    ScenePreviewScale,
    cached_png_response,
    layered_response,
    scene_response,
    serve_saved_scene,
)
from etsy_listings.server.api.schemas import (
    ApiModel,
    CommonCopySummary,
    CreateEtsySectionRequest,
    CreateListingRequest,
    DraftListingRequest,
    EtsySectionsResponse,
    EtsySectionSummary,
    GarmentProfileSummary,
    IssueCounts,
    ListingDesignSummary,
    ListingDetail,
    ListingSummary,
    PricingPlanSummary,
    RenameListingRequest,
    SceneCheckResponse,
    WorkspaceSummary,
    from_object,
)

router = APIRouter(prefix="/api/listings", tags=["listings"])

support_router = APIRouter(tags=["listings-support"])


def _ai_runs(request: Request) -> AiRunRegistry:
    return app_state.services(request).ai.registry


def _warm_scenes(request: Request, name: str) -> None:
    warmer = app_state.services(request).scene_warmer
    warmer.request(name)


def _etsy_states(request: Request, *, stale_ok: bool = False) -> EtsyStates:
    """Etsy's listing states through the process's short memo (``etsystate.py``)."""
    workspace = app_state.workspace(request)
    client_for = app_state.services(request).clients.etsy_listing
    store = CachedStates(workspace.cache_db_file())

    def lookup(listing_ids: Sequence[int]) -> Mapping[int, str | None]:
        return etsy_states(
            workspace.root, listing_ids, client_for=client_for, stale_ok=stale_ok, store=store
        )

    return lookup


def _etsy_states_to_draw(request: Request) -> EtsyStates:
    """For a read that only draws the states, never one that decides on them."""
    return _etsy_states(request, stale_ok=True)


@dataclass(frozen=True)
class Target:
    workspace: Workspace
    name: str


def _require_listing(workspace: Workspace, name: str) -> None:
    if not ListingDocuments(workspace).exists(name):
        raise ListingMissingError(name)


def target(request: Request, name: str) -> Target:
    """404 early; the operations re-check under the listing's lock."""
    workspace = app_state.workspace(request)
    _require_listing(workspace, name)
    return Target(workspace=workspace, name=name)


def _wire_issues(issues: Sequence[ValidationIssue]) -> list[dict[str, str]]:
    return [
        {"severity": i.severity, "tab": i.tab, "where": i.where, "message": i.message}
        for i in issues
    ]


def _representative_name(listing: Listing) -> str | None:
    ref = representative(listing.design)
    return None if ref is None else Path(ref).stem


def _summary(row: ListingRow) -> ListingSummary:
    listing = row.listing
    return from_object(
        ListingSummary,
        row,
        garment_profile=listing.garment_profile if listing is not None else "",
        design=_representative_name(listing) if listing is not None else None,
        colour_count=len(listing.colors) if listing is not None else 0,
        issue_counts=IssueCounts(
            block=sum(1 for i in row.issues if i.severity == "block"),
            warn=sum(1 for i in row.issues if i.severity == "warn"),
        ),
        gestures=list(row.gestures),
        section=listing.etsy.section if listing is not None else None,
        kind=listing.kind if listing is not None else "stock",
        deploy=deploy_change(row.status, row.etsy_listing_id),
        design_backdrop=row.design_backdrop,
        design_version=row.design_version,
    )


def _project(workspace: Workspace, view: ListingView) -> ListingDetail:
    profile = view.garment_profile
    return ListingDetail.model_validate(
        {
            **view.listing.model_dump(mode="json"),
            "name": view.name,
            "modified_at": view.modified_at,
            "status": view.status,
            "issues": _wire_issues(view.issues),
            "field_errors": view.field_errors,
            "gestures": list(view.gestures),
            "etsy_listing_id": view.etsy_listing_id,
            "printify_product_id": view.printify_product_id,
            "pricing_plan_name": view.pricing_plan_name,
            "resolved_prices": [p.model_dump() for p in wire_prices(view.resolved_prices)],
            **garment_fields(profile),
            "description_composed": view.description_composed,
            "design_content_hash": view.design_content_hash,
            "kind_locked": view.kind_lock is not None,
            "kind_lock_reason": view.kind_lock,
            "media_version": gallery_version(view.listing),
            "picture_versions": {
                entry: dataclasses.asdict(versions) for entry, versions in view.pictures.items()
            },
        },
        context={"currency": workspace.defaults.etsy.currency},
    )


def _detail(
    request: Request, name: str, *, field_errors: dict[str, str] | None = None
) -> ListingDetail:
    workspace = app_state.workspace(request)
    view = read_listing(workspace, name, etsy_states=_etsy_states_to_draw(request))
    if field_errors:
        view = dataclasses.replace(view, field_errors=field_errors)
    return _project(workspace, view)


def _describe_draft(workspace: Workspace, document: Mapping[str, Any]) -> ListingDetail:
    return _project(workspace, describe_draft(workspace, document))


@router.get("", response_model=list[ListingSummary])
def list_listings(request: Request, response: Response) -> list[ListingSummary]:
    """Every listing, with its status resolved in **one** Etsy round trip for
    the whole table rather than one per row.

    Answers with a ``Server-Timing`` header saying where the time went, so a
    slow table can be read off the browser's network panel."""
    workspace = app_state.workspace(request)
    timer = PhaseTimer()
    with timer.phase("total"):
        rows = listing_rows(workspace, etsy_states=_etsy_states_to_draw(request), timer=timer)
        summaries = [_summary(row) for row in rows]
    response.headers["Server-Timing"] = server_timing(timer.seconds)
    return summaries


def server_timing(seconds: Mapping[str, float]) -> str:
    return ", ".join(f"{name};dur={value * 1000:.1f}" for name, value in seconds.items())


@router.get("/{name}", response_model=ListingDetail)
def get_listing(target: Annotated[Target, Depends(target)], request: Request) -> ListingDetail:
    return _detail(request, target.name)


@router.patch(
    "/{name}",
    response_model=ListingDetail,
    responses=refusals({412: "The gallery changed since `media_version`; nothing was written"}),
)
def patch_listing(
    target: Annotated[Target, Depends(target)],
    body: dict[str, Any],
    request: Request,
    background: BackgroundTasks,
    media_version: Annotated[str | None, Query()] = None,
) -> ListingDetail:
    """Merge the editor's slice into ``listing.yaml``. A merged document
    that will not validate writes nothing and answers 200 with
    ``field_errors`` beside the listing as it still is. Saved positions
    queue any Marigold coverage inference they need after the response, since
    finding the installed worker can take seconds (ADR-0058).

    ``media_version`` is the version of the gallery that ``media`` was edited from."""
    workspace, name = target.workspace, target.name
    refused = edit_listing(
        workspace,
        name,
        body,
        batches=app_state.services(request).batch_store,
        media_from=media_version,
    )
    if refused is None:
        _warm_scenes(request, name)
        if "template_positions" in body:
            background.add_task(
                cover_listing_positions, app_state.services(request).preparations, name
            )
    return _detail(request, name, field_errors=refused.field_errors if refused else None)


@router.delete(
    "/{name}",
    response_model=None,
    responses={
        200: {
            "model": ListingSummary,
            "description": "Remote copies: marked `lifecycle: deleted`, the row left pending",
        },
        204: {"description": "No remote copies: wiped"},
        **refusals({409: "Published: retire it instead"}),
    },
)
def delete_listing(
    target: Annotated[Target, Depends(target)], request: Request
) -> ListingSummary | Response:
    """Delete from the listings table."""
    workspace, name = target.workspace, target.name
    deletion = delete(
        workspace,
        name,
        batches=app_state.services(request).batch_store,
        ai_runs=_ai_runs(request),
        etsy_states=_etsy_states(request),
    )
    if deletion.wiped:
        return Response(status_code=204)
    return _summary(listing_row(workspace, name, etsy_state=deletion.etsy_state))


@router.post(
    "",
    response_model=ListingDetail,
    responses=refusals(
        {400: "Not a single path segment", 409: "A listing directory of that name exists"}
    ),
)
def create_listing(request: Request, body: CreateListingRequest) -> ListingDetail:
    """Naming a listing is what creates it. As with PATCH, a document that
    will not validate writes nothing and answers 200 with ``field_errors``."""
    workspace = app_state.workspace(request)
    refused = create(workspace, body.name, body.document)
    if refused is not None:
        return _describe_draft(workspace, body.document)
    _warm_scenes(request, body.name)
    return _detail(request, body.name)


class RelinkRequest(ApiModel):
    choice: Relink
    """``recreate``: the next deploy makes a new draft. ``unlink``: the listing stays here,
    undeployed, with its Etsy ids cleared."""


@router.post(
    "/{name}/deleted-on-etsy",
    response_model=ListingDetail,
    responses=refusals({409: "Etsy still has the listing, or the listing has no Etsy id"}),
)
def relink_deleted_listing(
    target: Annotated[Target, Depends(target)], body: RelinkRequest, request: Request
) -> ListingDetail:
    """A custom listing whose draft was deleted on Etsy: **Create it again** or **Unlink**."""
    etsy = app_state.services(request).clients.etsy_listing(target.workspace.root)
    relink_deleted(target.workspace, target.name, etsy, body.choice)
    return _detail(request, target.name)


@router.post("/{name}/rename", response_model=ListingDetail)
def rename_listing(
    target: Annotated[Target, Depends(target)], body: RenameListingRequest, request: Request
) -> ListingDetail:
    """Move a listing, whole, to a new name -- with everything keyed by it
    (:func:`~etsy_listings.core.application.listing_identity.rename_listing`).
    """
    rename(
        target.workspace,
        target.name,
        body.new_name,
        batches=app_state.services(request).batch_store,
        ai_runs=_ai_runs(request),
    )
    return _detail(request, body.new_name)


def _preview_response(  # noqa: PLR0913 -- route path parameters, scene hash and preview scale
    request: Request,
    target: Target,
    template: str,
    colour: str | None,
    *,
    scene_hash: str | None,
    scale: ScenePreviewScale,
) -> Response:
    """The preview a plan run already rendered for this scene (ADR-0040, ADR-0041).

    With ``hash`` (the reviewed plan's ``RenderSceneSnapshot.scene_hash``) that
    plan's file is served as it stands; without, the current hash is
    recomputed, which plans the whole listing again.
    """
    cache_dir = target.workspace.cache("scene-previews")
    if_none_match = request.headers.get("if-none-match")
    if scene_hash is not None:
        path = target.workspace.preview_file(target.name, template, colour, scene_hash)
        if not path.is_file():
            raise HTTPException(status_code=404, detail="no preview rendered yet for this scene")
        return cached_png_response(
            path,
            scale=scale,
            if_none_match=if_none_match,
            cache_dir=cache_dir,
            immutable=True,
            identity=scene_hash,
        )
    factory = app_state.services(request).context_factory
    found = lookup_preview(factory(target.workspace, None), target.name, template, colour)
    if found.miss == "blocked":
        raise HTTPException(status_code=404, detail="this listing has no render state yet")
    if found.miss == "no_scene":
        where = f"template {template!r}" + (f", colour {colour!r}" if colour is not None else "")
        raise HTTPException(status_code=404, detail=f"no scene for {where}")
    if found.path is None or not found.path.is_file():
        raise HTTPException(status_code=404, detail="no preview rendered yet for this scene")
    return cached_png_response(
        found.path, scale=scale, if_none_match=if_none_match, cache_dir=cache_dir
    )


@router.get("/{name}/previews/{template}")
def listing_preview(
    target: Annotated[Target, Depends(target)],
    template: str,
    request: Request,
    content_hash: Annotated[str | None, Query(alias="hash")] = None,
    scale: ScenePreviewScale = "full",
) -> Response:
    """A ``multiple``/``single``-kind scene: no per-colour photo, so no
    colour segment (ADR-0014's rule, mirrored from ``render_file``)."""
    return _preview_response(request, target, template, None, scene_hash=content_hash, scale=scale)


@router.get("/{name}/previews/{template}/{colour}")
def listing_preview_coloured(  # noqa: PLR0913 -- route path parameters, scene hash and preview scale
    target: Annotated[Target, Depends(target)],
    template: str,
    colour: str,
    request: Request,
    *,
    content_hash: Annotated[str | None, Query(alias="hash")] = None,
    scale: ScenePreviewScale = "full",
) -> Response:
    """A ``colour-matrix``-kind scene: one preview per colour."""
    return _preview_response(
        request, target, template, colour, scene_hash=content_hash, scale=scale
    )


@router.get(
    "/{name}/layer-previews/{entry}",
    responses=refusals({404: "No layer preview rendered yet for this image"}),
)
def listing_layer_preview(
    target: Annotated[Target, Depends(target)],
    entry: str,
    request: Request,
    content_hash: Annotated[str, Query(alias="hash")],
    scale: ScenePreviewScale = "full",
) -> Response:
    """One gallery entry's layers drawn over its scene, as the reviewed plan's
    ``RenderLayerSnapshot.layers_hash`` names it (the deploy review's after tile)."""
    path = target.workspace.layer_preview_file(target.name, entry, content_hash)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="no layer preview rendered yet for this image")
    return cached_png_response(
        path,
        scale=scale,
        if_none_match=request.headers.get("if-none-match"),
        cache_dir=target.workspace.cache("scene-previews"),
        immutable=True,
        identity=content_hash,
    )


@router.get(
    "/{name}/scene-preview",
    responses=refusals({422: "The entry's layers, asked for, can't be drawn"}),
)
def scene_preview(
    target: Annotated[Target, Depends(target)],
    template: str,
    request: Request,
    query: Annotated[ScenePreviewQuery, Depends()],
) -> Response:
    """One of this listing's scenes, each layer printing the file its depicted
    colour resolves to in the *saved* listing -- the Variants stage and
    every Listing Images picture, multi-colour scenes included (spec:
    *Previews*). Resolved here rather than from a design name in the URL, so
    the editor shows the file Printify prints.

    A layer that resolves to nothing is left bare rather than failing the
    picture (:func:`~etsy_listings.core.application.listing_reads.listing_scenes`).
    Each layer prints at the listing's *saved* position where it holds one
    (ADR-0058), so a landed position save is the composite the render writes.
    ``v`` is ignored; the editor sends a signature of the saved design so a
    landed save is a new URL and the browser fetches it again.

    A full-size scene may be found under pixel digests remembered from before
    a restart, which saves seconds of decoding; the editor then asks
    :func:`check_scene_preview` whether that was the right one.

    With ``layers`` the entry's layers are drawn over the scene. Either size of such a picture
    has an ETag, known without drawing it, and an unchanged one is drawn once.
    """
    workspace = target.workspace
    if_none_match = request.headers.get("if-none-match")
    layers = _scene_layers(target, template, query.colour, query.entry)
    cache_dir = workspace.cache("scene-previews")
    immutable = bool(query.v and query.entry is not None)
    image: ImageLayers = NoLayers()
    if query.layers and query.entry is not None:
        image = LayeredImages(workspace, target.name).image(query.entry)
    if not isinstance(image, NoLayers):
        cached = peek_scene_identity(workspace, template, layers, remembered=True)
        layered = layered_scene(
            workspace,
            image,
            partial(saved_scene, workspace, template, layers, images=PREVIEW_IMAGES, size="full"),
            cached_base=cached,
        )
        return layered_response(
            layered,
            query.scale,
            if_none_match=if_none_match,
            cache_dir=cache_dir,
            immutable=immutable,
        )
    return serve_saved_scene(
        workspace,
        template,
        layers,
        scale=query.scale,
        if_none_match=if_none_match,
        immutable=immutable,
        remembered=True,
    )


@router.get(
    "/{name}/canvas-preview",
    responses=refusals({404: "No such canvas image", 422: "The canvas's layers can't be drawn"}),
)
def canvas_preview(  # noqa: PLR0913 -- route path parameters, cache key and preview options
    target: Annotated[Target, Depends(target)],
    entry: str,
    request: Request,
    *,
    scale: ScenePreviewScale = "full",
    v: str | None = None,
    layers: bool = True,
) -> Response:
    """A canvas image: its layers over the blank canvas, which is all it shows. ``v`` is the
    picture version the gallery saved, as ``scene-preview``'s. Without ``layers`` (what the
    image editor draws its layers over), or with none yet, it is the blank canvas."""
    del v
    workspace = target.workspace
    _, found = find_entry(target.name, workspace.load_listing(target.name), entry)
    if not isinstance(found, CanvasMediaEntry):
        raise EntryMissingError(target.name, entry)
    image = LayeredImages(workspace, target.name).image(entry) if layers else None
    if image is None or isinstance(image, NoLayers):
        return Response(blank_png(found.canvas), media_type="image/png")
    blank = RenderedScene(
        png=blank_png(found.canvas), render_identity=canvas_identity(found.canvas)
    )
    return layered_response(
        layered_scene(workspace, image, lambda: blank),
        scale,
        if_none_match=request.headers.get("if-none-match"),
        cache_dir=workspace.cache("scene-previews"),
        immutable=True,
    )


@router.get("/{name}/scene-preview/check", response_model=SceneCheckResponse)
def check_scene_preview(
    target: Annotated[Target, Depends(target)],
    template: str,
    query: Annotated[ScenePreviewQuery, Depends()],
) -> SceneCheckResponse:
    """Whether :func:`scene_preview` showed a scene found under a remembered
    digest that no longer names its file's pixels, so the editor should
    fetch the picture again. Computes the digests, which corrects them."""
    layers = _scene_layers(target, template, query.colour, query.entry)
    changed = remembered_scene_was_wrong(target.workspace, template, layers, images=PREVIEW_IMAGES)
    return SceneCheckResponse(changed=changed)


def _scene_layers(
    target: Target, template: str, colour: str | None, entry: str | None
) -> SceneLayers:
    """What ``template``'s scene paints for the *saved* listing, in ``colour``.

    ``entry`` names the gallery entry whose sample prints. It may be asked for in another colour
    of its template: a phone recolours an image in place (keeping its id) before the save lands.
    """
    try:
        listing = listing_scenes(target.workspace, target.name)
    except ConfigLoadError as exc:
        raise HTTPException(
            status_code=404, detail=f"listing {target.name!r} does not load"
        ) from exc
    selected = next((e for e in listing.entries if e.id == entry), None)
    if entry is not None and selected is None:
        raise HTTPException(status_code=404, detail=f"no gallery entry {entry!r}")
    if selected is not None and selected.template != template:
        raise HTTPException(status_code=422, detail="entry does not match template")
    sample = selected.sample if selected is not None else None
    return SceneLayers(colour, listing.artwork(sample), listing.boxes(template))


@router.get(
    "/{name}/scene-artwork",
    responses=refusals({404: "No such listing, or a layer that prints nothing"}),
)
def scene_artwork_picture(
    target: Annotated[Target, Depends(target)],
    template: str,
    colour: str | None = None,
    placement: str | None = None,
    entry: str | None = None,
) -> Response:
    """The file one layer of this listing's scene prints, as the editor's live
    Position mode draws it: downscaled and with its transparency, unlike a list
    thumbnail. Resolved here for the reason :func:`scene_preview` is, so the
    picture under a drag and the render that replaces it print the same file."""
    workspace = target.workspace
    path = layer_artwork(
        workspace, template, _scene_layers(target, template, colour, entry), placement
    )
    if path is None:
        raise HTTPException(status_code=404, detail="this layer prints nothing")
    artwork = PREVIEW_IMAGES.design(path, max_edge=LIVE_ARTWORK_EDGE)
    return scene_response(SceneFrame(Image.fromarray(artwork)))


@support_router.get("/api/listing-draft", response_model=ListingDetail)
def listing_draft(request: Request, kind: ListingKind = "stock") -> ListingDetail:
    """The listing `+ New listing` opens the editor on, before it has a name.

    The server hands over `EMPTY_DRAFT`: nothing chosen, nothing invented, and
    a block issue for each thing still to pick. ``name`` comes back empty,
    which the editor refuses to save. ``kind=custom`` (*Custom design listing*)
    adds an empty ``custom:`` block, so it starts with the default proofs.
    """
    draft = EMPTY_DRAFT if kind == "stock" else {**EMPTY_DRAFT, "kind": kind, "custom": {}}
    return _describe_draft(app_state.workspace(request), draft)


@support_router.post("/api/listing-draft", response_model=ListingDetail)
def describe_listing_draft(request: Request, body: DraftListingRequest) -> ListingDetail:
    """The same, for a candidate the editor has since edited, so its issues
    stay current before the listing has a name. Writes nothing.
    """
    return _describe_draft(app_state.workspace(request), body.document)


@support_router.get("/api/garment-profiles", response_model=list[GarmentProfileSummary])
def list_garment_profiles(request: Request) -> list[GarmentProfileSummary]:
    workspace = app_state.workspace(request)
    facts = WorkspaceFacts.for_files(workspace)
    result = []
    for name in workspace.garment_profile_names():
        profile = facts.garment_profile(name)
        if profile is None:
            continue
        result.append(from_object(GarmentProfileSummary, profile, name=name, colors=profile.tones))
    return result


@support_router.get("/api/pricing-plans", response_model=list[PricingPlanSummary])
def list_pricing_plans(request: Request, garment_profile: str = "") -> list[PricingPlanSummary]:
    """Every plan, each flagged for whether it was built for this garment.

    ``garment_profile`` is optional because a listing that has not chosen one
    yet has nothing to be compatible *with*: asking with an empty name says that
    honestly, and the editor then drops the "different garment" note rather than
    labelling every plan as differing from a garment nobody picked."""
    workspace = app_state.workspace(request)
    options = pricing_plan_options(load_candidate_pricing_plans(workspace), garment_profile)
    return [
        PricingPlanSummary(
            name=option.path.stem,
            garment_profile=option.plan.garment_profile,
            compatible=option.compatible,
            ref=pricing_plan_ref(option.path, root=workspace.root),
            prices={size: str(price) for size, price in option.plan.prices.items()},
        )
        for option in options
    ]


@support_router.get("/api/etsy/sections", response_model=EtsySectionsResponse)
def list_etsy_sections(request: Request) -> EtsySectionsResponse:
    """The live shop's sections, for the Details tab's Section dropdown.
    Unavailable (not a 500) for a workspace with no `shop_id` yet or no Etsy
    app key pair -- both ordinary states short of `setup`/`auth etsy`, where
    the frontend falls back to a plain text field. An available empty list is
    different: it lets a configured shop create its first section."""
    workspace = app_state.workspace(request)
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        return EtsySectionsResponse(available=False, sections=[])
    client = app_state.services(request).clients.etsy_shop(workspace.root)
    try:
        sections = etsystate.shop_sections(
            workspace.root, shop_id, lambda: client.shop_sections(shop_id)
        )
    except (EtsyApiError, EtsyAuthError, EtsyRefreshBusyError, MissingCredentialError):
        return EtsySectionsResponse(available=False, sections=[])
    return EtsySectionsResponse(
        available=True,
        sections=[EtsySectionSummary(id=s.shop_section_id, title=s.title) for s in sections],
    )


@support_router.post("/api/etsy/sections", response_model=EtsySectionSummary)
def create_etsy_section(request: Request, body: CreateEtsySectionRequest) -> EtsySectionSummary:
    """Create a shop section from the Details tab's inline picker.

    Unlike the list beside it, creation is scoped and therefore goes through
    the signed-in Etsy client. The listing document is updated separately by
    the editor's normal autosave after this returns successfully.
    """
    workspace = app_state.workspace(request)
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        raise HTTPException(
            status_code=409, detail="Configure an Etsy shop before adding a section."
        )
    client = app_state.services(request).clients.etsy_listing(workspace.root)
    try:
        section = client.create_shop_section(shop_id, body.title)
        etsystate.forget_sections(workspace.root, shop_id)
    except EtsyRefreshBusyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (EtsyAuthError, MissingCredentialError) as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except EtsyApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return EtsySectionSummary(id=section.shop_section_id, title=section.title)


@support_router.get("/api/common-copy", response_model=list[CommonCopySummary])
def list_common_copy(request: Request) -> list[CommonCopySummary]:
    """The Description tab's common-copy selector: every reusable description
    body, with the title and summary its front matter carries.

    A file whose front matter will not parse is left out, since picking it
    would fail to resolve. A stored ref that fails to resolve is still a
    details-tab issue.
    """
    workspace = app_state.workspace(request)
    summaries: list[CommonCopySummary] = []
    for path in workspace.common_copy_files():
        ref = f"{layout.COMMON_COPY_DIR}/{path.name}"
        try:
            doc = workspace.load_common_copy(ref)
        except CommonCopyError:
            continue
        summaries.append(CommonCopySummary(ref=ref, title=doc.title, summary=doc.summary))
    return summaries


@support_router.get("/api/workspace", response_model=WorkspaceSummary)
def get_workspace(request: Request) -> WorkspaceSummary:
    workspace = app_state.workspace(request)
    return WorkspaceSummary(
        shop_name=workspace.defaults.etsy.shop_name,
        storage_id=workspace.browser_storage_id(),
    )


@support_router.get("/api/listing-designs", response_model=list[ListingDesignSummary])
def list_listing_designs(request: Request) -> list[ListingDesignSummary]:
    workspace = app_state.workspace(request)
    return [
        ListingDesignSummary(name=path.stem, file=f"designs/{path.name}")
        for path in workspace.design_files()
    ]


@support_router.post("/api/listing-designs", response_model=ListingDesignSummary)
async def upload_listing_design(request: Request, file: UploadFile) -> ListingDesignSummary:
    """A PNG dropped on the editor's design strip, added to ``designs/``.
    The answer names where it landed, which is not always its filename: a
    name already taken by other artwork gets a ``-2`` suffix rather than
    overwriting what another listing may print."""
    payload = await file.read()
    name = save_listing_design(app_state.workspace(request), file.filename or "", payload)
    return ListingDesignSummary(name=name, file=f"designs/{name}.png")
