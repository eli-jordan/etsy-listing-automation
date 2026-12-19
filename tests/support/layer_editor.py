"""The layer editor's browser tests: one listing image with layers, its files and its tile."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from tests.support.browser import is_phone, listing_yaml, open_listing
from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.workspace_files import read_workspace_yaml

ENTRY, LABEL = "flat-lay-01-ivory", "flat-lay-01 · ivory"


def layer_file(root: Path, entry: str = ENTRY) -> Path:
    return root / "listings" / FIXTURE_LISTING / "layers" / f"{entry}.yaml"


def write_layers(root: Path, layers: list[dict[str, Any]]) -> None:
    path = layer_file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(yaml.safe_dump({"layers": layers}, sort_keys=False).encode())


def saved_layers(root: Path, entry: str = ENTRY) -> list[dict[str, Any]]:
    path = layer_file(root, entry)
    return read_workspace_yaml(path)["layers"] if path.is_file() else []


def add_layers(
    root: Path, badge: dict[str, Any], layers: list[dict[str, Any]], **listing: Any
) -> None:
    """A Round badge component, and ``layers`` on the fixture listing's ivory mockup."""
    components = root / "graphic-components"
    components.mkdir()
    (components / "round-badge.yaml").write_bytes(yaml.safe_dump(badge, sort_keys=False).encode())
    media = listing_yaml(root)["media"]
    next(entry for entry in media if entry["id"] == ENTRY)["layers"] = f"./layers/{ENTRY}.yaml"
    edit_listing(root, media=media, **listing)
    write_layers(root, layers)


def open_images(page: Any, tab: str = "Listing Images") -> None:
    open_listing(page, tab=tab)
    if is_phone(page):
        page.get_by_role("list", name="Listing images").wait_for(state="visible")
    else:
        page.locator(".reel").wait_for(state="visible")


def image_tile(page: Any, label: str = LABEL) -> Any:
    """The image's tile in the reel, or on a phone its row in the images list."""
    if is_phone(page):
        row = page.get_by_role("button", name=f"Open {label}", exact=True)
        return (
            page.get_by_role("list", name="Listing images").get_by_role("listitem").filter(has=row)
        )
    return page.locator(".rtile").filter(has=page.get_by_role("img", name=label, exact=True))
