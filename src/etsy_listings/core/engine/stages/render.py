from __future__ import annotations

import os
import shutil
import tempfile
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from contextlib import contextmanager
from contextvars import copy_context
from dataclasses import dataclass, field, replace
from functools import cached_property, partial
from pathlib import Path
from typing import ClassVar, Literal, override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing, TemplateMediaEntry
from etsy_listings.core.config.listing_validation import NO_SAMPLES
from etsy_listings.core.config.media import (
    CanvasMediaEntry,
    CanvasShape,
    LayeredEntry,
    SampleChoice,
    SceneId,
    entry_scene,
    layered_entries,
)
from etsy_listings.core.config.settings import SettingsProblem
from etsy_listings.core.config.template_positions import layer_boxes
from etsy_listings.core.engine.change import Action, Verdict
from etsy_listings.core.engine.context import RunContext, Swatch
from etsy_listings.core.engine.lock import (
    HASH_PREFIX,
    Lockfile,
    canonical_hash,
    hash_bytes,
    hash_file,
    to_workspace_relative_posix,
)
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult, StageBlockedError
from etsy_listings.core.engine.stages.gates import (
    check_artwork,
    check_garment_profile_chosen,
    check_prepared_maps,
    check_render_photo,
    check_render_template,
    check_scene_colour,
    check_template_positions,
    resolved_design,
)
from etsy_listings.core.layers.canvas import blank_file, canvas_identity
from etsy_listings.core.layers.images import DrawableLayers, LayeredImages
from etsy_listings.core.layers.renderer import LayerRenderError
from etsy_listings.core.orders.samples import printed_proof, sample_facts
from etsy_listings.core.preparation.artifacts import ArtifactError, PreparationInputs
from etsy_listings.core.preparation.readiness import template_readiness
from etsy_listings.core.preparation.scene_cache import SceneCache, photo_digest, write_atomic
from etsy_listings.core.preparation.scenes import (
    Composition,
    PreparedLayer,
    lease_scene,
    plan_scene,
)
from etsy_listings.core.render.config import (
    AnyTemplate,
    BoundingBox,
    LayerBoxes,
    MarigoldAppearance,
    PhotoWarpRenderer,
    RenderConfig,
    scene_boxes,
    scene_colours,
    scene_layers,
)
from etsy_listings.core.render.identity import (
    PHOTO_WARP_PNG_COMPRESSION,
    artwork_identity,
    photo_warp_scene_identity,
)
from etsy_listings.core.render.io import (
    encode_png,
    load_design,
    load_template_base,
)
from etsy_listings.core.render.maps import DerivedMapCache
from etsy_listings.core.render.pipeline import Layer, render_scene
from etsy_listings.core.render.swatch import sample_swatch
from etsy_listings.core.render.types import RGB, RGBA
from etsy_listings.core.workspace.facts import template_info
from etsy_listings.core.workspace.template_state import TemplateLoaded, template_state
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import without_top_level_key

PREVIEW_WORKERS = 2
"""Maximum full-size preview renders in flight.

Rendering is CPU-heavy but each scene also holds several full-resolution image
arrays. Two workers materially shortens a multi-image plan without multiplying
peak memory by the size of a typical Etsy gallery.
"""


def _copy_preview(source: Path, target: Path) -> None:
    """Keeps ``source``. The temporary file sits beside ``target`` so
    ``os.replace`` stays atomic: a stop mid-copy never leaves a partial render."""
    target.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(
        dir=target.parent, prefix=f".{target.name}.", suffix=".tmp"
    )
    os.close(descriptor)
    temporary = Path(temporary_name)
    try:
        shutil.copyfile(source, temporary)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


@dataclass(frozen=True)
class ResolvedLayer:
    colour: str | None
    """A placement's own colour in a ``multiple`` scene, the scene's
    otherwise. Part of the recipe: a recoloured placement re-renders even when
    the geometry does not change."""
    design: Path
    design_hash: str
    """The layer's design identity (ADR-0053): a renamed file that prints the
    same bytes hashes the same."""
    bounding_box: BoundingBox
    """The template's own box, where every scene samples its swatch. A
    listing's position never moves it; Photo warp's homography targets the
    :class:`RenderConfig`'s box, which does."""
    placement_id: str | None = None


@dataclass(frozen=True)
class PhotoWarpRender:
    """One :class:`RenderConfig` per layer, in paint order: all of the
    template that decides its pixels besides the photo and artwork."""

    configs: tuple[RenderConfig, ...]

    @property
    def wants_height(self) -> bool:
        return any(cfg.displace.enabled for cfg in self.configs)

    @property
    def wants_luminance(self) -> bool:
        return any(cfg.shade.enabled for cfg in self.configs)


@dataclass(frozen=True)
class PreparedRender:
    inputs: PreparationInputs
    appearance: MarigoldAppearance
    identity: str
    map_content: str
    """Combined with each position fit's digest when the listing positions a
    layer, so only positioned scenes' lockfiles change."""
    boxes: LayerBoxes = field(default_factory=dict)
    """The listing's saved position, which ``apply()`` leases the fits for."""


SceneRender = PhotoWarpRender | PreparedRender
"""How one scene's pixels are made: the template's renderer, resolved."""


