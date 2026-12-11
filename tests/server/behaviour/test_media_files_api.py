"""Behaviour tests for the file locator's lists: the two places a `media:` file ref can
point -- `common-media/` and the listing's own directory -- each file with its ref and kind.
Serving them is `test_files_api.py`'s. Real files on disk, no network, no fakes."""

from __future__ import annotations

import shutil
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image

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


def _png(colour: str = "magenta") -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (8, 8), colour).save(buffer, format="PNG")
    return buffer.getvalue()


def _upload(client: TestClient, name: str, payload: bytes, **params: str) -> Response:
    return client.post(
        "/api/common-media", params=params, files={"file": (name, payload, "image/png")}
    )


class TestUploadCommonMedia:
    """Upload new in the Polaroid's image picker (technical design, *Uploads to
    common-media*): the file lands in ``common-media/`` so any listing can use it."""

    def test_saves_a_new_name_and_answers_its_ref(self, client: TestClient, shared: Path) -> None:
        response = _upload(client, "bear.png", _png())

        assert response.status_code == 200
        assert response.json() == {
            "name": "bear.png",
            "file": "common-media/bear.png",
            "ref": "common-media/bear.png",
            "kind": "image",
        }
        assert (shared / "bear.png").read_bytes() == _png()

    def test_a_taken_name_answers_409_with_a_free_name_and_the_listings_using_it(
        self, client: TestClient, shared: Path, workspace_root: Path, listing: Path
    ) -> None:
        """``used_by`` counts listings, not references: take-a-hike shows the file both
        as a gallery file and on a Polaroid, and its copy shows it on a Polaroid."""
        (shared / "bear.png").write_bytes(_png("blue"))
        (shared / "bear-2.png").write_bytes(_png("green"))
        document = (listing / "listing.yaml").read_text(encoding="utf-8")
        polaroid = (
            "  - id: flat-lay-01-black-2\n    template: flat-lay-01\n    colour: black\n"
            "    overlays: [{type: polaroid, image: {ref: common-media/bear.png}}]\n"
        )
        (listing / "listing.yaml").write_text(
            f"{document}{polaroid}  - common-media/bear.png\n", encoding="utf-8"
        )
        copy = workspace_root / "listings" / "take-a-hike-too"
        copy.mkdir()
        (copy / "listing.yaml").write_text(f"{document}{polaroid}", encoding="utf-8")

        response = _upload(client, "bear.png", _png())

        assert response.status_code == 409
        assert response.json() == {
            "detail": "common-media/ already has an image named bear.png.",
            "name": "bear.png",
            "suggestion": "bear-3.png",
            "used_by": 2,
        }
        assert (shared / "bear.png").read_bytes() == _png("blue")

    def test_the_same_picture_again_is_no_clash(self, client: TestClient, shared: Path) -> None:
        (shared / "bear.png").write_bytes(_png())

        assert _upload(client, "bear.png", _png()).status_code == 200

    def test_overwrite_replaces_the_file(self, client: TestClient, shared: Path) -> None:
        (shared / "bear.png").write_bytes(_png("blue"))

        response = _upload(client, "bear.png", _png(), overwrite="true")

        assert response.status_code == 200
        assert (shared / "bear.png").read_bytes() == _png()

    @pytest.mark.parametrize(
        ("name", "payload"),
        [
            ("intro.mp4", CLIP.read_bytes()),
            ("bear.gif", b"GIF89a"),
            ("bear.png", b"not a picture"),
            ("../bear.png", _png()),
        ],
        ids=["video", "gif", "unreadable", "path"],
    )
    def test_refuses_anything_but_a_png_or_jpeg_picture(
        self, client: TestClient, shared: Path, name: str, payload: bytes
    ) -> None:
        response = _upload(client, name, payload)

        assert response.status_code == 422
        assert list(shared.iterdir()) == []
