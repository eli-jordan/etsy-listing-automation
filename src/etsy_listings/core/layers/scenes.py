"""One gallery entry's layers made ready to draw: its layer file, the components it uses and its
layer context, what the core finds wrong with them, and the picture and font files they draw
(technical design, *Render stage*, *Validation*).

Python never evaluates a reference (technical design, *Principle*): the worker's ``issues``
answer says which pictures and fonts the resolved layers use and what they resolve to. That
answer is cached in ``.cache/layers/issues/<hash>.json``, keyed by everything it reads, so an
unchanged listing validates and plans without starting Node.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final

from etsy_listings.core.config.layers import ComponentCopy, LayerFile, layer_ref_entry
from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers import stickers
from etsy_listings.core.layers.components import read_component
from etsy_listings.core.layers.context import ColourHex, layer_context
from etsy_listings.core.layers.files import parse_layers_bytes, read_versioned
from etsy_listings.core.layers.fonts import font_file
from etsy_listings.core.layers.renderer import FontFile, Inspection, LayerRenderer, LayerScene
from etsy_listings.core.render.config import ColourMatrixTemplate
from etsy_listings.core.render.io import load_template_base
from etsy_listings.core.render.swatch import sample_swatch
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.revisions import ABSENT_REVISION
from etsy_listings.core.workspace.template_state import TemplateLoaded, template_state
from etsy_listings.core.workspace.workspace import InvalidRefError, Workspace

LAYERS_REVISION: Final = 1
"""Part of every layer hash and inspection key: bump it when what Python sends the renderer
changes shape, so every layered image re-renders once."""


def digest(document: object) -> str:
    """A sha256 over canonical JSON, without a prefix: it names cache files."""
    canonical = json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class EntryLayers:
    """One entry's layers, ready to draw, or the problems that stop them."""

    entry: TemplateMediaEntry
    position: int
    """The entry's gallery position, counted from 1, which every message names."""
    scene: LayerScene
    inspection: Inspection
    assets: Mapping[str, Path] = field(default_factory=dict)
    """Each picture the resolved layers draw, mapped to its file."""
    fonts: tuple[FontFile, ...] = ()
    problems: tuple[str, ...] = ()
    """``Image N: …`` messages; any one blocks deploy (P7)."""


def _scene_colour_hex(workspace: Workspace) -> ColourHex:
    """The garment's shade on a colour-matrix template's photo, sampled where it prints, as
    the layer context route gives the editor."""
    found: dict[tuple[str, str], str | None] = {}

    def colour_hex(template: str, colour: str) -> str | None:
        if (template, colour) not in found:
            found[template, colour] = _sampled(workspace, template, colour)
        return found[template, colour]

    return colour_hex


def _sampled(workspace: Workspace, template: str, colour: str) -> str | None:
    state = template_state(workspace, template)
    if not isinstance(state, TemplateLoaded) or not isinstance(state.config, ColourMatrixTemplate):
        return None
    photo = workspace.scene_photo(template, colour).path
    if not photo.is_file():
        return None
    red, green, blue = sample_swatch(load_template_base(photo), state.config.bounding_box)
    return f"#{red:02x}{green:02x}{blue:02x}"


def layered_entries(media: object) -> list[tuple[int, TemplateMediaEntry]]:
    """``(gallery position, entry)`` for each mockup entry with layers."""
    entries = media if isinstance(media, list | tuple) else []
    return [
        (position, entry)
        for position, entry in enumerate(entries, start=1)
        if isinstance(entry, TemplateMediaEntry) and entry.layers is not None
    ]


def _layer_file(workspace: Workspace, listing: str, entry: TemplateMediaEntry) -> LayerFile | None:
    entry_id = layer_ref_entry(entry.layers or "")
    if entry_id is None:
        return None
    path = workspace.layer_file(listing, entry_id)
    data, version = read_versioned(path)
    if version == ABSENT_REVISION:
        return None
    try:
        return parse_layers_bytes(path, data)
    except UserFacingError:
        return None


