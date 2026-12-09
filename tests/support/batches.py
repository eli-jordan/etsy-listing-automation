"""What the batch-creation tests need before they can stage anything: a saved
listing template, a print area small enough that a valid design is a few
kilobytes, and design PNGs that differ by content (batch plan PR 2)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.batches import (
    StagingRefusedError,
    StagingSession,
    StagingStore,
    Upload,
    review,
    stage_pngs,
)
from etsy_listings.core.listing_templates import from_listing, save
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_garment_profile, edit_listing

LISTING_TEMPLATE = "heavyweight-tee"
GARMENT_PROFILE = "comfort-colors-1717"
LOCAL_PICTURE = "./shots/size-chart.png"
"""A listing-local gallery file, so a frozen listing template has an owned
asset to carry into every listing (spec, *Creation and cloning*)."""
DESIGN_SIZE = (90, 108)
"""90% of :func:`small_print_area`'s 100x120 on each axis -- the smallest
design that passes."""


def small_print_area(root: Path) -> None:
    edit_garment_profile(root, GARMENT_PROFILE, print_area={"width": 100, "height": 120})


def png(seed: int, *, size: tuple[int, int] = DESIGN_SIZE, mode: str = "RGBA") -> bytes:
    """A PNG whose bytes differ from every other ``seed``'s."""
    colour = (seed % 256, seed // 256 % 256, 90, 255)[: len(mode)]
    buffer = BytesIO()
    Image.new(mode, size, colour).save(buffer, format="PNG")
    return buffer.getvalue()


def uploads(*files: tuple[str, bytes]) -> list[Upload]:
    return [Upload(filename=name, stream=BytesIO(data)) for name, data in files]


def a_listing_template(workspace: Workspace, name: str = LISTING_TEMPLATE) -> str:
    """The fixture listing saved as a listing template, with one local picture
    appended to its gallery. The print area is shrunk first."""
    small_print_area(workspace.root)
    picture = workspace.listing_dir(FIXTURE_LISTING) / LOCAL_PICTURE.removeprefix("./")
    picture.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 30), (200, 180, 150)).save(picture)
    listing = workspace.load_listing(FIXTURE_LISTING)
    edit_listing(workspace.root, media=[*listing.model_dump(mode="json")["media"], LOCAL_PICTURE])
    save(
        workspace,
        name,
        from_listing(workspace, FIXTURE_LISTING),
        facts=WorkspaceFacts.gather(workspace),
    )
    return name


STAGED_AT = datetime(2026, 9, 27, 11, 42, tzinfo=UTC)


@dataclass(frozen=True)
class Staging:
    """A workspace with :func:`a_listing_template` saved, and its staging store."""

    workspace: Workspace
    store: StagingStore

    @classmethod
    def ready(cls, root: Path) -> Staging:
        workspace = Workspace.discover(root_override=root)
        a_listing_template(workspace)
        return cls(workspace, StagingStore(workspace))

    def stage(self, *files: tuple[str, bytes]) -> StagingSession:
        return stage_pngs(self.store, LISTING_TEMPLATE, uploads(*files), now=STAGED_AT)

    def left(self) -> list[Path]:
        """Everything under the staging cache."""
        directory = self.workspace.cache("staging")
        return sorted(directory.rglob("*")) if directory.is_dir() else []

    def refused(self, *files: tuple[str, bytes] | bytes) -> StagingRefusedError:
        """Staging ``files`` (a bare archive is ``kittl-export.zip``) is refused
        and leaves nothing on disk."""
        named = [("kittl-export.zip", file) if isinstance(file, bytes) else file for file in files]
        with pytest.raises(StagingRefusedError) as refused:
            self.stage(*named)
        assert self.left() == []
        return refused.value

    def rows(self, session_id: str) -> dict[str, dict]:
        """The session's review rows by first source."""
        session = self.store.load(session_id)
        assert session is not None
        return {row.sources[0]: row.__dict__ for row in review(self.workspace, session).rows}