Draw = Callable[[Path], None]
"""Writes an image's picture to a path, whole or not at all."""


@dataclass(frozen=True)
class SceneWork:
    at_once: ClassVar[int] = PREVIEW_WORKERS
    scene: ClassVar[None] = None
    key: str
    template: str
    colour: str | None
    kind: str
    config_file: Path
    base_image: Path
    map_key: str
    """The colour for a colour-matrix scene (one photo, so one map, per
    colour), the template name otherwise."""
    layers: tuple[ResolvedLayer, ...]
    output: Path
    render: SceneRender
    template_hash: str
    """:func:`_template_hash` of its ``template.yaml``."""
    base_hash: str
    """sha256 of its photo: a colour-matrix template has one per colour."""
    entries: tuple[str, ...] = ()
    """The ids of the ``media:`` entries that show this scene; enters no hash."""

    def recipe(self) -> dict[str, object]:
        """No path enters: the template's and photo's bytes are hashed
        separately (ADR-0053, ADR-0054). Every lockfile records this as
        ``scene_config``, so changing its shape re-renders every listing."""
        match self.render:
            case PreparedRender(appearance=appearance, map_content=map_content):
                return {
                    "template": self.template,
                    "kind": self.kind,
                    "renderer": "marigold",
                    "map_content": map_content,
                    "appearance": appearance.model_dump(mode="json"),
                    "layers": [
                        {
                            "placement_id": layer.placement_id,
                            "design_hash": layer.design_hash,
                            "colour": layer.colour,
                        }
                        for layer in self.layers
                    ],
                }
            case PhotoWarpRender(configs=configs):
                return {
                    "template": self.template,
                    "kind": self.kind,
                    "layers": [
                        {
                            "colour": layer.colour,
                            "design_hash": layer.design_hash,
                            "render_config": cfg.canonical_json(),
                        }
                        for layer, cfg in zip(self.layers, configs, strict=True)
                    ],
                }

    def inputs(self, relative: Callable[[Path], str]) -> tuple[str, ...]:
        designs: dict[str, None] = {}
        for layer in self.layers:
            designs.setdefault(relative(layer.design), None)
        return (*designs, relative(self.config_file), relative(self.base_image))

    @cached_property
    def current_hash(self) -> str:
        match self.render:
            case PreparedRender(identity=identity):
                return identity
            case PhotoWarpRender():
                return canonical_hash(
                    {
                        "template": self.template,
                        "template_hash": self.template_hash,
                        "base_hash": self.base_hash,
                        "recipe": self.recipe(),
                    }
                )

    def preview_path(self, workspace: Workspace, listing: str) -> Path:
        return workspace.preview_file(
            listing, self.template, self.colour, _hash_token(self.current_hash)
        )

    @contextmanager
    def drawing(self, bench: _Bench) -> Iterator[Draw]:
        match self.render:
            case PhotoWarpRender() as photo_warp:
                yield partial(bench.draw_photo_warp, self, photo_warp)
            case PreparedRender() as prepared:
                try:
                    with self._leased(prepared, bench) as draw:
                        yield draw
                except ArtifactError as exc:
                    raise StageBlockedError(str(exc)) from exc

    @contextmanager
    def _leased(self, render: PreparedRender, bench: _Bench) -> Iterator[Draw]:
        workspace = bench.workspace
        layer_paths = [(layer.design, layer.placement_id) for layer in self.layers]
        planned = plan_scene(
            workspace,
            self.template,
            self.base_image,
            layer_paths,
            render.appearance,
            boxes=render.boxes,
            expected=render.inputs,
        )
        if planned.identity != render.identity:
            raise ArtifactError("Render inputs changed; plan the listing again")
        cache = SceneCache(workspace)
        cached_png = cache.read(planned.identity)
        if cached_png is not None:
            yield lambda target: write_atomic(target, cached_png)
            return
        base, photo_pixels = bench.photo_with_digest(self.base_image)
        composition = Composition(
            base=base,
            layers=[
                PreparedLayer(*bench.design_for_layer(layer.design, layer.placement_id))
                for layer in self.layers
            ],
            appearance=render.appearance,
            photo_pixels=photo_pixels,
            boxes=render.boxes,
        )
        with lease_scene(workspace, self.template, composition, expected=render.inputs) as scene:
            if scene.identity != render.identity:
                raise ArtifactError("Render inputs changed; plan the listing again")
            # Keyed by the identity lease_scene computed from the decoded pixels.
            yield lambda target: write_atomic(target, scene.encoded(cache))

    def swatches(self, bench: _Bench) -> tuple[Swatch, ...]:
        photo = bench.photo(self.base_image)
        return tuple(sample_swatch(photo, layer.bounding_box) for layer in self.layers)


@dataclass(frozen=True)
class CanvasBase:
    """What a canvas image's layers are drawn over: the blank picture of its shape, which has no
    render of its own and reads no file a seller can change."""

    shape: CanvasShape

    @property
    def key(self) -> str:
        return f"canvas/{self.shape}"

    def inputs(self, relative: Callable[[Path], str]) -> tuple[str, ...]:
        del relative
        return ()

    @property
    def current_hash(self) -> str:
        return canvas_identity(self.shape)


