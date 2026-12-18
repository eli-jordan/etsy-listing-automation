"""``GET /api/listings/{name}/scene-preview`` for a Marigold template: the
prepared scene the render stage writes, or a refusal while maps are missing --
never Photo warp, and never a server error."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, a_context
from tests.support.marigold import listing_with_marigold

URL = f"/api/listings/{FIXTURE_LISTING}/scene-preview"


def test_a_prepared_template_previews_the_scene_the_render_stage_writes(
    workspace_root: Path,
) -> None:
    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    stage = RenderStage()
    desired = stage.desired(a_context(workspace_root), FIXTURE_LISTING, None)

    response = TestClient(create_app(workspace)).get(URL, params={"template": "shirt"})

    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/png"
    assert response.headers["X-Render-Identity"] == desired.works[0].current_hash


def test_an_unprepared_template_refuses_with_the_preparation_message(
    workspace_root: Path,
) -> None:
    workspace, _ = listing_with_marigold(workspace_root)

    response = TestClient(create_app(workspace)).get(URL, params={"template": "shirt"})

    assert response.status_code == 409
    assert "Prepare the template first" in response.json()["detail"]


def _position(workspace) -> dict[str, object]:
    from etsy_listings.core.render.positions import Pose, compose

    box = compose(
        template_state(workspace, "shirt").require().bounding_box,
        Pose(scale=0.9, offset_x=0.05, rotation=8),
    )
    return {"shirt": {"bounding_box": [point.model_dump() for point in box]}}


def test_a_saved_position_previews_its_fit_as_the_render_stage_renders_it(
    workspace_root: Path,
) -> None:
    """The fit is not stored when the preview is asked: the route fits it
    and waits, then shows the scene ``plan`` hashes (option B)."""
    from tests.support.builders import edit_listing
    from tests.support.marigold import listing_with_prepared_marigold

    workspace = listing_with_prepared_marigold(workspace_root)
    unpositioned = TestClient(create_app(workspace)).get(URL, params={"template": "shirt"})
    edit_listing(workspace_root, template_positions=_position(workspace))

    response = TestClient(create_app(workspace)).get(URL, params={"template": "shirt"})

    assert response.status_code == 200, response.text
    assert len(workspace.position_fits()) == 1
    desired = RenderStage().desired(a_context(workspace_root), FIXTURE_LISTING, None)
    identity = response.headers["X-Render-Identity"]
    assert identity == desired.works[0].current_hash
    assert identity != unpositioned.headers["X-Render-Identity"]
    again = TestClient(create_app(workspace)).get(URL, params={"template": "shirt"})
    assert again.content == response.content


def test_editor_scale_serves_webp_with_etag_304_and_invalidates_when_design_changes(
    workspace_root: Path,
) -> None:
    from io import BytesIO

    from PIL import Image

    from etsy_listings.server.api.imagecache import EDITOR_MAX_EDGE

    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    client = TestClient(create_app(workspace))

    first = client.get(URL, params={"template": "shirt", "scale": "editor"})
    assert first.status_code == 200, first.text
    assert first.headers["content-type"] == "image/webp"
    etag = first.headers["etag"]
    assert etag.endswith('/editor"')
    with Image.open(BytesIO(first.content)) as rendered:
        assert max(rendered.size) <= EDITOR_MAX_EDGE

    not_modified = client.get(
        URL,
        params={"template": "shirt", "scale": "editor"},
        headers={"If-None-Match": etag},
    )
    assert not_modified.status_code == 304
    assert not_modified.headers["etag"] == etag

    design = workspace.design_file("take-a-hike")
    Image.new("RGBA", (300, 300), (20, 180, 90, 255)).save(design)
    updated = client.get(
        URL,
        params={"template": "shirt", "scale": "editor"},
        headers={"If-None-Match": etag},
    )
    assert updated.status_code == 200
    assert updated.headers["etag"] != etag
    assert updated.content != first.content


def test_tile_scale_serves_small_webp_and_versioned_entry_sets_immutable_cache_control(
    workspace_root: Path,
) -> None:
    from io import BytesIO

    from PIL import Image

    from etsy_listings.server.api.scene_responses import IMMUTABLE_CACHE_CONTROL, TILE_MAX_EDGE

    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    client = TestClient(create_app(workspace))
    detail = client.get(f"/api/listings/{FIXTURE_LISTING}").json()
    entry_id = detail["media"][0]["id"]
    version = detail["picture_versions"][entry_id]["scene"]

    tile = client.get(
        URL,
        params={"template": "shirt", "scale": "tile", "entry": entry_id, "v": version},
    )
    assert tile.status_code == 200, tile.text
    assert tile.headers["content-type"] == "image/webp"
    assert tile.headers["etag"].endswith('/tile"')
    assert tile.headers["cache-control"] == IMMUTABLE_CACHE_CONTROL
    with Image.open(BytesIO(tile.content)) as rendered:
        assert max(rendered.size) <= TILE_MAX_EDGE


def _drop_full_scenes(workspace) -> None:
    """What the scene cache's budget does to a scene nobody has read for a while."""
    dropped = list(workspace.scene_cache_dir().glob("*.png"))
    assert dropped, "the editor preview kept no full scene"
    for png in dropped:
        png.unlink()


