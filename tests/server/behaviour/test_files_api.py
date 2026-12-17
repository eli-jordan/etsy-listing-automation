"""Behaviour tests for ``GET /api/files/{scope}/{owner}/{path}``, every scope over one table.

Owners and paths arrive from URLs, and several folders also hold files that are no
picture (``listing.yaml``, ``order.json``), so the refusals are a security boundary.
Real files on disk, no network, no fakes."""

from __future__ import annotations

import os
import shutil
from collections.abc import Callable
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.designs import BUNDLED_DESIGNS

VIDEOS = Path(__file__).parents[2] / "fixtures" / "video"
CLIP = VIDEOS / "valid-3s-512.mp4"
RECEIPT = 4270811257
FILES = "/api/files"


def _picture(path: Path, size: tuple[int, int] = (900, 700)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (210, 180, 140)).save(path)
    return path


def _video(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(CLIP, path)
    return path


SCOPES = {
    "common-media/shop/charts%2Fcare.jpg": "common-media/charts/care.jpg",
    "listings/take-a-hike/shots%2Fback.png": "listings/take-a-hike/shots/back.png",
    "listing-templates/heavy/assets%2Fback.png": "listing-templates/heavy/assets/back.png",
    f"orders/{RECEIPT}/photo%2F1.jpg": f".state/orders/{RECEIPT}/photo/1.jpg",
    "designs/shop/take-a-hike": "designs/take-a-hike.png",
    "test-designs/shop/bundled-grid": str(BUNDLED_DESIGNS["bundled-grid"]),
    "templates/flat-lay-01/black": "mockup-templates/flat-lay-01/black.png",
    # With no colour, the photo that stands for the whole template.
    "templates/colour-chart-01/": "mockup-templates/colour-chart-01/scene.png",
    "style-references/take-a-hike/designs%2Ftake-a-hike.png": "designs/take-a-hike.png",
}
"""Each scope's URL past ``/api/files/``, and where its file sits (put there if it isn't)."""


@pytest.mark.parametrize(("url", "file"), SCOPES.items(), ids=SCOPES.keys())
def test_serves_the_file_as_it_is_on_disk_and_a_small_thumbnail(
    client: TestClient, workspace: Workspace, url: str, file: str
) -> None:
    """The file is what the preview pane and the lightbox show: the bytes Etsy would receive,
    not a re-encode. The thumbnail is small, since a list of full-size pictures would cost as
    much as the page, and RGBA, so a transparent design keeps its background."""
    source = workspace.root / file
    if not source.exists():
        _picture(source)

    full = client.get(f"{FILES}/{url}")
    thumbnail = client.get(f"{FILES}/{url}", params={"thumbnail": 1})

    assert (full.status_code, full.content) == (200, source.read_bytes())
    assert full.headers["content-type"] == f"image/{'jpeg' if file.endswith('.jpg') else 'png'}"
    assert (thumbnail.status_code, thumbnail.headers["content-type"]) == (200, "image/png")
    assert full.headers["cache-control"] == thumbnail.headers["cache-control"] == "no-cache"
    with Image.open(BytesIO(thumbnail.content)) as img:
        assert max(img.size) <= 160
        assert img.mode == "RGBA"


def test_a_preview_is_bigger_than_a_thumbnail_but_capped(
    client: TestClient, workspace: Workspace
) -> None:
    """A phone hero draws a design ~390 CSS px wide on a 3x screen: the 160 px thumbnail blurs
    there, and the print file is megabytes."""
    source = workspace.root / "designs" / "big.png"
    source.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGBA", (3000, 3600), (200, 30, 30, 255)).save(source)

    preview = client.get(f"{FILES}/designs/shop/big", params={"preview": 1})

    assert (preview.status_code, preview.headers["content-type"]) == (200, "image/png")
    with Image.open(BytesIO(preview.content)) as img:
        assert img.size == (1000, 1200)


def test_editor_serves_a_cached_webp_preview_and_304_on_matching_etag(
    client: TestClient, workspace: Workspace
) -> None:
    """Lightbox fit-to-screen asks for `?editor=1` on large common-media PNGs: a 900px WebP
    replaces multi-megabyte raw PNG transfers while `1:1` keeps fetching the untouched file."""
    source = workspace.common_media_dir() / "info-card.png"
    _picture(source, size=(2048, 2048))

    first = client.get(f"{FILES}/common-media/shop/info-card.png", params={"editor": 1})
    assert (first.status_code, first.headers["content-type"]) == (200, "image/webp")
    assert first.headers["cache-control"] == "no-cache"
    assert "etag" in first.headers
    with Image.open(BytesIO(first.content)) as img:
        assert max(img.size) == 900

    revalidated = client.get(
        f"{FILES}/common-media/shop/info-card.png",
        params={"editor": 1},
        headers={"If-None-Match": first.headers["etag"]},
    )
    assert revalidated.status_code == 304
    assert revalidated.content == b""


def test_editor_refuses_a_video(client: TestClient, workspace: Workspace) -> None:
    _video(workspace.common_media_dir() / "intro.mp4")

    assert (
        client.get(f"{FILES}/common-media/shop/intro.mp4", params={"editor": 1}).status_code == 415
    )


def test_versioned_resized_preview_is_cached_immutably(
    client: TestClient, workspace: Workspace
) -> None:
    """When the caller supplies a file-version token ``v``, browsers serve repeat views of the
    thumbnail from cache with no ``304`` round trip."""
    _picture(workspace.root / "designs" / "owl.png")

    unversioned = client.get(f"{FILES}/designs/shop/owl", params={"thumbnail": 1})
    versioned = client.get(f"{FILES}/designs/shop/owl", params={"thumbnail": 1, "v": "abc123"})

    assert unversioned.headers["cache-control"] == "no-cache"
    assert versioned.headers["cache-control"] == "private, max-age=31536000, immutable"


def test_raw_file_answers_304_on_matching_etag(client: TestClient, workspace: Workspace) -> None:
    _picture(workspace.common_media_dir() / "info-card.png")

    first = client.get(f"{FILES}/common-media/shop/info-card.png")
    assert first.status_code == 200
    assert first.headers["cache-control"] == "no-cache"
    assert "etag" in first.headers

    second = client.get(
        f"{FILES}/common-media/shop/info-card.png",
        headers={"If-None-Match": first.headers["etag"]},
    )
    assert second.status_code == 304
    assert second.content == b""


def test_style_reference_with_counter_version_stays_no_cache(
    client: TestClient, workspace: Workspace
) -> None:
    listing_dir = workspace.listing_dir("take-a-hike")
    _picture(listing_dir / "ref.png")

    response = client.get(
        f"{FILES}/style-references/take-a-hike/.%2Fref.png",
        params={"thumbnail": 1, "v": "1"},
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize(
    ("name", "media_type"),
    [
        ("chart.png", "image/png"),
        ("chart.jpg", "image/jpeg"),
        ("chart.JPEG", "image/jpeg"),
        ("intro.mp4", "video/mp4"),
        ("intro.mov", "video/quicktime"),
    ],
)
def test_names_the_type_from_media_s_own_extension_list(
    client: TestClient, workspace: Workspace, name: str, media_type: str
) -> None:
    """Not the platform's MIME table, which on Windows is read from the registry."""
    workspace.common_media_dir().mkdir()
    (workspace.common_media_dir() / name).write_bytes(b"x")

    response = client.get(f"{FILES}/common-media/shop/{name}")

    assert response.headers["content-type"] == media_type


@pytest.mark.parametrize(
    ("url", "folder"),
    [
        ("common-media/shop/intro.mp4", Workspace.common_media_dir),
        ("listings/take-a-hike/close-up.mp4", lambda ws: ws.listing_dir("take-a-hike")),
    ],
)
def test_a_video_answers_a_range_and_has_no_thumbnail(
    client: TestClient, workspace: Workspace, url: str, folder: Callable[[Workspace], Path]
) -> None:
    """`<video>` seeks by asking for a byte range, and draws its own poster from its
    first frame, so a thumbnail of one is refused rather than a 500."""
    _video(folder(workspace) / url.rsplit("/", 1)[1])

    response = client.get(f"{FILES}/{url}", headers={"Range": "bytes=10-19"})

    assert response.status_code == 206
    assert response.content == CLIP.read_bytes()[10:20]
    assert response.headers["content-range"] == f"bytes 10-19/{CLIP.stat().st_size}"
    assert client.get(f"{FILES}/{url}", params={"thumbnail": 1}).status_code == 415


_MISSING = [
    "common-media/shop/no-such-asset.png",
    "common-media/someone/care.jpg",
    "listings/take-a-hike/no-such.png",
    "listing-templates/heavy/assets%2Fnone.png",
    f"orders/{RECEIPT}/versions%2Fv9.png",
    "orders/not-a-receipt/photo%2F1.jpg",
    "designs/shop/no-such-art",
    "designs/someone/take-a-hike",
    "test-designs/shop/no-such-design",
    # A colour picked from a list this API handed out that resolves to nothing is
    # reported, not served as some other colour's photo.
    "templates/flat-lay-01/maroon",
    "templates/photoless/",
    "templates/does-not-exist/",
    "style-references/take-a-hike/designs%2Fnone.png",
    "style-references/take-a-hike/..%2F..%2Fshop.yaml",
    "style-references/no-such-listing/designs%2Ftake-a-hike.png",
    "style-references/take-a-hike/",
]
_NO_PICTURE_IN_ITS_FOLDER = [
    "listings/take-a-hike/listing.yaml",
    "listings/take-a-hike/..%2F..%2Fshop.yaml",
    "listings/take-a-hike/..%2Fother%2Fback.png",
    "listing-templates/heavy/template.yaml",
    "common-media/shop/..%2Fdesigns%2Ftake-a-hike.png",
    # An order shows only what is under its photo/, versions/ and print/.
    f"orders/{RECEIPT}/order.json",
    f"orders/{RECEIPT}/events.jsonl",
    f"orders/{RECEIPT}/print%2F..%2Forder.json",
    f"orders/{RECEIPT}/proofs%2F1%2Fdesign.png",
    f"orders/{RECEIPT}/runs%2F4270811257-1%2Fbrief.txt",
    f"orders/{RECEIPT}/photo%2F..%2Forder.json",
    f"orders/{RECEIPT}/versions%2F..%2F..%2F..%2Fshop.yaml",
    f"orders/{RECEIPT}/..%2F..%2Fshop.yaml",
    f"orders/{RECEIPT}/photo%5C..%5C..%5Cshop.yaml",
    f"orders/{RECEIPT}/C%3Ax.png",
]


@pytest.mark.parametrize(
    ("url", "status"),
    [(url, 404) for url in _MISSING] + [(url, 400) for url in _NO_PICTURE_IN_ITS_FOLDER],
)
def test_refuses_what_is_not_there_and_every_way_out_of_a_folder(
    client: TestClient, workspace: Workspace, url: str, status: int
) -> None:
    """A 400 for another file of the folder, or any spelling of a way out of it."""
    (workspace.templates_dir() / "photoless").mkdir()
    _picture(workspace.common_media_dir() / "care.jpg")
    _picture(workspace.order_dir(RECEIPT) / "proofs" / "1" / "design.png")
    _picture(workspace.listing_dir("other") / "back.png")
    workspace.listing_template_dir("heavy").mkdir(parents=True)
    workspace.listing_template_file("heavy").write_text("name: heavy\n", encoding="utf-8")

    for params in ({}, {"thumbnail": 1}):
        response = client.get(f"{FILES}/{url}", params=params)
        assert (response.status_code, response.headers["content-type"]) == (
            status,
            "application/json",
        )
        # The body never leaks a resolved workspace path.
        assert str(workspace.root) not in response.text


def test_an_unknown_scope_is_refused(client: TestClient) -> None:
    assert client.get(f"{FILES}/secrets/shop/shop.yaml").status_code == 422


@pytest.mark.skipif(os.name == "nt", reason="symlinks need elevation on Windows")
def test_a_symlink_out_of_its_folder_is_neither_listed_nor_served(
    client: TestClient, workspace: Workspace
) -> None:
    (workspace.listing_dir("take-a-hike") / "shop.png").symlink_to(workspace.root / "shop.yaml")

    assert client.get("/api/listings/take-a-hike/media-files").json() == []
    assert client.get(f"{FILES}/listings/take-a-hike/shop.png").status_code == 400


def test_concurrent_cold_thumbnail_requests_render_once(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from etsy_listings.server.api import files as files_api

    source = workspace.root / "designs" / "burst.png"
    source.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGBA", (400, 400), (10, 120, 200, 255)).save(source)

    calls = 0
    started = threading.Event()
    release = threading.Event()
    real_render = files_api._render_thumbnail

    def slow_render(path: Path, longest: int) -> bytes:
        nonlocal calls
        calls += 1
        started.set()
        release.wait(timeout=5)
        return real_render(path, longest)

    monkeypatch.setattr(files_api, "_render_thumbnail", slow_render)
    cache_dir = workspace.cache("thumbnails")

    with ThreadPoolExecutor(max_workers=3) as pool:
        first = pool.submit(files_api.thumbnail_response, source, cache_dir=cache_dir)
        assert started.wait(timeout=5)
        second = pool.submit(files_api.thumbnail_response, source, cache_dir=cache_dir)
        third = pool.submit(files_api.thumbnail_response, source, cache_dir=cache_dir)
        release.set()
        results = [f.result() for f in (first, second, third)]

    assert calls == 1
    assert all(r.status_code == 200 for r in results)
    assert results[0].body == results[1].body == results[2].body
