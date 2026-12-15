"""A layer editor file read with the version a later save must name."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from etsy_listings.core.errors import StaleError
from etsy_listings.core.workspace.revisions import read_revisioned


class StaleVersionError(StaleError):
    """412, the app's "changed since you read it" (``api/refusal.ts``'s ``stale``): the editor
    shows its conflict state and keeps the seller's edit."""

    def __init__(self, path: Path) -> None:
        super().__init__(f"{path.name} changed since it was loaded; reload it first")


@dataclass(frozen=True)
class Versioned[T]:
    value: T
    version: str


def unchanged_bytes(path: Path, version: str) -> bytes:
    """The file as it is, when ``version`` is still its version; empty while it is absent."""
    data, current = read_revisioned(path, absent_ok=True)
    if current != version:
        raise StaleVersionError(path)
    return data