@pytest.fixture
def renders(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Counts every lease and composition, still doing them for real."""
    from etsy_listings.core.application import scene_previews
    from etsy_listings.core.preparation import scenes

    calls: list[str] = []
    real_lease, real_render = scene_previews.lease_scene, scenes.render_marigold_scene

    def counting_lease(*args, **kwargs):
        calls.append("lease")
        return real_lease(*args, **kwargs)

    def counting_render(*args, **kwargs):
        calls.append("render")
        return real_render(*args, **kwargs)

    monkeypatch.setattr(scene_previews, "lease_scene", counting_lease)
    monkeypatch.setattr(scenes, "render_marigold_scene", counting_render)
    return calls


SCENE_HEADERS = ("etag", "x-render-identity", "x-map-generation", "x-calibration-revision")


@pytest.mark.parametrize("server", ["running", "restarted"])
def test_editor_and_tile_webps_are_served_after_the_full_scene_is_dropped(
    workspace_root: Path, renders: list[str], server: str
) -> None:
    from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS

    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    client = TestClient(create_app(workspace))
    shown = {
        scale: client.get(URL, params={"template": "shirt", "scale": scale})
        for scale in ("editor", "tile")
    }
    _drop_full_scenes(workspace)
    if server == "restarted":
        PIXEL_DIGESTS.clear()
    renders.clear()

    for scale, first in shown.items():
        again = client.get(URL, params={"template": "shirt", "scale": scale})
        held = client.get(
            URL,
            params={"template": "shirt", "scale": scale},
            headers={"If-None-Match": first.headers["etag"]},
        )

        assert again.status_code == 200, again.text
        assert again.content == first.content
        assert held.status_code == 304
        for name in SCENE_HEADERS:
            assert again.headers[name] == first.headers[name]
            assert held.headers[name] == first.headers[name]
    assert renders == []
    assert not list(workspace.scene_cache_dir().glob("*.png"))


def test_a_full_scene_dropped_from_the_cache_is_rendered_again(
    workspace_root: Path, renders: list[str]
) -> None:
    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    client = TestClient(create_app(workspace))
    editor = client.get(URL, params={"template": "shirt", "scale": "editor"})
    _drop_full_scenes(workspace)
    renders.clear()

    full = client.get(URL, params={"template": "shirt", "scale": "full"})

    assert full.status_code == 200, full.text
    assert full.headers["content-type"] == "image/png"
    assert full.headers["x-render-identity"] == editor.headers["x-render-identity"]
    assert "lease" in renders
    assert list(workspace.scene_cache_dir().glob("*.png"))


def test_the_check_after_a_restart_trusts_a_right_remembered_scene_without_its_png(
    workspace_root: Path, renders: list[str]
) -> None:
    from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS

    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    client = TestClient(create_app(workspace))
    client.get(URL, params={"template": "shirt", "scale": "editor"})
    _drop_full_scenes(workspace)
    PIXEL_DIGESTS.clear()
    renders.clear()

    check = client.get(f"{URL}/check", params={"template": "shirt", "scale": "editor"})

    assert check.status_code == 200, check.text
    assert check.json() == {"changed": False}
    assert renders == []