@dataclass(frozen=True)
class LayerWork:
    """One gallery entry's layers drawn over its scene, or over a blank canvas (technical
    design, *Render stage*): what Etsy gets for that image."""

    at_once: ClassVar[int] = 1
    key: str
    """``layers/<entry id>``."""
    entry_id: str
    scene: SceneWork | CanvasBase
    """The scene it draws over, or a canvas's blank picture."""
    layers: DrawableLayers
    drawn: dict[str, object]
    """``layers.drawn()`` as the stage resolved it; every hash comes from this one."""
    output: Path

    def inputs(self, relative: Callable[[Path], str]) -> tuple[str, ...]:
        files = dict.fromkeys(map(relative, self.layers.files()))
        return (*self.scene.inputs(relative), *files)

    @cached_property
    def current_hash(self) -> str:
        return canonical_hash({"scene_hash": self.scene.current_hash, **self.drawn})

    def preview_path(self, workspace: Workspace, listing: str) -> Path:
        return workspace.layer_preview_file(listing, self.entry_id, _hash_token(self.current_hash))

    @contextmanager
    def drawing(self, bench: _Bench) -> Iterator[Draw]:
        try:
            yield partial(self.layers.draw, bench.picture(self.scene))
        except LayerRenderError as exc:
            raise StageBlockedError(f"Image {self.layers.position}: {exc}") from exc

    def swatches(self, bench: _Bench) -> tuple[Swatch, ...]:
        del bench
        return ()


ImageWork = SceneWork | LayerWork
"""One picture to render. Both kinds answer the same questions, so every loop runs over both:
``key``, ``output``, ``inputs``, ``current_hash`` and ``preview_path`` (named by that hash);
``scene``, the one it is drawn over, whose picture must be ready first; ``at_once``, how many
previews may be drawn together; and ``drawing``, which checks what it draws from is still what
was planned, then yields how to draw it."""


def _layer_key(entry_id: str) -> str:
    return f"layers/{entry_id}"


@dataclass(frozen=True)
class RenderDesired:
    listing: str
    root: Path
    """Machine-specific, so it never enters a hash."""
    works: tuple[SceneWork, ...]  # first-seen media order, deduped
    previewed: frozenset[Path] = frozenset()
    """The outputs with a preview at their current hash, checked once by ``desired()``."""
    layers: tuple[LayerWork, ...] = ()
    """Entries with layers, in media order. Empty for a listing without layers, whose
    hashes and lockfile are then exactly what they were before layers existed (P3)."""

    @property
    def images(self) -> tuple[ImageWork, ...]:
        """Each scene before the layers drawn over it."""
        return (*self.works, *self.layers)

    @property
    def scenes(self) -> tuple[str, ...]:
        return tuple(work.key for work in self.works)

    @property
    def layer_keys(self) -> tuple[str, ...]:
        return tuple(work.key for work in self.layers)

    def relative(self, path: Path) -> str:
        return to_workspace_relative_posix(self.root, path)


def _hash_token(digest: str) -> str:
    """A colon is not a valid Windows filename character."""
    return digest.removeprefix(HASH_PREFIX)


def _hashes(images: Sequence[ImageWork]) -> dict[str, str]:
    return {image.key: image.current_hash for image in images}


RenderSceneState = Literal["cached", "stale", "missing"]


class RenderSceneSnapshot(BaseModel):
    """One scene's domain facts for the before/after review.

    ``state`` answers "would this scene's rendered output change, and is it
    even there" -- ``cached`` when neither is true, ``stale`` when the scene's
    own hash has moved since the last apply, ``missing`` when the file itself
    is absent (which wins over a hash comparison: a hash proves nothing about
    a file that was deleted). ``preview`` answers a different question --
    whether a full-size preview is already sitting in the cache for the
    *current* state, which is what tells a caller whether ``preview()`` has
    anything left to do for this scene.
    """

    model_config = ConfigDict(frozen=True, use_attribute_docstrings=True)

    scene: str
    template: str
    colour: str | None
    entries: tuple[str, ...] = ()
    """The ``media:`` entry ids (Etsy manifest refs) that show this scene."""
    state: RenderSceneState
    preview: bool
    scene_hash: str
    """The scene hash this plan computed, without its ``sha256:`` prefix: the
    name of this plan's preview file."""


class RenderLayerSnapshot(BaseModel):
    """One entry's layers, with a scene's ``state`` and ``preview`` meanings."""

    model_config = ConfigDict(frozen=True, use_attribute_docstrings=True)

    entry: str
    scene: str
    """The key of the scene it draws over."""
    state: RenderSceneState
    preview: bool
    layers_hash: str
    """Without its ``sha256:`` prefix: the name of this plan's preview file."""


class RenderSnapshot(BaseModel):
    """Every referenced scene, in media order -- what the before/after review
    needs and a ``Plan`` (changes only) cannot supply."""

    model_config = ConfigDict(frozen=True)

    scenes: tuple[RenderSceneSnapshot, ...]
    layers: tuple[RenderLayerSnapshot, ...] = ()


