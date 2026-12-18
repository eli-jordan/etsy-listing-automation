import hashlib
import json
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Protocol

from PIL import Image

from etsy_listings.core.application.mockup_templates import (
    LayerDesign,
    LazyMaps,
    PreviewGeometry,
    PreviewScene,
    compose_preview,
    require_template,
    saved_preview,
    unsaved_preview,
)
from etsy_listings.core.application.preparation.draft_rules import (
    EditorDraft,
    check_prepared_geometry,
    prepared_renderer,
)
from etsy_listings.core.application.preparation.previews import editor_preview
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.errors import MissingError, UserFacingError
from etsy_listings.core.preparation.artifacts import (
    ArtifactError,
    Artifacts,
    Manifest,
    PreparationInputs,
)
from etsy_listings.core.preparation.position_fits import (
    FitRequest,
    PositionFits,
    positioned_quads,
    scene_map_content,
)
from etsy_listings.core.preparation.predictions import PredictionError
from etsy_listings.core.preparation.readiness import check_colour_photo_sizes
from etsy_listings.core.preparation.scene_cache import (
    PIXEL_DIGESTS,
    RememberedDigests,
    SceneCache,
)
from etsy_listings.core.preparation.scenes import Composition, PreparedLayer, lease_scene
from etsy_listings.core.render import (
    AnyTemplate,
    ColourMatrixTemplate,
    LayerBoxes,
    MarigoldAppearance,
    MarigoldRenderer,
    MultipleTemplate,
    PreparationRequiredError,
    RenderConfig,
    encode_png,
    load_design,
    load_template_base,
    load_template_config,
    prepare_material_artwork,
    scene_colours,
)
from etsy_listings.core.render.identity import (
    PHOTO_WARP_PNG_COMPRESSION,
    photo_warp_scene_identity,
    prepared_scene_identity,
)
from etsy_listings.core.render.maps import DerivedMapCache
from etsy_listings.core.render.types import RGB, RGBA, FloatMap
from etsy_listings.core.telemetry import timed
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.calibration import Calibration, CalibrationStore, MaskEdit
from etsy_listings.core.workspace.file_version import (
    TreeVersion,
    file_version,
    image_size,
    tree_version,
)

SceneSize = Literal["editor", "full"]
"""How big a picture to answer. ``full`` is the photo's own resolution, what
``apply`` writes; ``editor`` is whatever the decoder's canvas makes of it, for
a canvas being dragged against. A Marigold scene already saved has one size."""


@dataclass(frozen=True)
class RenderedScene:
    png: bytes
    """The composed scene, encoded as the render stage writes it."""
    render_identity: str
    generation_id: str | None = None
    """Kept for promotion."""
    config_revision: str | None = None
    remembered: bool = False
    """Found under a digest from :class:`RememberedDigests`, not one this
    process computed: likely right, but not yet checked."""


@dataclass(frozen=True)
class CachedScene:
    """A scene already sitting in :class:`SceneCache`, with its identity known before any PNG
    bytes are read off disk."""

    render_identity: str
    _cache: SceneCache = field(repr=False)
    generation_id: str | None = None
    config_revision: str | None = None
    remembered: bool = False

    def png(self) -> bytes | None:
        return self._cache.read(self.render_identity)

    def in_cache(self) -> bool:
        return self._cache.has(self.render_identity)


@dataclass(frozen=True)
class SceneFrame:
    image: Image.Image
    interactive: bool = False
    """A Marigold draft's approximate composite, not the render it predicts."""


ScenePicture = RenderedScene | SceneFrame


@dataclass(frozen=True)
class EditorCanvas:
    """``scale`` is the decoded size as a fraction of the photo's true size."""

    base: RGB
    scale: float
    maps: LazyMaps


class SceneImages(Protocol):
    def photo(self, path: Path) -> RGB: ...

    def design(self, path: Path) -> RGBA: ...

    def canvas(self, scene: PreviewScene) -> EditorCanvas: ...

    def artwork(self, path: Path) -> tuple[RGBA, FloatMap]:
        """A design as a Marigold editor frame prints it, with its linear samples."""
        ...


