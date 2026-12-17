"""``GET /api/mockup-preview`` and its ``/artwork`` (customizable designs, *Proof
mockup*): one design file anywhere in the workspace, on a mockup template at a
chosen position and colour. The listing's proof mockup and an order's own
mockup both preview through it, the order printing a version under its folder.

The expected picture is composed from render primitives (``expected_scene``),
never by asking ``saved_scene`` again.
"""

from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.render.positions import Pose, compose
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import scene_responses
from etsy_listings.server.api.imagecache import LIVE_ARTWORK_EDGE

from tests.support.scenes import expected_scene, stored_design

URL = "/api/mockup-preview"
VERSION = "orders/4271093384/versions/v1.png"


def _image(root: Path, ref: str, size: tuple[int, int] = (240, 300), alpha: int = 255) -> str:
    path = stored_design(root, ref)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGBA", size, (200, 30, 30, alpha)).save(path)
    return ref


def _get(client: TestClient, **params: str) -> bytes:
    response = client.get(URL, params=params)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/png"
    return response.content


class TestComposesTheDesign:
    def test_an_order_version_prints_at_the_templates_own_box(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = _image(workspace_root, VERSION)

        picture = _get(client, design=design, template="flat-lay-01", colour="ivory")

        assert picture == expected_scene(workspace_root, "flat-lay-01", "ivory", {"ivory": design})

    def test_a_position_moves_the_print(self, workspace_root: Path, client: TestClient) -> None:
        design = _image(workspace_root, VERSION)
        workspace = Workspace.discover(root_override=workspace_root)
        box = template_state(workspace, "flat-lay-01").require().bounding_box
        moved = compose(box, Pose(scale=0.9, offset_x=-0.06, rotation=10))
        position = {"bounding_box": [p.model_dump() for p in moved]}

        picture = _get(
            client,
            design=design,
            template="flat-lay-01",
            colour="black",
            position=json.dumps(position),
        )

        assert picture == expected_scene(
            workspace_root, "flat-lay-01", "black", {"black": design}, boxes={None: moved}
        )
        assert picture != expected_scene(workspace_root, "flat-lay-01", "black", {"black": design})

    def test_a_multiple_template_prints_the_design_on_every_placement(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = _image(workspace_root, "listings/take-a-hike/samples/proof.png")

        picture = _get(client, design=design, template="colour-chart-01")

        assert picture == expected_scene(
            workspace_root, "colour-chart-01", None, {"black": design, "moss": design}
        )

    def test_the_editor_scale_is_a_smaller_webp(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = _image(workspace_root, VERSION)

        response = client.get(
            URL,
            params={
                "design": design,
                "template": "flat-lay-01",
                "colour": "ivory",
                "scale": "editor",
            },
        )

        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == "image/webp"

    def test_tile_and_editor_webps_cache_on_disk_and_answer_304_without_recomposing(
        self, workspace_root: Path, client: TestClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        design = _image(workspace_root, VERSION)
        params = {"design": design, "template": "flat-lay-01", "colour": "ivory", "scale": "tile"}

        first = client.get(URL, params=params)
        assert first.status_code == 200, first.text
        assert first.headers["content-type"] == "image/webp"
        assert "etag" in first.headers
        assert first.headers["cache-control"] == "no-cache"
        with Image.open(BytesIO(first.content)) as tile:
            assert max(tile.size) <= scene_responses.TILE_MAX_EDGE

        def must_not_recompose(*args: object, **kwargs: object) -> object:
            raise AssertionError("cached mockup preview must not re-compose")

        monkeypatch.setattr(scene_responses, "remembered_scene", must_not_recompose)
        monkeypatch.setattr(scene_responses, "saved_scene", must_not_recompose)

        not_modified = client.get(
            URL, params=params, headers={"If-None-Match": first.headers["etag"]}
        )
        assert not_modified.status_code == 304

        scene_responses._WEBP_CACHE.clear()
        from_disk = client.get(URL, params={**params, "scale": "editor"})
        assert from_disk.status_code == 200
        assert from_disk.headers["content-type"] == "image/webp"
        assert "etag" in from_disk.headers

    def test_template_design_preview_caches_webp_and_answers_304(
        self, workspace_root: Path, client: TestClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        url = "/api/templates/flat-lay-01/design-preview"
        params = {"test_design": "bundled-grid", "colour": "ivory", "scale": "editor"}

        first = client.get(url, params=params)
        assert first.status_code == 200, first.text
        assert first.headers["content-type"] == "image/webp"
        assert "etag" in first.headers

        def must_not_recompose(*args: object, **kwargs: object) -> object:
            raise AssertionError("cached design-preview must not re-compose")

        monkeypatch.setattr(scene_responses, "remembered_scene", must_not_recompose)
        monkeypatch.setattr(scene_responses, "saved_scene", must_not_recompose)

        not_modified = client.get(
            url, params=params, headers={"If-None-Match": first.headers["etag"]}
        )
        assert not_modified.status_code == 304

        scene_responses._WEBP_CACHE.clear()
        tile = client.get(url, params={**params, "scale": "tile"})
        assert tile.status_code == 200
        assert tile.headers["content-type"] == "image/webp"

    def test_test_design_image_returns_etag_and_304(self, client: TestClient) -> None:
        first = client.get("/api/designs/bundled-grid/image")
        assert first.status_code == 200
        assert first.headers["content-type"] == "image/png"
        assert "etag" in first.headers

        second = client.get(
            "/api/designs/bundled-grid/image", headers={"If-None-Match": first.headers["etag"]}
        )
        assert second.status_code == 304


class TestKeyColourDesigns:
    """A listing's style reference may sit on a flat key colour. The preview cuts it out, as the
    app does each design before it saves it."""

    @staticmethod
    def _on_magenta(root: Path, ref: str) -> str:
        path = stored_design(root, ref)
        path.parent.mkdir(parents=True, exist_ok=True)
        image = Image.new("RGB", (240, 300), (253, 1, 252))
        image.paste((30, 120, 40), (60, 80, 180, 220))
        image.save(path)
        return ref

    def test_a_design_on_its_key_colour_prints_as_its_cutout(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = self._on_magenta(workspace_root, VERSION)
        cut = workspace_root / "expected" / "cut.png"
        cut_out(stored_design(workspace_root, design), cut)

        picture = _get(client, design=design, template="flat-lay-01", colour="ivory")

        assert picture == expected_scene(
            workspace_root, "flat-lay-01", "ivory", {"ivory": "expected/cut.png"}
        )

    def test_an_opaque_design_with_no_key_colour_is_refused(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        path = stored_design(workspace_root, VERSION)
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.radial_gradient("L").convert("RGB").save(path)

        response = client.get(URL, params={"design": VERSION, "template": "flat-lay-01"})

        assert response.status_code == 422


class TestRefuses:
    @pytest.mark.parametrize(
        "design", ["../outside.png", "C:/Windows/win.png", "/etc/passwd", "orders/../../x.png"]
    )
    def test_a_design_outside_the_workspace(self, client: TestClient, design: str) -> None:
        response = client.get(URL, params={"design": design, "template": "flat-lay-01"})

        assert response.status_code == 422, response.text

    def test_a_design_that_is_not_there(self, client: TestClient) -> None:
        response = client.get(
            URL, params={"design": VERSION, "template": "flat-lay-01", "colour": "ivory"}
        )

        assert response.status_code == 404, response.text

    def test_an_unknown_template(self, workspace_root: Path, client: TestClient) -> None:
        design = _image(workspace_root, VERSION)

        response = client.get(URL, params={"design": design, "template": "no-such-template"})

        assert response.status_code == 404, response.text

    def test_a_colour_with_no_photo(self, workspace_root: Path, client: TestClient) -> None:
        design = _image(workspace_root, VERSION)

        response = client.get(
            URL, params={"design": design, "template": "flat-lay-01", "colour": "not-a-colour"}
        )

        assert response.status_code == 404, response.text

    def test_a_position_that_is_not_a_template_position(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = _image(workspace_root, VERSION)

        response = client.get(
            URL,
            params={
                "design": design,
                "template": "flat-lay-01",
                "colour": "ivory",
                "position": json.dumps({"bounding_box": [{"x": 1}]}),
            },
        )

        assert response.status_code == 422, response.text


class TestArtwork:
    def test_it_keeps_transparency_and_never_exceeds_the_live_edge(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        design = _image(
            workspace_root, VERSION, size=(LIVE_ARTWORK_EDGE * 2, LIVE_ARTWORK_EDGE), alpha=0
        )

        response = client.get(f"{URL}/artwork", params={"design": design})

        assert response.status_code == 200, response.text
        with Image.open(BytesIO(response.content)) as image:
            assert image.size == (LIVE_ARTWORK_EDGE, LIVE_ARTWORK_EDGE // 2)
            assert image.convert("RGBA").getpixel((5, 5))[3] == 0

    def test_a_design_outside_the_workspace_is_refused(self, client: TestClient) -> None:
        response = client.get(f"{URL}/artwork", params={"design": "../outside.png"})

        assert response.status_code == 422, response.text


class TestPrintArea:
    """A listing that designs per order, before it has a sample: the Variants preview shows
    the shirt with a dashed outline where each order's design prints."""

    def test_the_outline_prints_at_the_templates_own_box(
        self, workspace_root: Path, client: TestClient
    ) -> None:
        response = client.get(
            f"{URL}/print-area", params={"template": "flat-lay-01", "colour": "ivory"}
        )
        assert response.status_code == 200, response.text
        outline = workspace_root / ".cache" / "mockup-cutouts" / "print-area-outline-v1.png"
        relative = outline.relative_to(workspace_root).as_posix()

        assert response.content == expected_scene(
            workspace_root, "flat-lay-01", "ivory", {"ivory": relative}
        )
        with Image.open(outline) as image:
            assert image.mode == "RGBA"
            assert image.getpixel((500, 200))[3] == 0

    def test_an_unknown_template_is_not_found(self, client: TestClient) -> None:
        response = client.get(f"{URL}/print-area", params={"template": "nope", "colour": "ivory"})

        assert response.status_code == 404

    def test_print_area_caches_editor_webp_and_answers_304(
        self, client: TestClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        params = {"template": "flat-lay-01", "colour": "ivory", "scale": "editor"}
        first = client.get(f"{URL}/print-area", params=params)
        assert first.status_code == 200, first.text
        assert first.headers["content-type"] == "image/webp"
        assert "etag" in first.headers

        def must_not_recompose(*args: object, **kwargs: object) -> object:
            raise AssertionError("cached print-area must not re-compose")

        monkeypatch.setattr(scene_responses, "remembered_scene", must_not_recompose)
        monkeypatch.setattr(scene_responses, "saved_scene", must_not_recompose)

        not_modified = client.get(
            f"{URL}/print-area", params=params, headers={"If-None-Match": first.headers["etag"]}
        )
        assert not_modified.status_code == 304
