"""What a local listing check reads off the workspace, once per request.

Entries outlive the request until their files change, so readiness here is advisory and the
render stage asks again before it acts."""

from __future__ import annotations

from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from functools import partial
from pathlib import Path

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import TemplateInfo
from etsy_listings.core.config.media import ProbeFailure, VideoFacts, media_kind
from etsy_listings.core.config.settings import Settings, SettingsProblem
from etsy_listings.core.render.config import (
    AnyTemplate,
    ColourMatrixTemplate,
    MultipleTemplate,
)
from etsy_listings.core.single_flight import SingleFlight
from etsy_listings.core.telemetry import timed
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.file_version import TreeVersion, file_version, tree_version
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.video import probe_video
from etsy_listings.core.workspace.workspace import InvalidNameError, InvalidRefError, Workspace

_TEMPLATE_INFO: BoundedCache[tuple[str, str, TreeVersion], tuple[TemplateInfo | None]] = (
    BoundedCache(256)
)
"""(workspace root, template, its directory's version) -> its entry, or
``None`` for one that will not load. Boxed in a tuple because the cache reads
a bare ``None`` as a miss."""

_TemplateScan = tuple[dict[str, TemplateInfo], tuple[tuple[str, TreeVersion], ...]]
_TEMPLATE_SCANS: SingleFlight[str, _TemplateScan] = SingleFlight()
"""Per workspace root, so simultaneous requests walk the template folders once."""

TEMPLATE_READINESS_SKIP_DIRS = frozenset(
    {
        f"{layout.RENDERER_DIR}/{layout.DERIVED_DIR}",
        f"{layout.RENDERER_DIR}/{layout.MAPS_DIR}/{layout.MAP_STAGING_DIR}",
    }
)
"""What a template's kind, colours and map readiness never read: derived previews, and maps
still being written (readiness reads the current generation only)."""
_GATHER_WORKERS = 8

_PROBES: BoundedCache[tuple[str, tuple[int | str, ...]], VideoFacts | ProbeFailure] = BoundedCache(
    512
)
"""(path, file version) -> its probe."""


SceneFiles = tuple[tuple[int | str, ...] | None, ...]


def _version_if_there(path: Path) -> tuple[int | str, ...] | None:
    try:
        return file_version(path)
    except OSError:
        return None


class WorkspaceFacts:
    def __init__(
        self,
        workspace: Workspace,
        *,
        garment_profile_names: tuple[str, ...],
        templates: Mapping[str, TemplateInfo],
        templates_token: tuple[tuple[str, TreeVersion], ...] = (),
    ) -> None:
        self._workspace = workspace
        self.garment_profile_names = garment_profile_names
        self.templates = templates
        self.templates_token = templates_token
        self._profiles: dict[str, GarmentProfile | None] = {}
        self._probes: dict[Path, VideoFacts | ProbeFailure] = {}
        self._scene_files: dict[tuple[str, str | None], SceneFiles] = {}
        self._settings: Settings | SettingsProblem | None = None

    def settings(self) -> Settings | SettingsProblem:
        if self._settings is None:
            self._settings = self._workspace.settings_or_problem()
        return self._settings

    def scene_files(self, template: str, colour: str | None) -> SceneFiles:
        """The versions of the files a template's bare scene is drawn from: its settings, its maps
        and its photo."""
        scene = template, colour
        if scene not in self._scene_files:
            workspace = self._workspace
            self._scene_files[scene] = (
                _version_if_there(workspace.template_config_file(template)),
                _version_if_there(workspace.template_map_current(template)),
                _version_if_there(workspace.scene_photo(template, colour).path),
            )
        return self._scene_files[scene]

    @classmethod
    @timed("facts.gather")
    def gather(cls, workspace: Workspace) -> WorkspaceFacts:
        templates, token = _TEMPLATE_SCANS.run(
            str(workspace.root).casefold(), partial(_template_info_map, workspace)
        )
        return cls(
            workspace,
            garment_profile_names=tuple(workspace.garment_profile_names()),
            templates=dict(templates),
            templates_token=token,
        )

    @classmethod
    def for_files(cls, workspace: Workspace) -> WorkspaceFacts:
        return cls(workspace, garment_profile_names=(), templates={})

    def garment_profile(self, name: str) -> GarmentProfile | None:
        """``None`` both for a profile that will not load and for a name that cannot name a file
        (``""`` or more than one path segment), so a bad stored value is a listing issue rather
        than a 400. A broken profile still appears in :attr:`garment_profile_names`."""
        if name not in self._profiles:
            self._profiles[name] = self._load_garment_profile(name)
        return self._profiles[name]

    def videos(self, listing: Listing, listing_dir: Path) -> dict[str, VideoFacts | ProbeFailure]:
        result: dict[str, VideoFacts | ProbeFailure] = {}
        for entry in listing.media:
            if not isinstance(entry, str) or media_kind(entry) != "video":
                continue
            try:
                path = self._workspace.resolve_ref(entry, listing_dir=listing_dir)
            except InvalidRefError as exc:
                result[entry] = ProbeFailure(f"cannot be used: {exc.detail}")
                continue
            result[entry] = self.video(path)
        return result

    def video(self, path: Path) -> VideoFacts | ProbeFailure:
        if path not in self._probes:
            self._probes[path] = _remembered_probe(path)
        return self._probes[path]

    def _load_garment_profile(self, name: str) -> GarmentProfile | None:
        try:
            return self._workspace.load_garment_profile(name)
        except (ConfigLoadError, InvalidNameError):
            return None