class _DiskImages:
    def photo(self, path: Path) -> RGB:
        return load_template_base(path)

    def design(self, path: Path) -> RGBA:
        return load_design(path)

    def canvas(self, scene: PreviewScene) -> EditorCanvas:
        base = load_template_base(scene.photo.path)
        maps = DerivedMapCache(scene.derived_dir)
        key = scene.photo.map_key
        return EditorCanvas(
            base,
            1.0,
            LazyMaps(
                height=lambda: maps.height(key, base), luminance=lambda: maps.luminance(key, base)
            ),
        )

    def artwork(self, path: Path) -> tuple[RGBA, FloatMap]:
        design = load_design(path)
        return design, prepare_material_artwork(design)


DISK_IMAGES: SceneImages = _DiskImages()


@dataclass(frozen=True)
class SceneLayers:
    colour: str | None
    design: LayerDesign
    boxes: LayerBoxes = field(default_factory=dict)


@dataclass(frozen=True)
class SceneDraft:
    """``document`` is the whole template as drawn: a drag may pass through
    a shape no ``template.yaml`` could hold, which only Marigold refuses."""

    geometry: PreviewGeometry
    document: Mapping[str, object]
    revision: str
    mask_edits: list[MaskEdit]
    design: Callable[[], Path]


def saved_scene(
    workspace: Workspace,
    name: str,
    layers: SceneLayers,
    *,
    size: SceneSize,
    images: SceneImages,
) -> ScenePicture:
    return _saved_scene(workspace, name, layers, _Asked(size, images, remembered=False))


def remembered_scene(
    workspace: Workspace,
    name: str,
    layers: SceneLayers,
    *,
    size: SceneSize = "full",
    images: SceneImages,
) -> ScenePicture:
    """May answer from digests kept from before a restart, so only a viewer
    that checks with :func:`remembered_scene_was_wrong` asks; nothing that
    renders or deploys does."""
    return _saved_scene(workspace, name, layers, _Asked(size, images, remembered=True))


def peek_cached_scene(
    workspace: Workspace,
    name: str,
    layers: SceneLayers,
    *,
    remembered: bool = True,
) -> CachedScene | None:
    """The already-cached full scene's identity and metadata without reading its PNG bytes."""
    known = peek_scene_identity(workspace, name, layers, remembered=remembered)
    return known if known is not None and known.in_cache() else None


def peek_scene_identity(
    workspace: Workspace,
    name: str,
    layers: SceneLayers,
    *,
    remembered: bool = True,
) -> CachedScene | None:
    """The full scene's identity and metadata from known pixel digests, whether or not its PNG
    is still in :class:`SceneCache`; ``None`` while a digest or position fit is unknown."""
    require_template(workspace, name)
    config = CalibrationStore(workspace).state(name).require()
    if isinstance(config.renderer, MarigoldRenderer):
        return _peek_prepared(workspace, name, layers, remembered=remembered)
    scene = saved_preview(
        workspace, name, colour=layers.colour, design=layers.design, boxes=layers.boxes
    )
    return _peek_photo_warp(workspace, scene, remembered=remembered)


def photo_warp_preview_identity(workspace: Workspace, name: str, layers: SceneLayers) -> str | None:
    """File-version identity for a saved photo-warp preview when no full scene is cached yet;
    ``None`` for Marigold templates, whose previews cache through :class:`SceneCache`."""
    require_template(workspace, name)
    config = CalibrationStore(workspace).state(name).require()
    if isinstance(config.renderer, MarigoldRenderer):
        return None
    scene = saved_preview(
        workspace, name, colour=layers.colour, design=layers.design, boxes=layers.boxes
    )
    return _photo_warp_preview_key(scene)


def _photo_warp_preview_key(scene: PreviewScene) -> str | None:
    try:
        photo_stamp = file_version(scene.photo.path)
        layer_parts = [
            [cfg.canonical_json(), str(path.resolve()).casefold(), list(file_version(path))]
            for cfg, path in zip(scene.layers, scene.designs, strict=True)
            if path is not None
        ]
    except OSError:
        return None
    payload = {
        "kind": "photo-warp-preview-v1",
        "photo": [str(scene.photo.path.resolve()).casefold(), list(photo_stamp)],
        "layers": layer_parts,
    }
    digest = hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode()).hexdigest()
    return f"sha256:{digest}"


def remembered_scene_was_wrong(
    workspace: Workspace, name: str, layers: SceneLayers, *, images: SceneImages
) -> bool:
    """Decodes the scene's files, which corrects the remembered digests, so a wrong answer is
    given once. Checks a scene shown from a cached WebP whose full PNG is gone just the same."""
    shown = peek_scene_identity(workspace, name, layers, remembered=True)
    if shown is None or not shown.remembered:
        return False
    _digest_scene_files(workspace, name, layers, images)
    actual = peek_scene_identity(workspace, name, layers, remembered=False)
    return actual is None or actual.render_identity != shown.render_identity


