"""Behaviour tests for the calibrator's FastAPI endpoints, run through the real
render pipeline against the fixture workspace's synthetic templates -- no
network, no browser."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import imagecache, templates
from etsy_listings.server.api.app import create_app

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
FLAT = "/api/templates/flat-lay-01"
CHART = "/api/templates/colour-chart-01"


@pytest.fixture(autouse=True)
def _cold_preview_cache() -> None:
    """The preview memo is process-wide, and these tests write photos under
    it. Cleared per test so one can never be served another's bytes."""
    templates.PREVIEW_IMAGES.clear()


@pytest.fixture
def client(workspace_root: Path) -> TestClient:
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace))


def listed(client: TestClient) -> dict[str, dict[str, Any]]:
    return {t["name"]: t for t in client.get("/api/templates").json()}


def size(content: bytes) -> tuple[int, int]:
    with Image.open(BytesIO(content)) as image:
        return image.size


def png(colour: tuple[int, ...] = (200, 60, 60), mode: str = "RGB") -> bytes:
    buffer = BytesIO()
    Image.new(mode, (64, 80), colour).save(buffer, format="PNG")
    return buffer.getvalue()


def upload_design(client: TestClient, filename: str = "my-artwork.png") -> Any:
    file = (filename, png((200, 60, 60, 255), "RGBA"), "image/png")
    return client.post("/api/designs", files={"file": file})


def template_folder(workspace_root: Path, name: str, *filenames: str) -> Path:
    """A template the way one comes into being: a folder of photos the user
    put in the workspace. Nothing in the API creates one."""
    directory = workspace_root / "mockup-templates" / name
    directory.mkdir(parents=True, exist_ok=True)
    for filename in filenames:
        (directory / filename).write_bytes(png())
    return directory


def preview(client: TestClient, template: str = FLAT, query: str = "", **body: object) -> Any:
    config = client.get(f"{template}/config").json()
    return client.post(f"{template}/preview{query}", json={**config, **body})


def test_list_templates_includes_fixture_templates_with_kind_and_true_size(
    client: TestClient, workspace_root: Path
) -> None:
    """The client cannot measure the editor's downscaled image to learn what
    space its boxes are in, so the photo's size travels with the summary. The
    calibrator is what writes template.yaml, so an uncalibrated directory has
    to be listable too."""
    (workspace_root / "mockup-templates" / "not-calibrated-yet").mkdir()
    by_name = listed(client)
    assert by_name["flat-lay-01"]["kind"] == "colour-matrix"
    assert by_name["colour-chart-01"]["kind"] == "multiple"
    assert (by_name["colour-chart-01"]["width"], by_name["colour-chart-01"]["height"]) == (960, 576)
    assert (by_name["flat-lay-01"]["width"], by_name["flat-lay-01"]["height"]) == (480, 576)
    assert by_name["not-calibrated-yet"] == {
        "name": "not-calibrated-yet",
        "renderer": None,
        "maps": None,
        "kind": None,
        "colours": [],
        # No kind, so nothing to say about per-colour photos, nor to caption.
        "photos": [],
        "has_config": False,
        "status": "needs-calibration",
        "status_reason": "no kind set",
        # An empty directory: no photo to measure.
        "width": None,
        "height": None,
        "labels": [],
    }


def test_template_photos_name_files_that_exist(client: TestClient) -> None:
    """Where each scene really is, so the listings editor captions its preview
    with a real path. ADR-0014: a `multiple`/`single` template has one photo
    and no per-colour name."""
    by_name = listed(client)
    assert by_name["flat-lay-01"]["photos"] == [
        {"colour": c, "file": f"mockup-templates/flat-lay-01/{c}.png"}
        for c in ["black", "blue-jean", "ivory", "moss"]
    ]
    assert by_name["colour-chart-01"]["photos"] == [
        {"colour": None, "file": "mockup-templates/colour-chart-01/scene.png"}
    ]