class RenderApplied(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    input_hash: str
    scenes: tuple[str, ...]
    scene_hashes: dict[str, str] = {}
    """Scene key -> its hash at the last apply. Defaulted so a
    lockfile without it decodes as having no record to compare against."""
    layers: tuple[str, ...] = ()
    layer_hashes: dict[str, str] = {}
    """Layer key -> its hash at the last apply; written only for a listing with
    layers, so other lockfiles keep their shape (P3)."""


@dataclass(frozen=True)
class RenderLive:
    rendered: dict[Path, str | None]
    """Each output of the last apply that is still on disk, and its hash then. By file, not by
    key: a template named ``layers`` shares its keys with entries' layers."""


def _state(live: RenderLive | None, image: ImageWork) -> RenderSceneState:
    if live is None or image.output not in live.rendered:
        return "missing"
    return "cached" if live.rendered[image.output] == image.current_hash else "stale"


def _to_render(desired: RenderDesired, live: RenderLive | None) -> list[ImageWork]:
    return [image for image in desired.images if _state(live, image) != "cached"]


def _scene_key(template: str, colour: str | None, sample: SampleChoice | None) -> str:
    # P3: stock keys are persisted lockfile identities; changing them re-renders the listing.
    if sample is None:
        return f"{template}/{colour}" if colour is not None else template
    return f"{template}/{colour or 'scene'}/{sample.id}-{sample.proof}"


def _render_path(workspace: Workspace, listing: str, scene: str) -> Path:
    template, *rest = scene.split("/")
    colour = rest[0] if rest else None
    sample = rest[1] if len(rest) > 1 else None
    return workspace.render_file(listing, template, colour, sample)


def entry_image(
    workspace: Workspace, listing: str, listing_cfg: Listing, entry: LayeredEntry
) -> Path:
    """What Etsy gets for ``entry``: its layers over its scene when it has layers, else the
    scene. A canvas is always its layers: a blank one never gets past the checks."""
    if entry.layers is not None or isinstance(entry, CanvasMediaEntry):
        return workspace.layer_render_file(listing, entry.id)
    return _render_path(workspace, listing, _scene_key(*entry_scene(entry, listing_cfg.kind)))


DesignFor = Callable[[str | None, str], tuple[Path, str] | Blocked]
"""``(depicted colour, template) -> (design file, its content hash)``, or the
refusal when that colour resolves to no file."""


def _layer_specs(
    template_cfg: AnyTemplate, colour: str | None
) -> list[tuple[str | None, str | None, BoundingBox]]:
    """``(depicted colour, placement ID, bounding box)`` per layer, in paint
    order -- the template's own geometry, whichever renderer draws it."""
    return [
        (depicted, placement, box)
        for (depicted, placement), box in zip(
            scene_colours(template_cfg, colour), scene_boxes(template_cfg), strict=True
        )
    ]


@dataclass(frozen=True)
class _SceneRef:
    template_name: str
    template_cfg: AnyTemplate
    template_hash: str
    colour: str | None
    boxes: LayerBoxes
    """The listing's saved position for this template (ADR-0058); empty
    renders the template's own boxes."""


def _resolve_layers(ref: _SceneRef, design_for: DesignFor) -> list[ResolvedLayer] | Blocked:
    layers = []
    for layer_colour, placement_id, box in _layer_specs(ref.template_cfg, ref.colour):
        design = design_for(layer_colour, ref.template_name)
        if isinstance(design, Blocked):
            return design
        path, digest = design
        layers.append(
            ResolvedLayer(
                colour=layer_colour,
                design=path,
                design_hash=digest,
                bounding_box=box,
                placement_id=placement_id,
            )
        )
    return layers


def _scene_render(
    workspace: Workspace, ref: _SceneRef, photo: Path, layers: Sequence[ResolvedLayer]
) -> SceneRender | Blocked:
    renderer = ref.template_cfg.renderer
    if isinstance(renderer, PhotoWarpRenderer):
        return PhotoWarpRender(
            configs=tuple(cfg for _, cfg in scene_layers(ref.template_cfg, ref.colour, ref.boxes))
        )
    appearance = renderer.config.appearance
    try:
        planned = plan_scene(
            workspace,
            ref.template_name,
            photo,
            [(layer.design, layer.placement_id) for layer in layers],
            appearance,
            boxes=ref.boxes,
        )
        return PreparedRender(
            inputs=planned.inputs,
            appearance=appearance,
            identity=planned.identity,
            map_content=planned.map_content,
            boxes=ref.boxes,
        )
    except ArtifactError as exc:
        return Blocked(str(exc))


def _resolve_scene(
    *,
    workspace: Workspace,
    listing: str,
    design_for: DesignFor,
    ref: _SceneRef,
    key: str,
) -> SceneWork | Blocked:
    template_name, colour = ref.template_name, ref.colour
    kind = ref.template_cfg.kind
    blocked = check_scene_colour(template_name, kind, colour)
    if blocked is not None:
        return blocked

    photo = workspace.scene_photo(template_name, colour)
    blocked = check_render_photo(template_name, colour, photo.path)
    if blocked is not None:
        return blocked

    layers = _resolve_layers(ref, design_for)
    if isinstance(layers, Blocked):
        return layers
    render = _scene_render(workspace, ref, photo.path, layers)
    if isinstance(render, Blocked):
        return render
    return SceneWork(
        key=key,
        template=template_name,
        colour=colour,
        kind=kind,
        config_file=workspace.template_config_file(template_name),
        base_image=photo.path,
        map_key=photo.map_key,
        layers=tuple(layers),
        output=_render_path(workspace, listing, key),
        render=render,
        template_hash=ref.template_hash,
        base_hash=hash_file(photo.path),
    )


def _referenced_scenes(listing_cfg: Listing) -> list[SceneId]:
    referenced: dict[SceneId, None] = {}
    for entry in listing_cfg.media:
        if isinstance(entry, TemplateMediaEntry):
            referenced.setdefault(entry_scene(entry, listing_cfg.kind), None)
    return list(referenced)


@dataclass(frozen=True)
class _Templates:
    configs: dict[str, AnyTemplate]
    hashes: dict[str, str]


def _template_hash(path: Path) -> str:
    return hash_bytes(without_top_level_key(path.read_bytes(), "labels"))


def _load_template(workspace: Workspace, template_name: str) -> tuple[AnyTemplate, str] | Blocked:
    config_path = workspace.template_config_file(template_name)
    blocked = check_render_template(template_name, config_path)
    if blocked is not None:
        return blocked
    digest = _template_hash(config_path)
    state = template_state(workspace, template_name)
    if not isinstance(state, TemplateLoaded):
        return Blocked(state.reason)
    return state.config, digest


def _load_templates(workspace: Workspace, referenced: list[SceneId]) -> _Templates | Blocked:
    templates = _Templates(configs={}, hashes={})
    for template_name, _, _ in referenced:
        if template_name in templates.configs:
            continue
        loaded = _load_template(workspace, template_name)
        if isinstance(loaded, Blocked):
            return loaded
        templates.configs[template_name], templates.hashes[template_name] = loaded
    return templates


def _check_template_inputs(
    workspace: Workspace, listing: str, listing_cfg: Listing, templates: _Templates
) -> Blocked | None:
    if listing_cfg.template_positions:
        settings = workspace.settings_or_problem()
        if isinstance(settings, SettingsProblem):
            return Blocked(settings.message)
        blocked = check_template_positions(
            listing_cfg, templates.configs, settings.template_positions, name=listing
        )
        if blocked is not None:
            return blocked
    for name, config in templates.configs.items():
        maps = template_readiness(workspace, name, config)
        blocked = check_prepared_maps(name, None if maps.can_render else maps.message)
        if blocked is not None:
            return blocked
    return None


class _DesignFiles:
    def __init__(
        self, workspace: Workspace, listing_cfg: Listing, profile: GarmentProfile, listing_dir: Path
    ) -> None:
        self._workspace = workspace
        self._listing_cfg = listing_cfg
        self._profile = profile
        self._listing_dir = listing_dir
        self._files: dict[str, tuple[Path, str]] = {}

    def __call__(self, colour: str | None, template: str) -> tuple[Path, str] | Blocked:
        ref = resolved_design(
            self._listing_cfg.design, colour, self._profile.colors, where=f"template {template!r}"
        )
        if isinstance(ref, Blocked):
            return ref
        if ref not in self._files:
            path = self._workspace.resolve_ref(ref, listing_dir=self._listing_dir)
            if not path.is_file():
                return Blocked(f"design file not found: {ref}")
            self._files[ref] = (path, hash_file(path))
        return self._files[ref]


class _SampleProofs:
    """A custom listing's designs: each gallery scene prints, on every layer, its sample's
    proof, cut off its key colour."""

    def __init__(self, workspace: Workspace, listing: str) -> None:
        self._workspace = workspace
        self._listing = listing
        self._files: dict[SampleChoice, tuple[Path, str] | Blocked] = {}

    def __call__(self, scene: str, sample: SampleChoice | None) -> DesignFor:
        printed = self._printed(sample, scene)
        return lambda _layer_colour, _template: printed

    def _printed(self, choice: SampleChoice | None, scene: str) -> tuple[Path, str] | Blocked:
        if choice is None:
            return Blocked(f"{scene}: no sample is chosen for this mockup")
        if choice not in self._files:
            try:
                path = printed_proof(self._workspace, self._listing, choice)
            except (OSError, ValueError) as exc:
                self._files[choice] = Blocked(f"{scene}: {exc}")
            else:
                self._files[choice] = (path, hash_file(path))
        return self._files[choice]


SceneDesigns = Callable[[str, SampleChoice | None], DesignFor]
"""``(scene key, sample) -> what that gallery scene's layers print``."""


def _scene_designs(
    workspace: Workspace, listing: str, listing_cfg: Listing, profile: GarmentProfile
) -> SceneDesigns:
    if listing_cfg.kind == "custom":
        return _SampleProofs(workspace, listing)
    design_for = _DesignFiles(workspace, listing_cfg, profile, workspace.listing_dir(listing))
    return lambda _scene, _sample: design_for


def _scene_entries(listing_cfg: Listing, scene: SceneId) -> tuple[str, ...]:
    return tuple(
        entry.id
        for entry in listing_cfg.media
        if isinstance(entry, TemplateMediaEntry) and entry_scene(entry, listing_cfg.kind) == scene
    )


def _resolve_scenes(
    workspace: Workspace,
    listing: str,
    listing_cfg: Listing,
    designs: SceneDesigns,
    templates: _Templates,
) -> list[SceneWork] | Blocked:
    works: list[SceneWork] = []
    for template_name, colour, sample in _referenced_scenes(listing_cfg):
        key = _scene_key(template_name, colour, sample)
        work = _resolve_scene(
            workspace=workspace,
            listing=listing,
            design_for=designs(key, sample),
            ref=_SceneRef(
                template_name,
                templates.configs[template_name],
                templates.hashes[template_name],
                colour,
                layer_boxes(listing_cfg.template_positions, template_name),
            ),
            key=key,
        )
        if isinstance(work, Blocked):
            return work
        works.append(
            replace(work, entries=_scene_entries(listing_cfg, (template_name, colour, sample)))
        )
    return works


def _resolve_layer_works(
    workspace: Workspace, listing: str, listing_cfg: Listing, works: Sequence[SceneWork]
) -> list[LayerWork] | Blocked:
    """``lifecycle.walk`` has already refused a listing whose layers have a problem, so one here
    came from an edit made since."""
    scenes = {work.key: work for work in works}
    images = LayeredImages(workspace, listing, listing_cfg)
    layer_works = []
    for position, entry in layered_entries(listing_cfg.media):
        layers = images.image(entry.id)
        if not isinstance(layers, DrawableLayers):
            return Blocked(f"Image {position}: its layers just changed. Plan again.")
        layer_works.append(
            LayerWork(
                key=_layer_key(entry.id),
                entry_id=entry.id,
                scene=(
                    CanvasBase(entry.canvas)
                    if isinstance(entry, CanvasMediaEntry)
                    else scenes[_scene_key(*entry_scene(entry, listing_cfg.kind))]
                ),
                layers=layers,
                drawn=layers.drawn(),
                output=workspace.layer_render_file(listing, entry.id),
            )
        )
    return layer_works


def _resolve_works(
    workspace: Workspace,
    listing: str,
    listing_cfg: Listing,
    designs: SceneDesigns,
    templates: _Templates,
) -> tuple[list[SceneWork], list[LayerWork]] | Blocked:
    works = _resolve_scenes(workspace, listing, listing_cfg, designs, templates)
    if isinstance(works, Blocked):
        return works
    layer_works = _resolve_layer_works(workspace, listing, listing_cfg, works)
    if isinstance(layer_works, Blocked):
        return layer_works
    return works, layer_works


@dataclass
class _Bench:
    """What one preview job or one whole apply draws with. ``designs`` memoises decoded artwork
    and its pixel identity, computed from the arrays composed."""

    workspace: Workspace
    listing: str
    previewing: bool
    designs: dict[Path, tuple[RGBA, str]] = field(default_factory=dict)
    _last_photo: tuple[Path, RGB, str] | None = None

    def picture(self, scene: SceneWork | CanvasBase) -> Path:
        """What layers are drawn over: the render apply has just written, or a preview's scene
        preview, which a scene whose render is current may not have; a canvas's blank picture."""
        if isinstance(scene, CanvasBase):
            return blank_file(self.workspace, scene.shape)
        preview = scene.preview_path(self.workspace, self.listing)
        return preview if self.previewing and preview.is_file() else scene.output

    def photo(self, path: Path) -> RGB:
        """Keeps only the last photo: each is a full-size array."""
        return self.photo_with_digest(path)[0]

    def photo_with_digest(self, path: Path) -> tuple[RGB, str]:
        if self._last_photo is None or self._last_photo[0] != path:
            base = load_template_base(path)
            self._last_photo = (path, base, photo_digest(base))
        return self._last_photo[1], self._last_photo[2]

    def design_for_layer(
        self, path: Path, placement_id: str | None
    ) -> tuple[RGBA, str | None, str]:
        pixels, digest = self._design(path)
        return pixels, placement_id, digest

    def _design(self, path: Path) -> tuple[RGBA, str]:
        if path not in self.designs:
            pixels = load_design(path)
            self.designs[path] = (pixels, artwork_identity(pixels))
        return self.designs[path]

    def draw_photo_warp(self, work: SceneWork, render: PhotoWarpRender, target: Path) -> None:
        base = self.photo(work.base_image)
        layers = [
            (cfg, *self._design(layer.design))
            for layer, cfg in zip(work.layers, render.configs, strict=True)
        ]
        identity = photo_warp_scene_identity(
            photo_pixels=photo_digest(base), layers=[(cfg, digest) for cfg, _, digest in layers]
        )

        def compose() -> bytes:
            map_cache = DerivedMapCache(self.workspace.template_derived_dir(work.template))
            image = render_scene(
                base,
                [Layer(design=design, cfg=cfg) for cfg, design, _ in layers],
                height=map_cache.height(work.map_key, base) if render.wants_height else None,
                luminance=(
                    map_cache.luminance(work.map_key, base) if render.wants_luminance else None
                ),
            )
            return encode_png(image, compression=PHOTO_WARP_PNG_COMPRESSION)

        write_atomic(target, SceneCache(self.workspace).get_or_compose(identity, compose))


def _draw_preview(image: ImageWork, bench: _Bench, target: Path) -> None:
    with image.drawing(bench) as draw:
        draw(target)


def _write_output(image: ImageWork, bench: _Bench) -> None:
    """Promotes the preview when there is one (ADR-0040), once ``drawing`` has made its checks."""
    preview = image.preview_path(bench.workspace, bench.listing)
    with image.drawing(bench) as draw:
        if preview.is_file():
            _copy_preview(preview, image.output)
        else:
            draw(image.output)


@dataclass
class _Previews:
    """Makes ``waiting``'s previews, each as soon as the scene it is drawn over is ready.
    ``on_ready`` and ``should_stop`` run on the caller's thread."""

    workspace: Workspace
    listing: str
    waiting: list[ImageWork]
    should_stop: Callable[[], bool]
    on_ready: Callable[[ImageWork], None]
    ready: list[ImageWork] = field(default_factory=list)
    _drawing: dict[Future[None], ImageWork] = field(default_factory=dict)
    _failure: BaseException | None = None

    def make(self) -> tuple[ImageWork, ...]:
        most = SceneWork.at_once + LayerWork.at_once
        with ThreadPoolExecutor(max_workers=most, thread_name_prefix="render-preview") as pool:
            self._start(pool)
            while self._drawing:
                finished, _ = wait(self._drawing, return_when=FIRST_COMPLETED)
                for future in finished:
                    self._finish(self._drawing.pop(future), future.exception())
                self._start(pool)
        if self._failure is not None:
            raise self._failure
        return tuple(self.ready)

    def _start(self, pool: ThreadPoolExecutor) -> None:
        for image in tuple(self.waiting):
            target = image.preview_path(self.workspace, self.listing)
            drawn = target.is_file()
            if not drawn and not self._can_draw(image):
                continue
            if self.should_stop():
                self.waiting.clear()
                return
            self.waiting.remove(image)
            if drawn:
                self._announce(image)
            else:
                bench = _Bench(self.workspace, self.listing, previewing=True)
                drawing = pool.submit(copy_context().run, _draw_preview, image, bench, target)
                self._drawing[drawing] = image

    def _can_draw(self, image: ImageWork) -> bool:
        drawing = self._drawing.values()
        if image.scene in (*self.waiting, *drawing):
            return False
        return sum(type(other) is type(image) for other in drawing) < image.at_once

    def _finish(self, image: ImageWork, failure: BaseException | None) -> None:
        """Layers that fail wait for the scenes to finish, whose previews don't need them."""
        if failure is None:
            self._announce(image)
        elif isinstance(image, SceneWork):
            raise failure
        else:
            self._failure = failure
            self.waiting = [other for other in self.waiting if isinstance(other, SceneWork)]

    def _announce(self, image: ImageWork) -> None:
        self.ready.append(image)
        self.on_ready(image)


class RenderStage(Stage[RenderDesired, RenderApplied, RenderLive]):
    name = "render"
    local = True
    group: str | None = None
    applied_model = RenderApplied

    @override
    def desired(
        self, ctx: RunContext, listing: str, applied: RenderApplied | None
    ) -> RenderDesired | Blocked:
        del applied
        workspace = ctx.workspace
        listing_cfg = workspace.load_listing(listing)
        blocked = check_garment_profile_chosen(listing_cfg.garment_profile)
        if blocked is not None:
            return blocked
        profile = workspace.load_garment_profile(listing_cfg.garment_profile)

        referenced = _referenced_scenes(listing_cfg)
        templates = _load_templates(workspace, referenced)
        if isinstance(templates, Blocked):
            return templates

        blocked = _check_template_inputs(workspace, listing, listing_cfg, templates)
        if blocked is not None:
            return blocked

        blocked = check_artwork(
            listing_cfg,
            profile,
            {
                name: template_info(workspace, name, config)
                for name, config in templates.configs.items()
            },
            sample_facts(workspace, listing) if listing_cfg.kind == "custom" else NO_SAMPLES,
        )
        if blocked is not None:
            return blocked

        designs = _scene_designs(workspace, listing, listing_cfg, profile)
        resolved = _resolve_works(workspace, listing, listing_cfg, designs, templates)
        if isinstance(resolved, Blocked):
            return resolved
        works, layer_works = resolved

        desired = RenderDesired(
            listing=listing, root=workspace.root, works=tuple(works), layers=tuple(layer_works)
        )
        # ADR-0040: checked here because `snapshot()` has no workspace to ask.
        previewed = frozenset(
            image.output
            for image in desired.images
            if image.preview_path(workspace, listing).is_file()
        )
        return replace(desired, previewed=previewed)

    @override
    def read_live(
        self, ctx: RunContext, listing: str, lock: Lockfile, applied: RenderApplied | None
    ) -> RenderLive | None:
        """A stat per scene, not a re-hash: ``plan --all`` must not read every
        rendered PNG. The ``outputs`` axis compares bytes at upload time."""
        del lock
        if applied is None:
            return None
        recorded = {
            _render_path(ctx.workspace, listing, scene): applied.scene_hashes.get(scene)
            for scene in applied.scenes
        } | {
            ctx.workspace.layer_render_file(listing, key.partition("/")[2]): (
                applied.layer_hashes.get(key)
            )
            for key in applied.layers
        }
        return RenderLive({out: digest for out, digest in recorded.items() if out.is_file()})

    @override
    def plan(
        self, desired: RenderDesired, applied: RenderApplied | None, live: RenderLive | None
    ) -> Verdict:
        changed = self._changed(desired, applied)
        if changed is not None:
            return Verdict.work(changed, actions=self._actions(desired, missing=()))
        assert applied is not None

        missing = [
            work.output
            for work in desired.images
            if live is not None and work.output not in live.rendered
        ]
        if missing:
            noun = "file" if len(missing) == 1 else "files"
            return Verdict.work(
                f"{len(missing)} rendered {noun} missing from the cache",
                actions=self._actions(desired, missing),
            )
        return Verdict.no_work()

    def _changed(self, desired: RenderDesired, applied: RenderApplied | None) -> str | None:
        if applied is None:
            return "no previous render"
        if applied.input_hash != self._input_hash(desired):
            return "design or template changed"
        if applied.scenes != desired.scenes:
            return "referenced scenes changed"
        if applied.layers != desired.layer_keys:
            return "images with layers changed"
        return None

    def _actions(self, desired: RenderDesired, missing: Sequence[Path]) -> tuple[Action, ...]:
        relative = desired.relative
        return tuple(
            Action(
                description=f"render {work.key}",
                inputs=work.inputs(relative),
                outputs=(relative(work.output),),
                missing_outputs=(relative(work.output),) if work.output in missing else (),
            )
            for work in desired.images
        )

    @override
    def snapshot(self, desired: RenderDesired, live: RenderLive | None) -> RenderSnapshot:
        return RenderSnapshot(
            scenes=tuple(
                RenderSceneSnapshot(
                    scene=work.key,
                    template=work.template,
                    colour=work.colour,
                    entries=work.entries,
                    state=_state(live, work),
                    preview=work.output in desired.previewed,
                    scene_hash=_hash_token(work.current_hash),
                )
                for work in desired.works
            ),
            layers=tuple(
                RenderLayerSnapshot(
                    entry=work.entry_id,
                    scene=work.scene.key,
                    state=_state(live, work),
                    preview=work.output in desired.previewed,
                    layers_hash=_hash_token(work.current_hash),
                )
                for work in desired.layers
            ),
        )

    @override
    def rewrites(
        self, ctx: RunContext, desired: RenderDesired, live: RenderLive | None
    ) -> dict[Path, Path | None]:
        """A ``cached`` image is left out: apply rewrites it with the bytes
        already on disk. The preview is the exact file apply copies
        (ADR-0040)."""
        previews = {
            image.output: image.preview_path(ctx.workspace, desired.listing)
            for image in _to_render(desired, live)
        }
        return {out: preview if preview.is_file() else None for out, preview in previews.items()}

    def preview(
        self,
        ctx: RunContext,
        desired: RenderDesired,
        live: RenderLive | None,
        *,
        should_stop: Callable[[], bool] = lambda: False,
        on_ready: Callable[[ImageWork], None] = lambda _image: None,
    ) -> tuple[ImageWork, ...]:
        """``should_stop`` is checked before each image starts; work in flight
        finishes, leaving no half-written file. ``on_ready`` fires on this
        thread as each file becomes available."""
        waiting = _to_render(desired, live)
        ready = _Previews(ctx.workspace, desired.listing, waiting, should_stop, on_ready).make()
        ctx.workspace.prune_previews(
            desired.listing,
            {image.preview_path(ctx.workspace, desired.listing) for image in desired.images},
        )
        return ready

    @override
    def apply(
        self,
        ctx: RunContext,
        desired: RenderDesired,
        applied: RenderApplied | None = None,
        live: RenderLive | None = None,
        lock: Lockfile | None = None,
    ) -> StageApplyResult:
        bench = _Bench(ctx.workspace, desired.listing, previewing=False)
        outputs: dict[str, str] = {}
        for image in desired.images:
            _write_output(image, bench)
            outputs[desired.relative(image.output)] = hash_file(image.output)
            ctx.emit(f"rendered {image.key}", swatches=image.swatches(bench))
        return StageApplyResult(applied=self._applied(desired), outputs=outputs)

    def _applied(self, desired: RenderDesired) -> dict[str, object]:
        document: dict[str, object] = {
            "input_hash": self._input_hash(desired),
            "scene_config": {work.key: work.recipe() for work in desired.works},
            "scenes": list(desired.scenes),
            "scene_hashes": _hashes(desired.works),
        }
        if desired.layers:
            document["layers"] = list(desired.layer_keys)
            document["layer_hashes"] = _hashes(desired.layers)
        return document

    @override
    def review_hash(self, desired: RenderDesired) -> str:
        return self._input_hash(desired)

    @staticmethod
    def _input_hash(desired: RenderDesired) -> str:
        works = desired.works
        payload: dict[str, object]
        if any(isinstance(work.render, PreparedRender) for work in works):
            payload = {"scenes": _hashes(works)}
        else:
            payload = {
                "template_hash": {work.template: work.template_hash for work in works},
                "base_hash": {work.key: work.base_hash for work in works},
                "scene_config": {work.key: work.recipe() for work in works},
            }
        if desired.layers:
            # Only then: a listing without layers keeps the hash it had before layers (P3).
            payload["layers"] = _hashes(desired.layers)
        return canonical_hash(payload)