def _digest_scene_files(
    workspace: Workspace, name: str, layers: SceneLayers, images: SceneImages
) -> None:
    config = CalibrationStore(workspace).state(name).require()
    if isinstance(config.renderer, MarigoldRenderer):
        photo, designs = _prepared_files(workspace, name, layers, config)
        load_photo, load_design_file = load_template_base, load_design
    else:
        scene = saved_preview(
            workspace, name, colour=layers.colour, design=layers.design, boxes=layers.boxes
        )
        photo = scene.photo.path
        designs = list(dict.fromkeys(path for path in scene.designs if path is not None))
        load_photo, load_design_file = images.photo, images.design
    PIXEL_DIGESTS.decode_photo(photo, load_photo)
    for path in designs:
        PIXEL_DIGESTS.decode_design(path, load_design_file)
    _remember(workspace, photo, designs)


def _prepared_files(
    workspace: Workspace, name: str, layers: SceneLayers, config: AnyTemplate
) -> tuple[Path, list[Path]]:
    depicted = layers.colour if isinstance(config, ColourMatrixTemplate) else None
    photo = workspace.scene_photo(name, depicted).path
    if not photo.is_file():
        raise MissingError(f"Template {name!r} has no photo for this scene")
    saved, _, _ = _verified_saved_template(workspace, name)
    sources = _layer_sources(saved.config, depicted, layers.design)
    designs = list(dict.fromkeys(path for path, _ in sources))
    return photo, designs


@dataclass(frozen=True)
class _Asked:
    size: SceneSize
    images: SceneImages
    remembered: bool


def _saved_scene(
    workspace: Workspace, name: str, layers: SceneLayers, asked: _Asked
) -> ScenePicture:
    require_template(workspace, name)
    config = CalibrationStore(workspace).state(name).require()
    if isinstance(config.renderer, MarigoldRenderer):
        return _prepared_preview(workspace, name, None, layers, remembered=asked.remembered)
    scene = saved_preview(
        workspace, name, colour=layers.colour, design=layers.design, boxes=layers.boxes
    )
    return _photo_warp(workspace, scene, asked.size, asked.images, remembered=asked.remembered)


def layer_artwork(
    workspace: Workspace, name: str, layers: SceneLayers, placement: str | None
) -> Path | None:
    require_template(workspace, name)
    config = CalibrationStore(workspace).state(name).require()
    for depicted, layer in scene_colours(config, layers.colour):
        if layer == placement:
            return layers.design(depicted)
    return None


def draft_scene(
    workspace: Workspace,
    name: str,
    draft: SceneDraft,
    *,
    size: SceneSize,
    images: SceneImages,
) -> ScenePicture:
    if not isinstance(draft.geometry.renderer, MarigoldRenderer):
        scene = unsaved_preview(workspace, name, draft.geometry, design=draft.design)
        return _photo_warp(workspace, scene, size, images)
    config = load_template_config(dict(draft.document))
    if size == "editor":
        return _editor_frame(workspace, name, draft, config, images)
    if draft.mask_edits:
        raise PreparationRequiredError("Save draft mask edits before full preview")
    layers = SceneLayers(draft.geometry.colour, lambda _colour: draft.design())
    return _prepared_preview(workspace, name, config, layers)


def _editor_frame(
    workspace: Workspace, name: str, draft: SceneDraft, config: AnyTemplate, images: SceneImages
) -> SceneFrame:
    with _unusable_files_need_preparation(ArtifactError, PredictionError, OSError):
        image = editor_preview(
            workspace,
            name,
            EditorDraft(config, draft.revision, draft.mask_edits, draft.geometry.colour),
            base=images.photo,
            artwork=lambda: images.artwork(draft.design()),
        )
    return SceneFrame(image, interactive=True)


def _photo_warp(
    workspace: Workspace,
    scene: PreviewScene,
    size: SceneSize,
    images: SceneImages,
    *,
    remembered: bool = False,
) -> ScenePicture:
    if size == "full":
        return _full_photo_warp(workspace, scene, images, remembered=remembered)
    canvas = images.canvas(scene)
    return SceneFrame(
        compose_preview(
            scene, base=canvas.base, scale=canvas.scale, design=images.design, maps=canvas.maps
        )
    )


