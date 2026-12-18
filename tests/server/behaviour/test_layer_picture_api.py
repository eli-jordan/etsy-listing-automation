"""``GET /api/layer-picture``: the picture a layer value names, which must be the very file the
renderer draws, and never a file that isn't a picture (technical design, *Layer context*)."""

from __future__ import annotations

import sys
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.layers.images import (
    BrokenLayers,
    DrawableLayers,
    ImageLayers,
    LayeredImages,
)
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.imagecache import EDITOR_MAX_EDGE

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample
from tests.support.layer_doubles import INSPECTED, answer

ENTRY = "flat-lay-01-black"
DESIGN = "designs/take-a-hike.png"
PROOF = f"listings/{LISTING}/samples/s1/proofs/v1.png"
QUESTION = {"id": "photo", "type": "photo", "label": "Your photo", "fills": "subject"}


def _picture(client: TestClient, src: str, listing: str | None = LISTING, **headers: str) -> Any:
    params = {"src": src} if listing is None else {"src": src, "listing": listing}
    return client.get("/api/layer-picture", params=params, headers=headers)


def _drawn(root: Path, renderer: Path, src: str) -> ImageLayers:
    """The listing's image as the renderer gets it, its layers drawing ``src``."""
    layers = root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    layers.parent.mkdir(exist_ok=True)
    layers.write_bytes(b"layers:\n- {id: el_1, type: text, text: Hi}\n")
    answer(renderer, "issues", {**INSPECTED, "needs": {"srcs": [src], "fonts": []}})
    return LayeredImages(Workspace.discover(root_override=root), LISTING).image(ENTRY)


def _save_picture(path: Path, colour: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (8, 8), colour).save(path)


@pytest.fixture
def root(workspace_root: Path) -> Path:
    """One image with layers, and a picture in each place a value can name."""
    entry = {"id": ENTRY, "template": "flat-lay-01", "colour": "black"}
    edit_listing(workspace_root, media=[{**entry, "layers": f"./layers/{ENTRY}.yaml"}])
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01", (9, 9, 9))})
    for path, colour in {
        "common-media/charts/care card.jpg": "red",
        f"listings/{LISTING}/gallery/own.png": "green",
        "listings/another/photo.png": "blue",
        ".state/orders/1/photo/crop.png": "white",
        "designs/other.png": "black",
    }.items():
        _save_picture(workspace_root / path, colour)
    (workspace_root / ".env").write_bytes(b"SECRET=1\n")
    (workspace_root / "common-media" / "clip.mp4").write_bytes(b"video")
    return workspace_root


def test_a_design_the_listing_no_longer_prints_is_still_the_one_the_renderer_draws(
    client: TestClient, root: Path, fake_layers: Path
) -> None:
    edit_listing(root, design={"default": "designs/other.png"})

    drawn = _drawn(root, fake_layers, DESIGN)

    assert isinstance(drawn, DrawableLayers)
    assert drawn.assets[DESIGN] == root / DESIGN
    assert _picture(client, DESIGN).content == (root / DESIGN).read_bytes()


@pytest.mark.parametrize(
    ("src", "media_type"),
    [
        (PROOF, "image/png"),
        (DESIGN, "image/png"),
        ("common-media/charts/care card.jpg", "image/jpeg"),
        ("sticker:fluent/red_heart", "image/svg+xml"),
        ("./gallery/own.png", "image/png"),
        ("listings/another/photo.png", "image/png"),
    ],
)
def test_the_editor_loads_the_file_the_renderer_draws(
    client: TestClient, root: Path, fake_layers: Path, src: str, media_type: str
) -> None:
    drawn = _drawn(root, fake_layers, src)
    response = _picture(client, src)

    assert isinstance(drawn, DrawableLayers)
    assert response.status_code == 200
    assert response.headers["content-type"] == media_type
    assert response.content == drawn.assets[src].read_bytes()


GONE = "the picture {} isn't in the workspace"
NO_PICTURE = "the picture {} isn't a picture file layers can draw"


