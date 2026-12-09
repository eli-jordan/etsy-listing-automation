"""Behaviour tests for the file locator's lists: the two places a `media:` file ref can
point -- `common-media/` and the listing's own directory -- each file with its ref and kind.
Serving them is `test_files_api.py`'s. Real files on disk, no network, no fakes."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

VIDEOS = Path(__file__).parents[2] / "fixtures" / "video"
CLIP = VIDEOS / "valid-3s-512.mp4"


@pytest.fixture
def shared(workspace_root: Path) -> Path:
    path = workspace_root / "common-media"
    path.mkdir(exist_ok=True)
    return path


@pytest.fixture
def listing(workspace_root: Path) -> Path:
    return workspace_root / "listings" / "take-a-hike"


class TestCommonMedia:
    def test_lists_every_shared_file_with_the_ref_a_listing_stores_and_its_kind(
        self, client: TestClient, shared: Path
    ) -> None:
        """The picker hands back the ref ready to write. A shared file's ref is
        its workspace-relative path, and its name is its path under
        `common-media/` -- what the picture endpoints take. Videos are listed
        too, told apart by `kind` rather than by the browser reading an
        extension."""
        (shared / "charts").mkdir()
        (shared / "size-guide.png").write_bytes(b"")
        (shared / "charts" / "care.jpg").write_bytes(b"")
        (shared / "intro.MOV").write_bytes(b"")

        response = client.get("/api/common-media")
        assert response.status_code == 200
        assert response.json() == [
            {
                "name": "charts/care.jpg",
                "file": "common-media/charts/care.jpg",
                "ref": "common-media/charts/care.jpg",
                "kind": "image",
            },
            {
                "name": "intro.MOV",
                "file": "common-media/intro.MOV",
                "ref": "common-media/intro.MOV",
                "kind": "video",
            },
            {
                "name": "size-guide.png",
                "file": "common-media/size-guide.png",
                "ref": "common-media/size-guide.png",
                "kind": "image",
            },
        ]

    def test_is_empty_on_a_workspace_that_has_none(self, client: TestClient) -> None:
        assert client.get("/api/common-media").json() == []


class TestListingMediaFiles:
    def test_lists_the_listings_own_files_with_the_ref_it_stores(
        self, client: TestClient, listing: Path
    ) -> None:
        """The *This listing* group: a `./` ref, and never the two
        files that sit beside the pictures."""
        (listing / "shots").mkdir()
        (listing / "shots" / "back.png").write_bytes(b"")
        shutil.copyfile(CLIP, listing / "close-up.mp4")
        (listing / "state.lock.json").write_text("{}", encoding="utf-8")

        response = client.get("/api/listings/take-a-hike/media-files")
        assert response.status_code == 200
        assert response.json() == [
            {
                "name": "close-up.mp4",
                "file": "listings/take-a-hike/close-up.mp4",
                "ref": "./close-up.mp4",
                "kind": "video",
            },
            {
                "name": "shots/back.png",
                "file": "listings/take-a-hike/shots/back.png",
                "ref": "./shots/back.png",
                "kind": "image",
            },
        ]

    def test_a_listing_with_no_files_of_its_own_lists_none(self, client: TestClient) -> None:
        assert client.get("/api/listings/take-a-hike/media-files").json() == []

    def test_an_unknown_listing_404s(self, client: TestClient) -> None:
        assert client.get("/api/listings/no-such-listing/media-files").status_code == 404
