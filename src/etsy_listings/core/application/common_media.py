"""Uploading a file to the shop-wide ``common-media/`` (technical design, *API*; the
gallery-overlays design's *Uploads to common-media*). A taken name asks before overwriting: the
refusal suggests a free name and names the listings using the file, so the seller sees what a
replace would change."""

from __future__ import annotations

import re
from io import BytesIO
from pathlib import Path, PurePosixPath

from PIL import Image, UnidentifiedImageError

from etsy_listings.core.config.media import IMAGE_EXTENSIONS, VIDEO_EXTENSIONS
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace


class CommonMediaTakenError(ConflictError):
    def __init__(
        self, name: str, suggestion: str, used_by: list[str], components: list[str]
    ) -> None:
        super().__init__(f"common-media/{name} already holds another file")
        self.name = name
        self.suggestion = suggestion
        """The first free ``<stem>-N<ext>``, N from 2."""
        self.used_by = used_by
        """The listings whose ``listing.yaml`` or layer files name it."""
        self.components = components
        """The graphic components whose files name it: replacing it changes them too, and every
        image using them."""


def save_common_media(
    workspace: Workspace, filename: str, payload: bytes, *, overwrite: bool = False
) -> Path:
    """Writes ``common-media/<filename>``. The same bytes again is no clash."""
    name = _plain_name(filename)
    suffix = PurePosixPath(name).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        _check_picture(name, payload)
    path = workspace.common_media_file(name)
    if path.is_file() and not overwrite and path.read_bytes() != payload:
        raise CommonMediaTakenError(
            name,
            _free_name(workspace, name),
            listings_using(workspace, name),
            components_using(workspace, name),
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, payload)
    return path


def _plain_name(filename: str) -> str:
    if not filename or filename != PurePosixPath(filename).name or "\\" in filename:
        raise RefusedError(f"{filename!r} is not a plain filename")
    stem, suffix = PurePosixPath(filename).stem, PurePosixPath(filename).suffix.lower()
    # `PurePosixPath(".png").stem` is ".png", with no suffix.
    if not stem or stem.startswith("."):
        raise RefusedError(f"{filename!r} has no name to save it under")
    if suffix not in (*IMAGE_EXTENSIONS, *VIDEO_EXTENSIONS):
        raise RefusedError(f"{filename} is not a picture or a video")
    return filename


def _check_picture(name: str, payload: bytes) -> None:
    try:
        with Image.open(BytesIO(payload)) as probe:
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise RefusedError(f"{name} is not a readable picture") from exc


def _free_name(workspace: Workspace, name: str) -> str:
    stem, suffix = PurePosixPath(name).stem, PurePosixPath(name).suffix
    n = 2
    while workspace.common_media_file(f"{stem}-{n}{suffix}").exists():
        n += 1
    return f"{stem}-{n}{suffix}"


def listings_using(workspace: Workspace, name: str) -> list[str]:
    """Listings whose ``listing.yaml`` or ``layers/*.yaml`` name ``common-media/<name>``, read as
    text so every place a ref can sit counts (media, design, a layer's src, a copy's value, a
    field) without an index (the gallery-overlays design: count with the listing iteration)."""
    found = []
    for listing in workspace.listing_names():
        folder = workspace.listing_dir(listing)
        layers = sorted((folder / layout.LISTING_LAYERS_DIR).glob("*.yaml"))
        if _names(name, [folder / layout.LISTING_FILE, *layers]):
            found.append(listing)
    return found


def components_using(workspace: Workspace, name: str) -> list[str]:
    """Graphic components whose file names ``common-media/<name>``: a variable's default or an
    element's src. Replacing the file changes them, and every image with a copy of them."""
    return [
        component
        for component in workspace.graphic_component_ids()
        if _names(name, [workspace.graphic_component_file(component)])
    ]


def _names(name: str, files: list[Path]) -> bool:
    ref = re.compile(rf"(?<![\w./-]){re.escape(f'{layout.COMMON_MEDIA_DIR}/{name}')}(?![\w./-])")
    return any(path.is_file() and ref.search(path.read_text(encoding="utf-8")) for path in files)