@pytest.mark.parametrize(
    ("src", "refusal"),
    [
        ("common-media/gone.png", GONE),
        (f"listings/{LISTING}/samples/s1/proofs/v9.png", GONE),
        ("sticker:fluent/nope", "the sticker {} isn't bundled with the app"),
        ("sticker:fluent/../LICENSE", "the sticker {} isn't bundled with the app"),
        ("common-media/../.env", GONE),
        ("../outside.png", GONE),
        ("C:/Windows/Web/outside.png", GONE),
        ("C:outside.png", GONE),
        ("//server/share/outside.png", GONE),
        ("/etc/outside.png", GONE),
        ("designs\\take-a-hike.png", GONE),
        ("designs", GONE),
        ("", GONE),
        ("designs/nul\0.png", GONE),
        (".env", NO_PICTURE),
        ("shop.yaml", NO_PICTURE),
        (f"listings/{LISTING}/listing.yaml", NO_PICTURE),
        ("./listing.yaml", NO_PICTURE),
        ("common-media/clip.mp4", NO_PICTURE),
        (".state/orders/1/photo/crop.png", NO_PICTURE),
    ],
)
def test_a_value_naming_no_picture_blocks_the_deploy_and_is_refused_to_the_editor(
    client: TestClient, root: Path, fake_layers: Path, src: str, refusal: str
) -> None:
    _save_picture(root.parent / "outside.png", "red")

    drawn = _drawn(root, fake_layers, src)
    response = _picture(client, src)

    detail = refusal.format(src)
    assert drawn == BrokenLayers((f"Image 1: {detail}.",))
    assert (response.status_code, response.json()["detail"]) == (404, detail)


def _link_folder(link: Path, target: Path) -> None:
    if sys.platform == "win32":
        import _winapi

        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


@pytest.mark.parametrize(("folder", "refusal"), [("../outside", GONE), (".state", NO_PICTURE)])
def test_a_linked_folder_is_judged_by_where_it_leads(
    client: TestClient, root: Path, fake_layers: Path, folder: str, refusal: str
) -> None:
    target = (root / folder).resolve()
    _save_picture(target / "photo.png", "red")
    _link_folder(root / "common-media" / "linked", target)
    src = "common-media/linked/photo.png"

    response = _picture(client, src)

    assert (response.status_code, response.json()["detail"]) == (404, refusal.format(src))
    assert isinstance(_drawn(root, fake_layers, src), BrokenLayers)


def test_a_component_shown_without_a_listing_loads_shared_pictures_only(
    client: TestClient, root: Path
) -> None:
    for src in ("sticker:fluent/red_heart", "common-media/charts/care card.jpg"):
        assert _picture(client, src, listing=None).status_code == 200
    assert _picture(client, "./gallery/own.png", listing=None).status_code == 404


def test_a_listing_name_that_is_a_path_is_refused(client: TestClient, root: Path) -> None:
    assert _picture(client, "./own.png", listing="../common-media").status_code == 400


def test_a_proof_is_shown_with_its_background_removed(client: TestClient, root: Path) -> None:
    edit_listing(
        root,
        kind="custom",
        custom={"brief": "A {subject}.", "questions": [QUESTION]},
        media=[
            {
                "id": ENTRY,
                "template": "flat-lay-01",
                "colour": "black",
                "sample": {"id": "s1", "proof": "v1"},
            }
        ],
    )
    url = f"/api/listings/{LISTING}/layers/{ENTRY}/context"
    listing = client.get(url).json()["context"]["listing"]

    assert listing["design"] == listing["samples"][0]["proofs"]["v1"] == PROOF
    with Image.open(BytesIO(_picture(client, PROOF).content)) as shown:
        assert shown.convert("RGBA").getpixel((0, 0)) == (0, 0, 0, 0)
        assert shown.getpixel((32, 32)) == (9, 9, 9, 255)


def test_an_unchanged_picture_is_not_sent_again_and_a_replaced_one_is(
    client: TestClient, root: Path
) -> None:
    first = _picture(client, DESIGN)
    held = {"If-None-Match": first.headers["etag"]}

    again = _picture(client, DESIGN, **held)
    _save_picture(root / DESIGN, "purple")
    replaced = _picture(client, DESIGN, **held)

    assert first.headers["cache-control"] == again.headers["cache-control"] == "no-cache"
    assert (again.status_code, again.content) == (304, b"")
    assert again.headers["etag"] == first.headers["etag"]
    assert replaced.content == (root / DESIGN).read_bytes()


def _thumbnail(client: TestClient, src: str, **headers: str) -> Any:
    params = {"src": src, "listing": LISTING, "thumbnail": True}
    return client.get("/api/layer-picture", params=params, headers=headers)


def test_a_thumbnail_is_a_small_copy_that_keeps_its_transparency(
    client: TestClient, root: Path
) -> None:
    cut_out = Image.new("RGBA", (1600, 800), (0, 0, 0, 0))
    cut_out.paste((200, 30, 30, 255), (800, 0, 1600, 800))
    cut_out.save(root / DESIGN)

    with Image.open(BytesIO(_thumbnail(client, DESIGN).content)) as small:
        assert small.size == (160, 80)
        assert small.getpixel((10, 40)) == (0, 0, 0, 0)
        assert small.getpixel((150, 40)) == (200, 30, 30, 255)
    assert _picture(client, DESIGN).content == (root / DESIGN).read_bytes()


