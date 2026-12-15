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
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any, Final

from etsy_listings.core.config.layers import LayerFile
from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.imaging.cutout import proof_design
from etsy_listings.core.layers import stickers
from etsy_listings.core.layers.components import (
    ComponentMissingError,
    read_component,
    used_components,
)
from etsy_listings.core.layers.context import ColourHex, LayerContext, layer_context
from etsy_listings.core.layers.files import read_layer_file
from etsy_listings.core.layers.fonts import font_file
from etsy_listings.core.layers.renderer import FontFile, Inspection, LayerRenderer, LayerScene
from etsy_listings.core.render.config import ColourMatrixTemplate
from etsy_listings.core.render.io import load_template_base
from etsy_listings.core.render.swatch import sample_swatch
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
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


def _components(workspace: Workspace, layers: LayerFile) -> list[dict[str, Any]]:
    used = sorted(used_components(layers))
    return [read_component(workspace, c).value.model_dump(mode="json") for c in used]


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


def _picture(workspace: Workspace, listing: str, src: str, context: LayerContext) -> Path:
    if src in context.proofs:
        return proof_design(context.assets[src], workspace.mockup_cutouts_dir())
    if src in context.assets:
        return context.assets[src]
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
        """``None`` when the layer file can't be read or a component it uses is gone: the
        structural checks (``check_layers``) report those."""
        workspace = self._workspace
        layers = read_layer_file(workspace.layer_file(self._listing, entry.id))
        if isinstance(layers, str):
            return None
        context = layer_context(workspace, self._listing, entry.id, colour_hex=self._colour_hex)
        scene = LayerScene(
            layers=[layer.model_dump(mode="json") for layer in layers.layers],
            components=[],
            context=context.context,
        )
        image = f"Image {position}"
        try:
            scene = replace(scene, components=_components(workspace, layers))
            found = inspect(workspace, self._renderer, scene)
        except ComponentMissingError:
            return None
        except UserFacingError as exc:
            failed = (f"{image}: {exc}",)
            return EntryLayers(entry, position, scene, Inspection([]), problems=failed)
        files = self._files(found, context)
        problems = [f"{image}: {issue['message']}." for issue in found.issues]
        problems += [f"{image}: {problem}." for problem in files.problems]
        return EntryLayers(
            entry, position, scene, found, files.assets, tuple(files.fonts), tuple(problems)
        )

    def _files(self, found: Inspection, context: LayerContext) -> _Files:
        files = _Files()
        for src in found.srcs:
            try:
                files.assets[src] = _picture(self._workspace, self._listing, src, context)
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
