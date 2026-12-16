"""Uploading a file to the shop-wide ``common-media/`` (technical design, *API*; the
gallery-overlays design's *Uploads to common-media*). A taken name asks before overwriting: the
refusal suggests a free name and names the listings using the file, so the seller sees what a
replace would change."""

from __future__ import annotations

from pathlib import Path, PurePosixPath

from etsy_listings.core.application.uploads import picture_format, plain_stem
from etsy_listings.core.config.media import IMAGE_EXTENSIONS, VIDEO_EXTENSIONS
from etsy_listings.core.config.slug import allocate
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.layers.files import LayerFiles
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import names_value


class CommonMediaTakenError(ConflictError):
    def __init__(
        self, name: str, suggestion: str, used_by: list[str], components: list[str]
    ) -> None:
        super().__init__(f"common-media/{name} already holds another file")
        self.name = name
        self.suggestion = suggestion
        """The first free ``<stem>-N<ext>``, N from 2."""
        self.used_by = used_by
        """The listings whose ``listing.yaml`` or images' layers name it."""
        self.components = components
        """The graphic components whose files name it: replacing it changes them too, and every
        image using them."""


def save_common_media(
    workspace: Workspace, name: str, payload: bytes, *, overwrite: bool = False
) -> Path:
    """Writes ``common-media/<name>``. The same bytes again is no clash."""
    stem, suffix = plain_stem(name), PurePosixPath(name).suffix
    if suffix.lower() in IMAGE_EXTENSIONS:
        picture_format(payload)
    elif suffix.lower() not in VIDEO_EXTENSIONS:
        raise RefusedError(
            f"{name} can't be uploaded: a picture must be {_either(IMAGE_EXTENSIONS)},"
            f" and a video {_either(VIDEO_EXTENSIONS)}"
        )
    path = workspace.common_media_file(name)
    if path.is_file() and not overwrite and path.read_bytes() != payload:
        raise CommonMediaTakenError(
            name,
            allocate(stem, _stems(path.parent, suffix)) + suffix,
            listings_using(workspace, name),
            components_using(workspace, name),
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, payload)
    return path


def _either(extensions: tuple[str, ...]) -> str:
    return f"{', '.join(extensions[:-1])} or {extensions[-1]}"


def _stems(folder: Path, suffix: str) -> list[str]:
    return [path.stem for path in folder.iterdir() if path.suffix.lower() == suffix.lower()]


def listings_using(workspace: Workspace, name: str) -> list[str]:
    """Listings whose ``listing.yaml`` or images' layers name ``common-media/<name>``, wherever a
    ref can sit: media, design, a layer's src, a copy's value or a field."""
    by_layers = {image.listing for image in LayerFiles(workspace).using_picture(_ref(name))}
    return [
        listing
        for listing in workspace.listing_names()
        if listing in by_layers or _names(name, workspace.listing_file(listing))
    ]


def components_using(workspace: Workspace, name: str) -> list[str]:
    """Graphic components whose file names ``common-media/<name>``: a variable's default or an
    element's src. Replacing the file changes them, and every image with a copy of them."""
    return [
        component
        for component in workspace.graphic_component_ids()
        if _names(name, workspace.graphic_component_file(component))
    ]


def _ref(name: str) -> str:
    return f"{layout.COMMON_MEDIA_DIR}/{name}"


def _names(name: str, path: Path) -> bool:
    try:
        return names_value(read_bytes_retrying(path), _ref(name))
    except FileNotFoundError:
        return False
