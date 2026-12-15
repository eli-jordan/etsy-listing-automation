from __future__ import annotations

from etsy_listings.core.application.uploads import picture_format, plain_stem
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace


def save_listing_design(workspace: Workspace, filename: str, payload: bytes) -> str:
    stem = plain_stem(filename)
    kind = picture_format(payload)
    if kind != "PNG":
        raise RefusedError(
            f"designs must be PNG files, and {filename} is a {kind or 'different'} image"
        )

    name = _name_free_or_holding(workspace, stem, payload)
    destination = workspace.design_file(name)
    if not destination.is_file():
        destination.parent.mkdir(parents=True, exist_ok=True)
        write_bytes_atomic(destination, payload)
    return name


def _name_free_or_holding(workspace: Workspace, stem: str, payload: bytes) -> str:
    candidate, n = stem, 1
    while True:
        path = workspace.design_file(candidate)
        if not path.is_file() or path.read_bytes() == payload:
            return candidate
        n += 1
        candidate = f"{stem}-{n}"