@dataclass
class _Recall:
    """A digest this process computed, else one :class:`RememberedDigests`
    kept; ``used`` says whether any came from the latter."""

    remembered: RememberedDigests | None
    used: bool = False

    def photo(self, path: Path) -> str | None:
        return self._recall("photo", path, PIXEL_DIGESTS.photo(path))

    def design(self, path: Path) -> str | None:
        return self._recall("design", path, PIXEL_DIGESTS.design(path))

    def _recall(self, kind: str, path: Path, computed: str | None) -> str | None:
        if computed is not None or self.remembered is None:
            return computed
        digest = self.remembered.recall(kind, path)
        self.used = self.used or digest is not None
        return digest


def _remember(workspace: Workspace, photo: Path, designs: list[Path]) -> None:
    """For the next restart's first view."""
    store = RememberedDigests(workspace)
    store.remember("photo", photo)
    for path in designs:
        store.remember("design", path)


def _full_photo_warp(
    workspace: Workspace, scene: PreviewScene, images: SceneImages, *, remembered: bool
) -> RenderedScene:
    """Composes from the very arrays its identity was computed from."""
    painted = [
        (cfg, path)
        for cfg, path in zip(scene.layers, scene.designs, strict=True)
        if path is not None
    ]
    cache = SceneCache(workspace)
    recall = _Recall(RememberedDigests(workspace) if remembered else None)
    cached = _cached_photo_warp(cache, scene, painted, recall)
    if cached is not None:
        return cached

    photo, photo_pixels = PIXEL_DIGESTS.decode_photo(scene.photo.path, images.photo)
    decoded: dict[Path, tuple[RGBA, str]] = {}
    for _, path in painted:
        if path not in decoded:
            decoded[path] = PIXEL_DIGESTS.decode_design(path, images.design)
    _remember(workspace, scene.photo.path, list(decoded))
    identity = photo_warp_scene_identity(
        photo_pixels=photo_pixels, layers=[(cfg, decoded[path][1]) for cfg, path in painted]
    )

    @timed("photo_warp.render")
    def compose() -> bytes:
        maps = DerivedMapCache(scene.derived_dir)
        image = compose_preview(
            scene,
            base=photo,
            scale=1.0,
            design=lambda path: decoded[path][0],
            maps=LazyMaps(
                height=lambda: maps.height(scene.photo.map_key, photo),
                luminance=lambda: maps.luminance(scene.photo.map_key, photo),
            ),
        )
        return encode_png(image, compression=PHOTO_WARP_PNG_COMPRESSION)

    return RenderedScene(cache.get_or_compose(identity, compose), identity)


def _photo_warp_identity(
    scene: PreviewScene,
    painted: list[tuple[RenderConfig, Path]],
    recall: _Recall,
) -> str | None:
    photo_pixels = recall.photo(scene.photo.path)
    known = [digest for _, path in painted if (digest := recall.design(path)) is not None]
    if photo_pixels is None or len(known) != len(painted):
        return None
    return photo_warp_scene_identity(
        photo_pixels=photo_pixels,
        layers=[(cfg, digest) for (cfg, _), digest in zip(painted, known, strict=True)],
    )


def _peek_photo_warp(
    workspace: Workspace, scene: PreviewScene, *, remembered: bool
) -> CachedScene | None:
    painted = [
        (cfg, path)
        for cfg, path in zip(scene.layers, scene.designs, strict=True)
        if path is not None
    ]
    recall = _Recall(RememberedDigests(workspace) if remembered else None)
    identity = _photo_warp_identity(scene, painted, recall)
    if identity is None:
        return None
    return CachedScene(identity, SceneCache(workspace), remembered=recall.used)


def _cached_photo_warp(
    cache: SceneCache,
    scene: PreviewScene,
    painted: list[tuple[RenderConfig, Path]],
    recall: _Recall,
) -> RenderedScene | None:
    identity = _photo_warp_identity(scene, painted, recall)
    if identity is None:
        return None
    png = cache.read(identity)
    return None if png is None else RenderedScene(png, identity, remembered=recall.used)


_SKIP_DERIVED = frozenset({"derived"})


@dataclass(frozen=True)
class _VerifiedTemplate:
    tree: TreeVersion
    config_stamp: tuple[int | str, ...]
    current_stamp: tuple[int | str, ...]
    saved: Calibration
    inputs: PreparationInputs
    manifest: Manifest


_VERIFIED_TEMPLATES: BoundedCache[tuple[str, str], _VerifiedTemplate] = BoundedCache(128)


