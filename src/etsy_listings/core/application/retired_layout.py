"""The start-up refusal of a workspace still in a layout whose migrations were retired
(ADR-0073): they live on only in the release tagged ``workspace-migrations-final``."""

from __future__ import annotations

from pathlib import Path
from typing import Final

from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

OLD_FOLLOW_UPS_DIR: Final = "follow-ups"
OLD_ENTRIES: Final = (
    "orders",
    "conversations",
    OLD_FOLLOW_UPS_DIR,
    f"{layout.CACHE_DIR}/batches",
    f"{layout.CACHE_DIR}/proposals",
)
"""Where a workspace kept before 2026-12-08 held its orders, conversations, follow-ups,
confirmed batches and proposals. Every such workspace has at least one of them."""
FINAL_RELEASE: Final = "uvx --from git+https://github.com/eli-jordan/etsy-listing-automation@workspace-migrations-final"
MIGRATIONS: Final = ("conversations", "orders", "cache-records")


class OldLayoutError(RefusedError):
    def __init__(self, root: Path, found: list[str]) -> None:
        steps = "; then ".join(
            f"`{FINAL_RELEASE} etsy-listings migrate {name} --root {root}`" for name in MIGRATIONS
        )
        super().__init__(
            f"{root} keeps {', '.join(found)} as an older version of the app did, and this "
            f"version no longer migrates it. Stop the app and run, in order: {steps}."
        )


def refuse_old_layout(workspace: Workspace) -> None:
    found = [f"{name}/" for name in OLD_ENTRIES if (workspace.root / name).exists()]
    if found:
        raise OldLayoutError(workspace.root, found)