def test_a_thumbnail_is_sent_again_only_once_its_file_is_replaced(
    client: TestClient, root: Path
) -> None:
    full, first = _picture(client, DESIGN), _thumbnail(client, DESIGN)
    held = {"If-None-Match": first.headers["etag"]}

    again = _thumbnail(client, DESIGN, **held)
    _save_picture(root / DESIGN, "purple")
    replaced = _thumbnail(client, DESIGN, **held)

    assert first.headers["etag"] != full.headers["etag"]
    assert first.headers["cache-control"] == "no-cache"
    assert (again.status_code, again.content) == (304, b"")
    assert (replaced.status_code, replaced.content != first.content) == (200, True)


@pytest.mark.parametrize("src", ["sticker:fluent/red_heart", "common-media/broken.png"])
def test_a_picture_that_cant_be_made_small_is_sent_as_it_is(
    client: TestClient, root: Path, src: str
) -> None:
    (root / "common-media" / "broken.png").write_bytes(b"not a picture")

    small, full = _thumbnail(client, src), _picture(client, src)

    assert small.content == full.content
    assert small.headers["content-type"] == full.headers["content-type"]


def test_a_thumbnail_of_a_turned_phone_photo_stands_upright(client: TestClient, root: Path) -> None:
    turned = Image.Exif()
    turned[0x0112] = 6
    Image.new("RGB", (400, 200), "red").save(root / "common-media" / "phone.jpg", exif=turned)

    with Image.open(BytesIO(_thumbnail(client, "common-media/phone.jpg").content)) as small:
        assert small.size == (80, 160)


def _editor_copy(client: TestClient, src: str, **headers: str) -> Any:
    params = {"src": src, "listing": LISTING, "editor": True}
    return client.get("/api/layer-picture", params=params, headers=headers)


def test_the_editor_copy_is_a_webp_no_longer_than_the_editor_edge_that_keeps_its_transparency(
    client: TestClient, root: Path
) -> None:
    cut_out = Image.new("RGBA", (1800, 900), (0, 0, 0, 0))
    cut_out.paste((200, 30, 30, 255), (900, 0, 1800, 900))
    cut_out.save(root / DESIGN)

    response = _editor_copy(client, DESIGN)

    assert response.headers["content-type"] == "image/webp"
    with Image.open(BytesIO(response.content)) as small:
        assert small.size == (EDITOR_MAX_EDGE, EDITOR_MAX_EDGE // 2)
        assert small.getpixel((10, 200))[3] == 0
        assert small.getpixel((EDITOR_MAX_EDGE - 10, 200))[3] == 255
    assert _picture(client, DESIGN).content == (root / DESIGN).read_bytes()


def test_the_editor_copy_is_sent_again_only_once_its_file_is_replaced(
    client: TestClient, root: Path
) -> None:
    full, small, first = (
        _picture(client, DESIGN),
        _thumbnail(client, DESIGN),
        _editor_copy(client, DESIGN),
    )
    held = {"If-None-Match": first.headers["etag"]}

    again = _editor_copy(client, DESIGN, **held)
    _save_picture(root / DESIGN, "purple")
    replaced = _editor_copy(client, DESIGN, **held)

    assert len({full.headers["etag"], small.headers["etag"], first.headers["etag"]}) == 3
    assert (again.status_code, again.content) == (304, b"")
    assert (replaced.status_code, replaced.content != first.content) == (200, True)


def test_a_stickers_svg_is_the_editor_copy_as_it_is(client: TestClient, root: Path) -> None:
    src = "sticker:fluent/red_heart"

    small, full = _editor_copy(client, src), _picture(client, src)

    assert small.headers["content-type"].startswith("image/svg+xml")
    assert small.content == full.content


def _versioned(client: TestClient, src: str, mode: str | None, **headers: str) -> Any:
    params: dict[str, Any] = {"src": src, "listing": LISTING, "v": "7"}
    if mode is not None:
        params[mode] = True
    return client.get("/api/layer-picture", params=params, headers=headers)


@pytest.mark.parametrize("mode", [None, "thumbnail", "editor"])
def test_a_versioned_picture_is_kept_for_good_even_when_unchanged(
    client: TestClient, root: Path, mode: str | None
) -> None:
    first = _versioned(client, DESIGN, mode)
    again = _versioned(client, DESIGN, mode, **{"If-None-Match": first.headers["etag"]})

    assert first.status_code == 200
    assert again.status_code == 304
    for response in (first, again):
        assert "immutable" in response.headers["cache-control"]
        assert "max-age=31536000" in response.headers["cache-control"]


def test_the_etag_is_the_one_a_file_response_would_send(client: TestClient, root: Path) -> None:
    from starlette.responses import FileResponse

    path = root / DESIGN
    expected = FileResponse(path, stat_result=path.stat()).headers["etag"]

    assert _picture(client, DESIGN).headers["etag"] == expected
    assert _thumbnail(client, DESIGN).headers["etag"] == f'{expected[:-1]}-thumbnail"'