def _template_stamps(
    workspace: Workspace, name: str
) -> tuple[TreeVersion, tuple[int | str, ...], tuple[int | str, ...]] | None:
    try:
        return (
            tree_version(workspace.template_dir(name), skip_dirs=_SKIP_DERIVED),
            file_version(workspace.template_config_file(name)),
            file_version(workspace.template_map_current(name)),
        )
    except OSError:
        return None


def _verified_saved_template(
    workspace: Workspace, name: str
) -> tuple[Calibration, PreparationInputs, Manifest]:
    key = (str(workspace.root).casefold(), name)
    stamps = _template_stamps(workspace, name)
    cached = _VERIFIED_TEMPLATES.get(key)
    if (
        stamps is not None
        and cached is not None
        and (cached.tree, cached.config_stamp, cached.current_stamp) == stamps
    ):
        return cached.saved, cached.inputs, cached.manifest
    with CalibrationStore(workspace).lock(name):
        saved = CalibrationStore(workspace).read(name)
        inputs, manifest = _verify_prepared_locked(
            workspace, name, saved.config, Artifacts(workspace)
        )
    if stamps is not None:
        _VERIFIED_TEMPLATES.put(key, _VerifiedTemplate(*stamps, saved, inputs, manifest))
    return saved, inputs, manifest


def _verify_prepared_locked(
    workspace: Workspace,
    name: str,
    saved_config: AnyTemplate,
    artifacts: Artifacts,
) -> tuple[PreparationInputs, Manifest]:
    if isinstance(saved_config, MultipleTemplate) and not saved_config.placements:
        raise PreparationRequiredError("Add a placement before preparing the template")
    try:
        inputs = artifacts.saved_inputs(name)
    except (UserFacingError, ValueError, OSError) as exc:
        raise PreparationRequiredError(str(exc)) from exc
    try:
        manifest = artifacts.inspect(name, inputs)
    except ArtifactError as exc:
        readiness = artifacts.readiness(name, inputs)
        raise PreparationRequiredError(readiness.message or str(exc)) from exc
    with _unusable_files_need_preparation(ArtifactError):
        check_colour_photo_sizes(workspace, name, saved_config, inputs)
    return inputs, manifest


@dataclass(frozen=True)
class _PreparedLookup:
    revision: str
    inputs: PreparationInputs
    manifest: Manifest
    path: Path
    sources: list[tuple[Path, str | None]]
    appearance: MarigoldAppearance
    identity: str | None
    remembered: bool


def _prepared_lookup(
    workspace: Workspace,
    name: str,
    requested_config: AnyTemplate | None,
    painted: SceneLayers,
    *,
    remembered: bool,
) -> _PreparedLookup:
    if requested_config is None:
        saved, inputs, manifest = _verified_saved_template(workspace, name)
    else:
        with CalibrationStore(workspace).lock(name):
            saved = CalibrationStore(workspace).read(name)
            inputs, manifest = _verify_prepared_locked(
                workspace, name, saved.config, Artifacts(workspace)
            )
    return _finish_prepared_lookup(
        workspace,
        name,
        saved,
        inputs,
        manifest,
        requested_config=requested_config,
        painted=painted,
        remembered=remembered,
    )


def _finish_prepared_lookup(  # noqa: PLR0913 -- groups the verified template snapshot with the requested scene
    workspace: Workspace,
    name: str,
    saved: Calibration,
    inputs: PreparationInputs,
    manifest: Manifest,
    *,
    requested_config: AnyTemplate | None,
    painted: SceneLayers,
    remembered: bool,
) -> _PreparedLookup:
    requested = requested_config if requested_config is not None else saved.config
    renderer = prepared_renderer(saved.config, requested)
    check_prepared_geometry(requested, renderer, inputs)
    depicted = painted.colour if isinstance(requested, ColourMatrixTemplate) else None
    path = workspace.scene_photo(name, depicted).path
    if not path.is_file():
        raise MissingError("Selected target photo is missing")
    if isinstance(requested, ColourMatrixTemplate) and image_size(path) != (
        inputs.photo.width,
        inputs.photo.height,
    ):
        raise PreparationRequiredError(
            "Shared colour photo dimensions differ from the main photo. "
            "Use matching photos or separate templates."
        )
    sources = _layer_sources(requested, depicted, painted.design)
    appearance = renderer.config.appearance
    with _unusable_files_need_preparation(ArtifactError):
        fits = PositionFits(workspace).requests(
            name, inputs, positioned_quads(saved.config, painted.boxes)
        )
        recall = _Recall(RememberedDigests(workspace) if remembered else None)
        identity = _prepared_cached_identity(
            workspace, manifest, _SceneFiles(path, sources, appearance, fits), recall
        )
    return _PreparedLookup(
        saved.revision, inputs, manifest, path, sources, appearance, identity, recall.used
    )