def _components(workspace: Workspace, layers: LayerFile) -> list[dict[str, Any]] | None:
    used = sorted({layer.component for layer in layers.layers if isinstance(layer, ComponentCopy)})
    if any(not workspace.graphic_component_file(c).is_file() for c in used):
        return None
    try:
        return [read_component(workspace, c).value.model_dump(mode="json") for c in used]
    except UserFacingError:
        return None


def inspect(workspace: Workspace, renderer: LayerRenderer, scene: LayerScene) -> Inspection:
    """The worker's ``issues`` answer for ``scene``, from the cache when it has it."""
    key = digest(
        {"scene": scene.request(), "renderer": renderer.identity(), "revision": LAYERS_REVISION}
    )
    path = workspace.layer_issues_file(key)
    try:
        return Inspection.of(json.loads(read_bytes_retrying(path)))
    except (FileNotFoundError, ValueError):
        pass
    found = renderer.inspect(scene)
    write_json_atomic(path, found.document())
    return found


def _picture(workspace: Workspace, listing: str, src: str, assets: Mapping[str, Path]) -> Path:
    if src in assets:
        return assets[src]
    if src.startswith(stickers.PREFIX):
        sticker = stickers.sticker_src_file(src)
        if sticker is None:
            raise UserFacingError(f"the sticker {src} isn't bundled with the app")
        return sticker
    try:
        path = workspace.resolve_ref(src, listing_dir=workspace.listing_dir(listing))
    except InvalidRefError:
        path = None
    if path is None or not path.is_file():
        raise UserFacingError(f"the picture {src} isn't in the workspace")
    return path


@dataclass
class _Files:
    """The picture and font files an inspection names, and why any is missing."""

    assets: dict[str, Path] = field(default_factory=dict)
    fonts: list[FontFile] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


class EntryPreparer:
    """Prepares one listing's layered entries; validation and the render stage share it."""

    def __init__(
        self,
        workspace: Workspace,
        listing: str,
        renderer: LayerRenderer,
        *,
        colour_hex: ColourHex | None = None,
    ) -> None:
        self._workspace = workspace
        self._listing = listing
        self._renderer = renderer
        self._colour_hex = colour_hex or _scene_colour_hex(workspace)

    def __call__(self, position: int, entry: TemplateMediaEntry) -> EntryLayers | None:
        """``None`` when the layer file or a component it uses can't be read: the structural
        checks (``check_layers``) report those."""
        workspace = self._workspace
        layers = _layer_file(workspace, self._listing, entry)
        components = None if layers is None else _components(workspace, layers)
        if layers is None or components is None:
            return None
        context = layer_context(workspace, self._listing, entry.id, colour_hex=self._colour_hex)
        scene = LayerScene(
            layers=[layer.model_dump(mode="json") for layer in layers.layers],
            components=components,
            context=context.context,
        )
        image = f"Image {position}"
        try:
            found = inspect(workspace, self._renderer, scene)
        except UserFacingError as exc:
            failed = (f"{image}: {exc}",)
            return EntryLayers(entry, position, scene, Inspection([]), problems=failed)
        files = self._files(found, context.assets)
        problems = [f"{image}: {issue['message']}." for issue in found.issues]
        problems += [f"{image}: {problem}." for problem in files.problems]
        return EntryLayers(
            entry, position, scene, found, files.assets, tuple(files.fonts), tuple(problems)
        )

    def _files(self, found: Inspection, assets: Mapping[str, Path]) -> _Files:
        files = _Files()
        for src in found.srcs:
            try:
                files.assets[src] = _picture(self._workspace, self._listing, src, assets)
            except UserFacingError as exc:
                files.problems.append(str(exc))
        for family, weight in found.fonts:
            try:
                path = font_file(self._workspace, family, weight)
            except UserFacingError as exc:
                files.problems.append(str(exc))
            else:
                files.fonts.append(FontFile(family, weight, path))
        return files