def test_calibration_status_is_derived_from_the_config(client: TestClient) -> None:
    """There is no `calibrated:` flag, which could disagree with the config.
    Wireframe 2a: the count of uncoloured boxes says when you are done."""
    assert (
        listed(client)["flat-lay-01"]["status"],
        listed(client)["flat-lay-01"]["status_reason"],
    ) == (
        "calibrated",
        None,
    )
    config = client.get(f"{CHART}/config").json()
    config["placements"][0]["colour"] = ""
    client.put(
        f"{CHART}/config",
        json={"request_id": "update-colour", "config": config},
        headers={"If-Match": client.get(f"{CHART}/config").headers["etag"]},
    )
    chart = listed(client)["colour-chart-01"]
    assert (chart["status"], chart["status_reason"]) == ("needs-calibration", "1 box has no colour")


@pytest.mark.parametrize(
    ("path", "params"),
    [
        (f"{FLAT}/thumbnail", {}),
        (f"{CHART}/thumbnail", {}),
        (f"{FLAT}/photo", {"colour": "black"}),
        (f"{CHART}/photo", {}),
        (f"{FLAT}/design-preview", {"design": "take-a-hike", "colour": "black"}),
        # A listing template has no design of its own, so its editor previews
        # with the calibrator's test designs.
        (f"{FLAT}/design-preview", {"test_design": "bundled-grid", "colour": "black"}),
        # `multiple`-kind has no per-colour photo, so a stray colour is ignored.
        (f"{CHART}/design-preview", {"design": "take-a-hike", "colour": "not-a-real-colour"}),
    ],
)
def test_serves_a_png(client: TestClient, path: str, params: dict[str, str]) -> None:
    response = client.get(path, params=params)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content.startswith(PNG_MAGIC)


@pytest.mark.parametrize(
    ("path", "params", "status"),
    [
        # A colour picked from a list this API handed out that resolves to
        # nothing is reported, not served as some other colour's photo.
        (f"{FLAT}/thumbnail", {"colour": "maroon"}, 404),
        (f"{FLAT}/photo", {"colour": "maroon"}, 404),
        ("/api/templates/photoless/thumbnail", {}, 404),
        ("/api/templates/photoless/photo", {}, 404),
        # httpx normalises `..` out before sending, so this pins only that
        # nothing is served; the server-side refusal is the 400 test below.
        ("/api/templates/..%2F..%2Fetc/thumbnail", {}, 404),
        ("/api/templates/..%2F..%2Fetc/photo", {}, 404),
        ("/api/templates/..%2F..%2Fetc/config", {}, 404),
        ("/api/templates/does-not-exist/config", {}, 404),
        ("/api/templates/nope/colour-report", {}, 404),
        # The normal state of a folder nobody has given a kind yet: absent.
        ("/api/templates/fresh/config", {}, 404),
        (f"{FLAT}/design-preview", {"design": "take-a-hike", "test_design": "bundled-grid"}, 422),
        (f"{FLAT}/design-preview", {}, 422),
        (f"{FLAT}/design-preview", {"test_design": "nope"}, 404),
        (f"{FLAT}/design-preview", {"design": "no-such-design", "colour": "black"}, 404),
        (f"{FLAT}/design-preview", {"design": "take-a-hike", "colour": "not-a-real-colour"}, 404),
        (f"{FLAT}/swatch", {"colour": "not-a-real-colour"}, 404),
        (f"{CHART}/swatch", {"colour": "black"}, 404),
        ("/api/designs/no-such-design/thumbnail", {}, 404),
    ],
)
def test_refuses_a_read(
    client: TestClient, workspace_root: Path, path: str, params: dict[str, str], status: int
) -> None:
    (workspace_root / "mockup-templates" / "photoless").mkdir()
    template_folder(workspace_root, "fresh", "black.png")
    response = client.get(path, params=params)
    assert response.status_code == status
    # The body never leaks a resolved workspace path.
    assert "shop.yaml" not in response.text