def _peek_prepared(
    workspace: Workspace,
    name: str,
    painted: SceneLayers,
    *,
    remembered: bool,
) -> CachedScene | None:
    saved, inputs, manifest = _verified_saved_template(workspace, name)
    found = _finish_prepared_lookup(
        workspace,
        name,
        saved,
        inputs,
        manifest,
        requested_config=None,
        painted=painted,
        remembered=remembered,
    )
    if found.identity is None:
        return None
    return CachedScene(
        found.identity,
        SceneCache(workspace),
        generation_id=found.manifest.generation_id,
        config_revision=found.revision,
        remembered=found.remembered,
    )


def _prepared_preview(
    workspace: Workspace,
    name: str,
    config: AnyTemplate | None,
    painted: SceneLayers,
    *,
    remembered: bool = False,
) -> RenderedScene:
    require_template(workspace, name)
    cache = SceneCache(workspace)
    # Decoded without the template's lock held: lease_scene takes it again and refuses inputs
    # that changed meanwhile.
    found = _prepared_lookup(workspace, name, config, painted, remembered=remembered)
    if found.identity is not None and (png := cache.read(found.identity)) is not None:
        return RenderedScene(
            png,
            found.identity,
            found.manifest.generation_id,
            found.revision,
            remembered=found.remembered,
        )
    base, photo_pixels = PIXEL_DIGESTS.decode_photo(found.path)
    layers = _layers(found.sources)
    _remember(workspace, found.path, [source for source, _ in found.sources])
    with (
        _unusable_files_need_preparation(ArtifactError),
        lease_scene(
            workspace,
            name,
            Composition(
                base, layers, found.appearance, photo_pixels=photo_pixels, boxes=painted.boxes
            ),
            expected=found.inputs,
        ) as scene,
    ):
        return RenderedScene(
            scene.encoded(cache), scene.identity, scene.manifest.generation_id, found.revision
        )


@contextmanager
def _unusable_files_need_preparation(*unusable: type[Exception]) -> Iterator[None]:
    """Prepared maps or evidence on disk that cannot be used are not a refusal
    of the request, but the same answer as preparation being needed."""
    try:
        yield
    except unusable as exc:
        raise PreparationRequiredError(str(exc)) from exc


@dataclass(frozen=True)
class _SceneFiles:
    photo: Path
    sources: list[tuple[Path, str | None]]
    appearance: MarigoldAppearance
    fits: Mapping[str | None, FitRequest]
    """The positioned layers' fits; a scene whose fit is not stored yet is
    not looked up, but leased, which fits it."""


def _prepared_cached_identity(
    workspace: Workspace,
    manifest: Manifest,
    files: _SceneFiles,
    recall: _Recall,
) -> str | None:
    sources = files.sources
    photo_pixels = recall.photo(files.photo)
    artwork = [recall.design(path) for path, _ in sources]
    if photo_pixels is None or None in artwork:
        return None
    stored = PositionFits(workspace)
    fits = {key: stored.read(request) for key, request in files.fits.items()}
    if None in fits.values():
        return None
    return prepared_scene_identity(
        map_content=scene_map_content(
            manifest.content_digest, {k: v for k, v in fits.items() if v is not None}
        ),
        placement_ids=[placement for _, placement in sources],
        artwork_digests=[digest for digest in artwork if digest is not None],
        photo_pixels=photo_pixels,
        appearance=files.appearance,
    )


def _layer_sources(
    config: AnyTemplate, colour: str | None, design: LayerDesign
) -> list[tuple[Path, str | None]]:
    sources = []
    for depicted, placement in scene_colours(config, colour):
        path = design(depicted)
        if path is not None:
            sources.append((path, placement))
    return sources


def _layers(sources: list[tuple[Path, str | None]]) -> list[PreparedLayer]:
    decoded: dict[Path, tuple[RGBA, str]] = {}
    layers = []
    for path, placement in sources:
        if path not in decoded:
            decoded[path] = PIXEL_DIGESTS.decode_design(path)
        artwork, digest = decoded[path]
        layers.append(PreparedLayer(artwork, placement, digest))
    return layers
