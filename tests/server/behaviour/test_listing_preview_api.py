"""``GET /api/listings/{name}/previews/{template}[/{colour}]``:
resolved through ``Workspace.preview_file`` and the *current* scene hash,
never through a path built from the URL -- CLAUDE.md's invariant on
``workspace`` owning the layout is explicit that this is exactly the kind of
endpoint it exists to guard.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.run import preview_listing
from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_lock, edit_listing, offline_context, write_design


def _client(workspace_root: Path) -> TestClient:
    workspace = Workspace.discover(root_override=workspace_root)
    return TestClient(create_app(workspace, context_factory=offline_context))


def _render_previews(workspace_root: Path) -> None:
    """Seed a real preview file the way a plan run's `previewing` phase
    would, without going through the executor -- this endpoint only needs the
    file to exist, not a full run."""
    workspace = Workspace.discover(root_override=workspace_root)
    ctx = offline_context(workspace, None)
    planned = build_plan(ctx, LISTING, a_lock(), [RenderStage()])
    preview_listing(ctx, planned)


class TestNotFound:
    def test_no_garment_profile_chosen_is_404(self, workspace_root: Path) -> None:
        edit_listing(workspace_root, garment_profile="")
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black")

        assert response.status_code == 404

    def test_a_referenced_scene_with_no_preview_rendered_yet_is_404(
        self, workspace_root: Path
    ) -> None:
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black")

        assert response.status_code == 404

    def test_the_no_colour_route_is_404_for_a_colour_matrix_template(
        self, workspace_root: Path
    ) -> None:
        """`flat-lay-01` is `colour-matrix`-kind, so every scene needs a
        colour -- the bare route must not accidentally match one anyway."""
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01")

        assert response.status_code == 404


class TestServesTheCurrentPreview:
    def test_a_rendered_preview_is_served_as_a_png(self, workspace_root: Path) -> None:
        _render_previews(workspace_root)
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black")

        assert response.status_code == 200
        assert response.headers["content-type"] == "image/png"
        assert response.headers["cache-control"] == "no-cache"
        assert "etag" in response.headers
        workspace = Workspace.discover(root_override=workspace_root)
        expected = next(
            p for p in (workspace.preview_dir(LISTING) / "flat-lay-01").glob("black-*.png")
        )
        assert response.content == expected.read_bytes()

    def test_every_referenced_colour_gets_its_own_file(self, workspace_root: Path) -> None:
        _render_previews(workspace_root)
        client = _client(workspace_root)

        black = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black").content
        ivory = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/ivory").content

        assert black != ivory

    def test_a_stale_preview_from_before_an_edit_is_not_served(self, workspace_root: Path) -> None:
        """Editing the design changes the scene's hash -- the old file is
        still sitting on disk (nothing has pruned it, since no plan has run
        since), but the endpoint must not serve it as if it still matched.
        """
        _render_previews(workspace_root)
        write_design(workspace_root, (4600, 5500))
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black")

        assert response.status_code == 404

    def test_no_lockfile_at_all_still_resolves_a_fresh_preview(self, workspace_root: Path) -> None:
        """The endpoint reads the lockfile through `Lockfile.read`, which
        answers `None` for a listing that has never been applied -- the
        render stage's own `desired()` already treats that as "nothing
        applied yet", not as an error."""
        _render_previews(workspace_root)
        lock_file = workspace_root / "listings" / LISTING / "state.lock.json"
        assert not lock_file.is_file(), "this fixture is never applied by this test"
        client = _client(workspace_root)

        response = client.get(f"/api/listings/{LISTING}/previews/flat-lay-01/black")

        assert response.status_code == 200