def _template_info_map(workspace: Workspace) -> _TemplateScan:
    """Calibrated templates only: an uncalibrated, renamed or deleted one has no kind to compare and
    is skipped."""
    root = str(workspace.root).casefold()
    versions = [
        (name, tree_version(workspace.template_dir(name), skip_dirs=TEMPLATE_READINESS_SKIP_DIRS))
        for name in workspace.template_names()
    ]
    found: dict[str, TemplateInfo | None] = {}
    misses: list[tuple[str, tuple[str, str, TreeVersion]]] = []
    for name, version in versions:
        key = (root, name, version)
        cached = _TEMPLATE_INFO.get(key)
        if cached is not None:
            found[name] = cached[0]
        else:
            misses.append((name, key))
    if len(misses) > 1:
        _fill_parallel(workspace, misses, found)
    elif misses:
        name, key = misses[0]
        (found[name],) = _TEMPLATE_INFO.get_or_compute(
            key, partial(_read_template_info, workspace, name)
        )
    result = {name: info for name, _ in versions if (info := found.get(name)) is not None}
    return result, tuple(versions)


def _fill_parallel(
    workspace: Workspace,
    misses: list[tuple[str, tuple[str, str, TreeVersion]]],
    found: dict[str, TemplateInfo | None],
) -> None:
    def load(item: tuple[str, tuple[str, str, TreeVersion]]) -> tuple[str, TemplateInfo | None]:
        name, key = item
        (info,) = _TEMPLATE_INFO.get_or_compute(key, partial(_read_template_info, workspace, name))
        return name, info

    with ThreadPoolExecutor(max_workers=min(_GATHER_WORKERS, len(misses))) as pool:
        found.update(pool.map(load, misses))


def _read_template_info(workspace: Workspace, name: str) -> tuple[TemplateInfo | None]:
    config = template_state(workspace, name).config
    if config is None:
        return (None,)
    info = template_info(workspace, name, config)
    from etsy_listings.core.preparation.readiness import (  # noqa: PLC0415 -- cycle: readiness imports core.workspace
        template_readiness,
    )

    maps = template_readiness(workspace, name, config)
    if not maps.can_render:
        info = replace(info, preparation_error=maps.message)
    return (info,)


def _remembered_probe(path: Path) -> VideoFacts | ProbeFailure:
    try:
        version = file_version(path)
    except OSError:
        return probe_video(path)
    return _PROBES.get_or_compute((str(path).casefold(), version), partial(probe_video, path))


def template_info(workspace: Workspace, name: str, config: AnyTemplate) -> TemplateInfo:
    if isinstance(config, ColourMatrixTemplate):
        colours = frozenset(workspace.template_colours(name))
    elif isinstance(config, MultipleTemplate):
        colours = frozenset(p.colour for p in config.placements if p.colour)
    else:
        colours = frozenset({config.colour}) if config.colour else frozenset()
    return TemplateInfo(kind=config.kind, colours=colours, config=config)
