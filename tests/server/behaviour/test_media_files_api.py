"""Behaviour tests for the file locator's lists: the two places a `media:` file ref can
point -- `common-media/` and the listing's own directory -- each file with its ref and kind.
Serving them is `test_files_api.py`'s. Real files on disk, no network, no fakes."""

from __future__ import annotations

import io
import shutil
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.support.builders import edit_listing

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


def _png(colour: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (4, 4), colour).save(buffer, "PNG")
    return buffer.getvalue()


def _upload(client: TestClient, name: str, data: bytes, **params: object) -> Any:
    return client.post("/api/common-media", params=params, files={"file": (name, data)})


PAW = b"layers:\n- {id: a, type: image, src: common-media/paw.png}\n"


def _add_layers(root: Path, data: bytes, listing: str = "take-a-hike") -> None:
    edit_listing(
        root, listing, media=[{"id": "fl", "template": "flat-lay-01", "layers": "./layers/fl.yaml"}]
    )
    path = root / "listings" / listing / "layers" / "fl.yaml"
    path.parent.mkdir()
    path.write_bytes(data)


class TestCommonMediaUpload:
    """``POST /api/common-media`` (technical design, *API*): a taken name asks before
    overwriting."""

    def test_a_new_file_lands_in_common_media_with_its_ref(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        response = _upload(client, "paw.png", _png("red"))

        assert response.status_code == 200
        assert response.json() == {
            "name": "paw.png",
            "file": "common-media/paw.png",
            "ref": "common-media/paw.png",
            "kind": "image",
        }
        assert (workspace_root / "common-media" / "paw.png").read_bytes() == _png("red")

    def test_a_file_of_another_type_is_refused_with_the_types_that_are_taken(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        response = _upload(client, "logo.svg", b"<svg/>")

        assert response.status_code == 422
        assert response.json()["detail"] == (
            "logo.svg can't be uploaded: a picture must be .png, .jpg or .jpeg,"
            " and a video .mp4 or .mov"
        )
        assert not (workspace_root / "common-media" / "logo.svg").exists()

    @pytest.mark.parametrize(
        ("name", "written"),
        [
            (
                "Rocky and the whole family at the lake.png",
                b"common-media/Rocky and the\n    whole family at the lake.png",
            ),
            ("caf\u00e9.png", b'"common-media/caf\\xe9.png"'),
            ("paw.png", b"common-media/Paw.PNG"),
        ],
        ids=["folded", "escaped", "other-case"],
    )
    def test_a_listing_naming_the_file_another_way_is_still_using_it(
        self, client: TestClient, shared: Path, workspace_root: Path, name: str, written: bytes
    ) -> None:
        (shared / name).write_bytes(_png("red"))
        _add_layers(workspace_root, b"layers:\n- id: a\n  type: image\n  src: " + written + b"\n")

        response = _upload(client, name, _png("green"))

        assert response.status_code == 409
        assert response.json()["used_by"] == ["take-a-hike"]

    def test_a_taken_name_is_a_409_with_a_free_name_and_the_listings_and_components_using_it(
        self, client: TestClient, shared: Path, listing: Path, workspace_root: Path
    ) -> None:
        (shared / "paw.png").write_bytes(_png("red"))
        (shared / "paw-2.png").write_bytes(_png("blue"))
        shutil.copytree(listing, workspace_root / "listings" / "by-layers")
        shutil.copytree(listing, workspace_root / "listings" / "unrelated")
        edit_listing(workspace_root, media=["common-media/paw.png"])
        _add_layers(workspace_root, PAW, "by-layers")
        _add_layers(workspace_root, PAW.replace(b".png", b".png.bak.png"), "unrelated")
        components = workspace_root / "graphic-components"
        components.mkdir(exist_ok=True)
        (components / "polaroid.yaml").write_bytes(
            b"name: Polaroid\nsize: [400, 400]\nvariables:\n"
            b"  photo: {label: Photo, kind: image, default: common-media/paw.png}\nelements: []\n"
        )
        (components / "badge.yaml").write_bytes(b"name: Badge\nsize: [400, 400]\nelements: []\n")

        response = _upload(client, "paw.png", _png("green"))

        assert response.status_code == 409
        body = response.json()
        assert {k: body[k] for k in ("name", "suggestion", "used_by", "components")} == {
            "name": "paw.png",
            "suggestion": "paw-3.png",
            "used_by": ["by-layers", "take-a-hike"],
            # Replacing the file changes these components, and every image using them.
            "components": ["polaroid"],
        }
        assert "paw.png" in body["detail"]
        assert (shared / "paw.png").read_bytes() == _png("red")

    def test_a_layer_file_no_image_names_does_not_use_the_picture(
        self, client: TestClient, shared: Path, workspace_root: Path
    ) -> None:
        (shared / "paw.png").write_bytes(_png("red"))
        _add_layers(workspace_root, PAW)
        edit_listing(workspace_root, media=[])

        assert _upload(client, "paw.png", _png("green")).json()["used_by"] == []

    @pytest.mark.parametrize(
        "file", ["layers/fl.yaml", "listing.yaml"], ids=["its layers", "the listing"]
    )
    def test_a_damaged_file_naming_the_picture_still_uses_it(
        self, client: TestClient, shared: Path, workspace_root: Path, file: str
    ) -> None:
        """The seller would otherwise replace a picture the repaired file draws."""
        name = "Rocky at the lake.png"
        (shared / name).write_bytes(_png("red"))
        _add_layers(workspace_root, b"layers: []\n")
        damaged = workspace_root / "listings" / "take-a-hike" / file
        damaged.write_bytes(b"src: [common-media/Rocky at\n  the lake.png\n")

        response = _upload(client, name, _png("green"))

        assert (response.status_code, response.json()["used_by"]) == (409, ["take-a-hike"])

    def test_overwrite_replaces_the_taken_file(self, client: TestClient, shared: Path) -> None:
        (shared / "paw.png").write_bytes(_png("red"))

        response = _upload(client, "paw.png", _png("green"), overwrite=True)

        assert response.status_code == 200
        assert (shared / "paw.png").read_bytes() == _png("green")

    def test_the_same_file_again_is_no_clash(self, client: TestClient, shared: Path) -> None:
        (shared / "paw.png").write_bytes(_png("red"))

        assert _upload(client, "paw.png", _png("red")).status_code == 200

    @pytest.mark.parametrize(
        ("name", "data"),
        [
            ("notes.txt", b"hello"),
            ("../escape.png", _png("red")),
            (".png", _png("red")),
            ("broken.png", b"not a picture"),
        ],
        ids=["not media", "a path", "no name", "not a picture"],
    )
    def test_a_file_it_cannot_take_is_a_422(
        self, client: TestClient, workspace_root: Path, name: str, data: bytes
    ) -> None:
        response = _upload(client, name, data)

        assert response.status_code == 422
        assert not (workspace_root / "common-media" / "escape.png").exists()
