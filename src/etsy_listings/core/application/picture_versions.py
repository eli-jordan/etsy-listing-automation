"""What each gallery mockup's picture depends on, as a token the pages put in its address: a
picture that changed has a new address, and any other edit to the listing leaves it alone."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path

from etsy_listings.core.config.listing_validation import TemplateInfo
from etsy_listings.core.config.media import CanvasMediaEntry, LayeredEntry, TemplateMediaEntry
from etsy_listings.core.layers.canvas import canvas_identity
from etsy_listings.core.layers.images import (
    BrokenLayers,
    DrawableLayers,
    ImageLayers,
    LayeredImages,
    digest,
)
from etsy_listings.core.render.config import LayerBoxes, scene_colours
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.workspace import Workspace

Printed = Callable[[TemplateMediaEntry, str | None], Path | None]
"""The file an entry prints on the layer that depicts a colour."""


@dataclass(frozen=True)
class PictureVersions:
    scene: str
    """The bare mockup's, or a canvas's blank picture's."""
    layered: str | None
    """The mockup's with its layers drawn over it; ``None`` for an image without layers."""


@dataclass(frozen=True)
class PictureInputs:
    templates: Mapping[str, TemplateInfo]
    printed: Printed
    boxes: Callable[[str], LayerBoxes]


def picture_versions(
    workspace: Workspace,
    entries: Iterable[LayeredEntry],
    inputs: PictureInputs,
    layers: LayeredImages,
) -> dict[str, PictureVersions]:
    """Each entry's, by id. No picture is decoded or drawn."""
    stamps: dict[Path | None, tuple[int | str, ...] | None] = {None: None}

    def stamp(path: Path | None) -> tuple[int | str, ...] | None:
        if path not in stamps:
            stamps[path] = _stamp(path)
        return stamps[path]

    found = {}
    for entry in entries:
        scene = (
            digest({"canvas": canvas_identity(entry.canvas)})
            if isinstance(entry, CanvasMediaEntry)
            else _scene_version(workspace, entry, inputs, stamp)
        )
        found[entry.id] = PictureVersions(scene, _layered_version(scene, layers.image(entry.id)))
    return found


def _scene_version(
    workspace: Workspace,
    entry: TemplateMediaEntry,
    inputs: PictureInputs,
    stamp: Callable[[Path | None], tuple[int | str, ...] | None],
) -> str:
    info = inputs.templates.get(entry.template)
    if info is None or info.config is None:
        return digest({"template": None})
    template = (
        workspace.template_config_file(entry.template),
        workspace.template_map_current(entry.template),
        workspace.scene_photo(entry.template, entry.colour).path,
    )
    printed = [
        inputs.printed(entry, colour) for colour, _ in scene_colours(info.config, entry.colour)
    ]
    boxes = inputs.boxes(entry.template)
    return digest(
        {
            "template": [stamp(path) for path in template],
            "printed": [stamp(path) for path in printed],
            "boxes": {at or "": [p.model_dump() for p in box] for at, box in boxes.items()},
        }
    )


def _layered_version(scene: str, image: ImageLayers) -> str | None:
    match image:
        case DrawableLayers():
            return digest({"scene": scene, **image.drawn()})
        case BrokenLayers(problems=problems):
            return digest({"scene": scene, "problems": problems})
        case _:
            return None


def _stamp(path: Path | None) -> tuple[int | str, ...] | None:
    if path is None:
        return None
    try:
        return file_version(path)
    except OSError:
        return None