class TestByPlanHash:
    """With ``hash``, the file the reviewed plan named is read as it stands,
    without planning the listing again."""

    def _scene_hash(self, workspace_root: Path) -> str:
        workspace = Workspace.discover(root_override=workspace_root)
        planned = build_plan(offline_context(workspace, None), LISTING, a_lock(), [RenderStage()])
        snapshot = planned.plan.stage_plans[0].snapshot
        return next(s.scene_hash for s in snapshot.scenes if s.colour == "black")

    def test_serves_the_plans_preview_without_planning_again(
        self, workspace_root: Path, monkeypatch
    ) -> None:
        _render_previews(workspace_root)
        scene_hash = self._scene_hash(workspace_root)

        def no_planning(*args, **kwargs):
            raise AssertionError("a hash-addressed preview must not plan the listing")

        monkeypatch.setattr(RenderStage, "desired", no_planning)
        response = _client(workspace_root).get(
            f"/api/listings/{LISTING}/previews/flat-lay-01/black", params={"hash": scene_hash}
        )

        assert response.status_code == 200
        assert response.headers["content-type"] == "image/png"
        assert "immutable" in response.headers["cache-control"]
        assert "etag" in response.headers

    def test_hash_addressed_tile_preview_is_immutable_webp_and_answers_304(
        self, workspace_root: Path
    ) -> None:
        _render_previews(workspace_root)
        scene_hash = self._scene_hash(workspace_root)
        client = _client(workspace_root)
        url = f"/api/listings/{LISTING}/previews/flat-lay-01/black"

        first = client.get(url, params={"hash": scene_hash, "scale": "tile"})
        assert first.status_code == 200
        assert first.headers["content-type"] == "image/webp"
        assert "immutable" in first.headers["cache-control"]
        with Image.open(BytesIO(first.content)) as tile:
            assert max(tile.size) <= 360

        second = client.get(
            url,
            params={"hash": scene_hash, "scale": "tile"},
            headers={"If-None-Match": first.headers["etag"]},
        )
        assert second.status_code == 304

    def test_a_hash_with_no_preview_is_404(self, workspace_root: Path) -> None:
        response = _client(workspace_root).get(
            f"/api/listings/{LISTING}/previews/flat-lay-01/black", params={"hash": "0" * 64}
        )

        assert response.status_code == 404


class TestLayerPreview:
    """``GET /api/listings/{name}/layer-previews/{entry}?hash=``: the reviewed plan's
    layer render for one gallery entry (the deploy review, plan PR 5a)."""

    def test_serves_the_plans_layer_preview(self, workspace_root: Path) -> None:
        workspace = Workspace.discover(root_override=workspace_root)
        path = workspace.layer_preview_file(LISTING, "flat-lay-01-ivory", "a" * 64)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"\x89PNG layered")

        response = _client(workspace_root).get(
            f"/api/listings/{LISTING}/layer-previews/flat-lay-01-ivory", params={"hash": "a" * 64}
        )

        assert response.status_code == 200
        assert response.headers["content-type"] == "image/png"
        assert "immutable" in response.headers["cache-control"]
        assert "etag" in response.headers
        assert response.content == b"\x89PNG layered"

    def test_a_hash_with_no_layer_preview_is_404(self, workspace_root: Path) -> None:
        response = _client(workspace_root).get(
            f"/api/listings/{LISTING}/layer-previews/flat-lay-01-ivory", params={"hash": "0" * 64}
        )

        assert response.status_code == 404

    def test_layer_preview_tile_is_immutable_webp_and_answers_304(
        self, workspace_root: Path
    ) -> None:
        workspace = Workspace.discover(root_override=workspace_root)
        path = workspace.layer_preview_file(LISTING, "flat-lay-01-ivory", "b" * 64)
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGBA", (800, 800), (40, 120, 200, 255)).save(path, format="PNG")
        client = _client(workspace_root)
        url = f"/api/listings/{LISTING}/layer-previews/flat-lay-01-ivory"

        first = client.get(url, params={"hash": "b" * 64, "scale": "tile"})
        assert first.status_code == 200
        assert first.headers["content-type"] == "image/webp"
        assert "immutable" in first.headers["cache-control"]
        with Image.open(BytesIO(first.content)) as tile:
            assert max(tile.size) <= 360

        second = client.get(
            url,
            params={"hash": "b" * 64, "scale": "tile"},
            headers={"If-None-Match": first.headers["etag"]},
        )
        assert second.status_code == 304