def test_thumbnails_are_small_and_photos_and_previews_full_size(client: TestClient) -> None:
    """The rail stays cheap with a downscaled photo per template; the editor's
    preview stage must not be stuck showing that 160px tile."""
    thumb = size(client.get(f"{FLAT}/thumbnail", params={"colour": "black"}).content)
    assert max(thumb) <= 160
    photo = size(client.get(f"{FLAT}/photo", params={"colour": "black"}).content)
    design = client.get(
        f"{FLAT}/design-preview", params={"design": "take-a-hike", "colour": "black"}
    )
    assert photo[0] > thumb[0]
    assert size(design.content)[0] > thumb[0]


def test_thumbnail_serves_the_asked_for_colours_own_photo(client: TestClient) -> None:
    """The fixture's ivory garment is far lighter than its black one, so the
    two responses cannot be the same photo."""

    def brightness(colour: str) -> float:
        payload = client.get(f"{FLAT}/thumbnail", params={"colour": colour}).content
        with Image.open(BytesIO(payload)) as img:
            return float(np.asarray(img.convert("L"), dtype=np.float64).mean())

    assert brightness("ivory") > brightness("black") + 50


class TestDesignLibrary:
    """The calibration-design library is open: the grid target says nothing
    about how a real ink weight sits on a real garment."""

    def test_lists_the_bundled_designs_with_labels(self, client: TestClient) -> None:
        designs = client.get("/api/designs").json()
        by_id = {d["id"]: d for d in designs}
        assert by_id["bundled-grid"]["label"] == "Grid / ruler target"
        assert by_id["bundled-on-light"]["label"] == "Sample art · light ink"
        assert by_id["bundled-on-dark"]["label"] == "Sample art · dark ink"
        assert {d["source"] for d in designs} == {"bundled"}

    def test_an_uploaded_design_joins_the_library_and_previews(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        upload = upload_design(client)
        assert upload.status_code == 200
        assert upload.json()["id"] == "my-artwork"
        by_id = {d["id"]: d for d in client.get("/api/designs").json()}
        assert by_id["my-artwork"]["source"] == "upload"
        # In the workspace, not the repo.
        assert (workspace_root / "test-designs" / "my-artwork.png").is_file()
        rendered = preview(client, colour="black", design="my-artwork")
        assert rendered.status_code == 200
        assert rendered.headers["content-type"] == "image/png"
        # The listing-template editor's preview-design row shows it.
        for design in ["bundled-grid", "my-artwork"]:
            thumbnail = client.get(f"/api/designs/{design}/thumbnail")
            assert thumbnail.headers["content-type"] == "image/png"

    def test_an_unknown_design_is_a_404_not_a_crash(self, client: TestClient) -> None:
        """A stale id from a fetched list is missing, not a 500."""
        response = preview(client, colour="black", design="no-such-design")
        assert response.status_code == 404
        assert "no-such-design" in response.json()["detail"]

    @pytest.mark.parametrize(
        "file",
        [("../../evil.png", png(), "image/png"), ("notes.txt", b"not a png", "text/plain")],
    )
    def test_upload_refuses(self, client: TestClient, file: tuple[str, bytes, str]) -> None:
        assert client.post("/api/designs", files={"file": file}).status_code == 422


class TestAssigningAKind:
    """Wireframe 2a asks what kind a template is first, with its photos on
    screen."""

    def test_assigning_colour_matrix_writes_a_config_with_a_starting_box(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        template_folder(workspace_root, "fresh", "black.png", "ivory.png")
        response = client.post("/api/templates/fresh/kind", json={"kind": "colour-matrix"})
        assert response.status_code == 200

        config = client.get("/api/templates/fresh/config").json()
        assert config["kind"] == "colour-matrix"
        assert len(config["bounding_box"]) == 4

    @pytest.mark.parametrize(
        ("template", "photos", "status", "detail"),
        [
            # One photo, one scene: `single` for a set is a mistake to report.
            ("fresh", ["a.png", "b.png"], 422, "one photo"),
            ("empty", [], 422, "no photos"),
            # Changing kind would discard the calibration already done.
            ("flat-lay-01", None, 409, None),
            ("nope", None, 404, None),
        ],
    )
    def test_refused(  # noqa: PLR0917 -- a table's columns
        self,
        client: TestClient,
        workspace_root: Path,
        template: str,
        photos: list[str] | None,
        status: int,
        detail: str | None,
    ) -> None:
        if photos is not None:
            template_folder(workspace_root, template, *photos)
        response = client.post(f"/api/templates/{template}/kind", json={"kind": "single"})
        assert response.status_code == status
        if detail is not None:
            assert detail in response.json()["detail"]


def test_reports_the_colour_each_filename_yields(client: TestClient) -> None:
    """ADR-0004 makes the filename the source of truth; this only reports it."""
    assert client.get(f"{FLAT}/colour-report").json() == [
        {"filename": f"{c}.png", "colour": c, "clean": True}
        for c in ["black", "blue-jean", "ivory", "moss"]
    ]


def test_get_and_put_config(client: TestClient) -> None:
    response = client.get(f"{FLAT}/config")
    body = response.json()
    assert body["kind"] == "colour-matrix"
    assert set(body["bounding_box"][0]) == {"x", "y"}
    assert body["renderer"]["config"]["shade"]["enabled"] is True
    assert "last-modified" in response.headers
    assert response.headers["cache-control"] == "no-store"

    new_box = [{"x": 10, "y": 10}, {"x": 200, "y": 10}, {"x": 200, "y": 200}, {"x": 10, "y": 200}]
    put = client.put(
        f"{FLAT}/config",
        json={"request_id": "update-box", "config": {**body, "bounding_box": new_box}},
        headers={"If-Match": response.headers["etag"]},
    )
    assert put.json()["bounding_box"] == new_box
    assert client.get(f"{FLAT}/config").json()["bounding_box"] == new_box


def test_preview_renders_a_real_png_through_the_renderer(client: TestClient) -> None:
    flat = preview(client, colour="black")
    assert flat.headers["content-type"] == "image/png"
    assert flat.content.startswith(PNG_MAGIC)
    assert preview(client, colour="not-a-real-colour").status_code == 404
    # The full composite for multiple-kind, at the photo's own size by default.
    assert len(client.get(f"{CHART}/config").json()["placements"]) == 2
    chart = preview(client, CHART)
    assert chart.headers["content-type"] == "image/png"
    assert size(chart.content) == TestPreviewScale.CHART_SIZE


def test_a_swatch_is_sampled_off_the_colour_s_own_photo(client: TestClient) -> None:
    hex_value = client.get(f"{FLAT}/swatch", params={"colour": "black"}).json()["hex"]
    assert hex_value.startswith("#")
    assert len(hex_value) == 7


class TestPreviewScale:
    """The editor's canvas and the Preview tab are the same render at two
    sizes. Boxes arrive at the photo's true size, so rendering onto a
    downscaled base means scaling them to match."""

    CHART_SIZE = (960, 576)
    """``colour-chart-01`` in the fixture workspace (generate_test_assets.py)."""

    def test_editor_scale_caps_the_longest_edge_and_comes_back_as_webp(
        self, client: TestClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # The 480x576 colour set is inside the cap and not blown up.
        assert size(preview(client, query="?scale=editor", colour="black").content) == (480, 576)
        monkeypatch.setattr(imagecache, "EDITOR_MAX_EDGE", 240)
        response = preview(client, CHART, "?scale=editor")
        assert response.headers["content-type"] == "image/webp"
        # 960x576 capped on the width, aspect preserved.
        assert size(response.content) == (240, 144)
        assert preview(client, query="?scale=thumbnail", colour="black").status_code == 422

    def test_the_box_is_scaled_onto_the_smaller_canvas(
        self, client: TestClient, workspace_root: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """A box in the bottom-right quadrant still prints there on a canvas an
        eighth the size; unscaled, it would miss a 120px canvas entirely."""
        monkeypatch.setattr(imagecache, "EDITOR_MAX_EDGE", 120)
        width, height = self.CHART_SIZE
        box = [(0.55, 0.55), (0.95, 0.55), (0.95, 0.95), (0.55, 0.95)]
        placement = {
            "id": "scaled-shirt",
            "colour": "black",
            "bounding_box": [{"x": width * x, "y": height * y} for x, y in box],
        }
        response = preview(client, CHART, "?scale=editor", placements=[placement])
        assert response.status_code == 200

        with Image.open(BytesIO(response.content)) as rendered:
            painted = np.asarray(rendered.convert("RGB"), dtype=np.int16)
        scene = workspace_root / "mockup-templates" / "colour-chart-01" / "scene.png"
        with Image.open(scene) as photo:
            bare = np.asarray(
                photo.convert("RGB").resize(painted.shape[1::-1], Image.Resampling.LANCZOS),
                dtype=np.int16,
            )

        changed = np.abs(painted - bare).sum(axis=2) > 24
        assert changed.any(), "nothing was printed -- the box missed the canvas entirely"
        rows, cols = np.nonzero(changed)
        h, w = changed.shape
        # Every printed pixel in the bottom-right quadrant, and the design
        # reaching most of the way across it.
        assert rows.min() >= h * 0.5
        assert cols.min() >= w * 0.5
        assert cols.max() >= w * 0.85


SQUARE = [{"x": 0, "y": 0}, {"x": 100, "y": 0}, {"x": 100, "y": 100}, {"x": 0, "y": 100}]


def test_preview_wrong_body_shape_for_kind_is_rejected(client: TestClient) -> None:
    """A well-formed colour-matrix body at a multiple-kind template is refused
    with the endpoint's own sentence, not mere request validation."""
    response = client.post(
        f"{CHART}/preview",
        json={
            "renderer": {"type": "photo-warp", "config": {}},
            "colour": "black",
            "bounding_box": SQUARE,
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "expected a multiple preview body"


SINGLE_CONFIG: dict[str, object] = {
    "kind": "single",
    "colour": None,
    "bounding_box": SQUARE,
    "renderer": {
        "type": "photo-warp",
        "config": {
            "displace": {"enabled": False, "strength": 0.0},
            "shade": {"enabled": True, "opacity": 0.6, "blend": "soft-light"},
        },
    },
}
"""A valid body, so the PUT below is refused for its *name* rather than
bouncing off request validation before the name is ever looked at."""


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/api/templates/bad%3Aname/config", None),
        ("GET", "/api/templates/bad%3Aname/thumbnail", None),
        ("GET", "/api/templates/bad%3Aname/photo", None),
        ("GET", "/api/templates/bad%3Aname/colour-report", None),
        ("POST", "/api/templates/bad%3Aname/kind", {"kind": "single"}),
        ("PUT", "/api/templates/bad%3Aname/config", SINGLE_CONFIG),
        # A *design* id, reaching the same rule through the preview endpoint's
        # test-design library, in an otherwise valid body.
        (
            "POST",
            f"{FLAT}/preview",
            {
                "colour": "black",
                "bounding_box": SQUARE,
                "renderer": SINGLE_CONFIG["renderer"],
                "design": "a:b",
            },
        ),
    ],
)
def test_an_unusable_name_is_a_400_from_every_endpoint(
    client: TestClient, method: str, path: str, body: dict[str, object] | None
) -> None:
    """One rule, on the app rather than in each endpoint. A colon, not
    ``../..``: ``_segment`` refuses it outright, where httpx would normalise a
    traversal out of the URL before it was sent."""
    response = client.request(method, path, json=body)
    assert response.status_code == 400
    # The refusal names what it refused, and never leaks a resolved path.
    assert "shop.yaml" not in response.text


class TestFilenamesBecomeColourSlugs:
    """ADR-0004: a colour-matrix photo's filename *is* the slugified colour,
    so what the rail lists is what `/preview` accepts and what a listing may
    reference."""

    @staticmethod
    def _messy_set(workspace_root: Path, *filenames: str) -> Path:
        directory = workspace_root / "mockup-templates" / "messy"
        directory.mkdir()
        for filename in filenames:
            Image.new("RGB", (120, 90), (90, 90, 90)).save(directory / filename)
        return directory

    def test_the_renamed_colour_is_the_one_the_api_reports_and_can_preview(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        self._messy_set(workspace_root, "Heather Grey.png")
        client.post("/api/templates/messy/kind", json={"kind": "colour-matrix"})

        assert listed(client)["messy"]["colours"] == ["heather-grey"]
        rendered = preview(client, "/api/templates/messy", colour="heather-grey")
        assert rendered.status_code == 200
        assert rendered.headers["content-type"] == "image/png"

    def test_two_photos_colliding_on_one_slug_are_refused(
        self, client: TestClient, workspace_root: Path
    ) -> None:
        """Renaming both would silently destroy one."""
        self._messy_set(workspace_root, "Heather Grey.png", "Heather-Grey.png")

        response = client.post("/api/templates/messy/kind", json={"kind": "colour-matrix"})
        assert response.status_code == 422
        assert "heather-grey" in response.json()["detail"]


def test_health_endpoint(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_unsaved_marigold_cannot_render_over_saved_photo_warp(client: TestClient) -> None:
    response = preview(client, colour="black", renderer={"type": "marigold", "config": {}})
    assert response.status_code == 409
    assert "Save the Marigold renderer selection" in response.json()["detail"]


@pytest.mark.parametrize("old_field", ["shade", "displace"])
def test_preview_rejects_mixed_old_settings(client: TestClient, old_field: str) -> None:
    config = client.get(f"{FLAT}/config").json()
    response = preview(
        client, colour="black", **{old_field: config["renderer"]["config"][old_field]}
    )
    assert response.status_code == 422


def test_a_rename_moves_the_template_and_reports_what_followed(client: TestClient) -> None:
    response = client.post(f"{FLAT}/rename", json={"new_name": "cc1717-flat"})

    assert response.status_code == 200
    assert response.json() == {
        "name": "cc1717-flat",
        "updated": [
            "garment-profiles/comfort-colors-1717.yaml",
            "listings/take-a-hike/listing.yaml",
        ],
        "unresolved": [],
    }
    assert client.get("/api/templates/cc1717-flat/config").status_code == 200
    assert client.get(f"{FLAT}/config").status_code == 404


@pytest.mark.parametrize(
    ("template", "new_name", "status"),
    [
        ("no-such-template", "anything", 404),
        ("flat-lay-01", "colour-chart-01", 409),
        ("flat-lay-01", "a:b", 400),
    ],
)
def test_a_refused_rename_says_why(
    client: TestClient, template: str, new_name: str, status: int
) -> None:
    response = client.post(f"/api/templates/{template}/rename", json={"new_name": new_name})

    assert response.status_code == status
    assert response.json()["detail"]


def test_one_template_needing_repair_does_not_take_the_list_down(
    client: TestClient, workspace_root: Path
) -> None:
    """Listing templates is how the seller reaches the UI that repairs one."""
    transaction = (
        workspace_root / "mockup-templates" / "flat-lay-01" / "_renderer"
    ) / "calibration-transaction"
    transaction.mkdir(parents=True)
    (transaction / "manifest.json").write_bytes(b"corrupted")

    by_name = listed(client)

    assert "repair" in by_name["flat-lay-01"]["status_reason"]
    assert by_name["colour-chart-01"]["status"] == "calibrated"


def test_a_template_file_that_will_not_parse_is_not_answered_as_missing(
    client: TestClient, workspace_root: Path
) -> None:
    config = workspace_root / "mockup-templates" / "flat-lay-01" / "template.yaml"
    config.write_text("kind: [unclosed", encoding="utf-8")

    response = client.get(f"{FLAT}/config")

    assert response.status_code == 409
    assert "not valid YAML" in response.json()["detail"]
