"""Pixel digests kept across a restart, for the Listing Images preview only.

A scene composed before a restart sits in the scene cache, but finding it
means knowing its files' pixel digests, which only this process's memory
held -- so the first view after a restart decoded the photo and every design
again. ``remembered_scene`` reads the digests kept on disk instead, and
``remembered_scene_was_wrong`` checks that answer afterwards. Render and
deploy go on computing them.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.application import scene_previews
from etsy_listings.core.application.listing_reads import listing_scenes
from etsy_listings.core.application.scene_previews import (
    DISK_IMAGES,
    RenderedScene,
    SceneLayers,
    peek_scene_identity,
    remembered_scene,
    remembered_scene_was_wrong,
    saved_scene,
)
from etsy_listings.core.engine import build_plan, execute
from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.errors import MissingError
from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS, RememberedDigests
from etsy_listings.core.workspace import Workspace, layout
from etsy_listings.core.workspace.sqlite import cache_db

from tests.support.builders import FIXTURE_LISTING, a_context, a_lock
from tests.support.marigold import listing_with_marigold

TEMPLATE = "flat-lay-01"


def _layers(workspace: Workspace) -> SceneLayers:
    return SceneLayers("black", listing_scenes(workspace, FIXTURE_LISTING).artwork(None))


def _shown(workspace: Workspace) -> RenderedScene:
    picture = remembered_scene(workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES)
    assert isinstance(picture, RenderedScene)
    return picture


def _saved(workspace: Workspace) -> RenderedScene:
    picture = saved_scene(workspace, TEMPLATE, _layers(workspace), size="full", images=DISK_IMAGES)
    assert isinstance(picture, RenderedScene)
    return picture


def _restart() -> None:
    PIXEL_DIGESTS.clear()


@pytest.fixture
def no_decoding(monkeypatch) -> None:
    def refuse(path, load=None):
        raise AssertionError(f"decoded {path}")

    monkeypatch.setattr(PIXEL_DIGESTS, "decode_photo", refuse)
    monkeypatch.setattr(PIXEL_DIGESTS, "decode_design", refuse)


@pytest.fixture
def decodes(monkeypatch) -> list[Path]:
    seen: list[Path] = []
    real = PIXEL_DIGESTS.decode_photo

    def counting(path, *args):
        seen.append(path)
        return real(path, *args)

    monkeypatch.setattr(PIXEL_DIGESTS, "decode_photo", counting)
    return seen


def test_after_a_restart_the_preview_finds_its_scene_without_decoding(
    workspace_root, request
) -> None:
    workspace = a_context(workspace_root).workspace
    first = _saved(workspace)
    _restart()
    request.getfixturevalue("no_decoding")

    shown = _shown(workspace)

    assert shown.png == first.png
    assert shown.render_identity == first.render_identity
    assert shown.remembered
    assert not workspace.cache(layout.PIXEL_DIGESTS_DIR).exists()


def test_a_marigold_scene_after_a_restart_is_found_without_decoding(
    workspace_root, request
) -> None:
    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    layers = SceneLayers(None, lambda _colour: workspace.design_file("take-a-hike"))
    first = saved_scene(workspace, "shirt", layers, size="full", images=DISK_IMAGES)
    _restart()
    request.getfixturevalue("no_decoding")

    shown = remembered_scene(workspace, "shirt", layers, images=DISK_IMAGES)

    assert isinstance(shown, RenderedScene)
    assert isinstance(first, RenderedScene)
    assert shown.render_identity == first.render_identity
    assert shown.remembered


def test_a_saved_scene_after_a_restart_computes_its_digests(workspace_root, decodes) -> None:
    workspace = a_context(workspace_root).workspace
    _saved(workspace)
    _restart()
    decodes.clear()

    again = _saved(workspace)

    assert decodes, "a saved scene trusted a remembered digest"
    assert not again.remembered


def test_a_digest_this_process_computed_is_not_reported_as_remembered(workspace_root) -> None:
    workspace = a_context(workspace_root).workspace
    _saved(workspace)

    assert not _shown(workspace).remembered
    assert not remembered_scene_was_wrong(
        workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES
    )


def _forge_design_digest(workspace: Workspace, design: Path, digest: str) -> None:
    """Records ``digest`` against the design's *current* stamp: a remembered
    digest gone wrong while the file's stamp still matched."""
    current = PIXEL_DIGESTS.design(design)
    assert current is not None
    with cache_db(workspace).write() as conn:
        updated = conn.execute(
            "UPDATE pixel_digests SET digest = ? WHERE kind = 'design' AND path_key = ? "
            "AND digest = ?",
            (digest, str(design.resolve()).casefold(), current),
        ).rowcount
    assert updated == 1, "the design's digest was not remembered"


def test_remembered_digest_invalidates_when_file_version_changes(workspace_root) -> None:
    workspace = a_context(workspace_root).workspace
    design = workspace.design_file("take-a-hike")
    _saved(workspace)
    store = RememberedDigests(workspace)
    assert store.recall("design", design) is not None

    Image.new("RGBA", (32, 32), "blue").save(design)
    _restart()

    assert store.recall("design", design) is None


def test_a_wrong_remembered_digest_is_reported_and_corrected(workspace_root) -> None:
    workspace = a_context(workspace_root).workspace
    design = workspace.design_file("take-a-hike")
    before = _saved(workspace)
    old_digest = PIXEL_DIGESTS.design(design)
    assert old_digest is not None
    Image.new("RGBA", (16, 16), "red").save(design)
    actual = _saved(workspace)
    _forge_design_digest(workspace, design, old_digest)
    _restart()

    assert _shown(workspace).render_identity == before.render_identity
    assert remembered_scene_was_wrong(workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES)

    _restart()
    corrected = _shown(workspace)
    assert corrected.render_identity == actual.render_identity
    assert corrected.remembered
    assert not remembered_scene_was_wrong(
        workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES
    )


def test_apply_renders_from_the_pixels_whatever_was_remembered(workspace_root) -> None:
    ctx = a_context(workspace_root)
    workspace = ctx.workspace
    design = workspace.design_file("take-a-hike")
    _saved(workspace)
    old_digest = PIXEL_DIGESTS.design(design)
    assert old_digest is not None
    Image.new("RGBA", (16, 16), "red").save(design)
    actual = _saved(workspace)
    _forge_design_digest(workspace, design, old_digest)
    _restart()

    execute(ctx, build_plan(ctx, FIXTURE_LISTING, a_lock(), (RenderStage(),)), a_lock())

    rendered = workspace.render_file(FIXTURE_LISTING, TEMPLATE, "black").read_bytes()
    assert rendered == actual.png


def test_a_wrong_remembered_digest_is_reported_after_its_full_scene_is_dropped(
    workspace_root,
) -> None:
    """The preview showed a cached WebP under the remembered identity; no full PNG is left."""
    workspace = a_context(workspace_root).workspace
    design = workspace.design_file("take-a-hike")
    before = _saved(workspace)
    old_digest = PIXEL_DIGESTS.design(design)
    assert old_digest is not None
    Image.new("RGBA", (16, 16), "red").save(design)
    actual = _saved(workspace)
    _forge_design_digest(workspace, design, old_digest)
    for png in workspace.scene_cache_dir().glob("*.png"):
        png.unlink()
    _restart()
    shown = peek_scene_identity(workspace, TEMPLATE, _layers(workspace))
    assert shown is not None
    assert shown.remembered
    assert shown.render_identity == before.render_identity
    assert not shown.in_cache()

    assert remembered_scene_was_wrong(workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES)

    _restart()
    corrected = peek_scene_identity(workspace, TEMPLATE, _layers(workspace))
    assert corrected is not None
    assert corrected.render_identity == actual.render_identity
    assert not remembered_scene_was_wrong(
        workspace, TEMPLATE, _layers(workspace), images=DISK_IMAGES
    )


def test_a_photo_removed_after_the_remembered_answer_is_missing_not_a_crash(
    workspace_root, monkeypatch
) -> None:
    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    layers = SceneLayers(None, lambda _colour: workspace.design_file("take-a-hike"))
    saved_scene(workspace, "shirt", layers, size="full", images=DISK_IMAGES)
    _restart()
    real_peek = scene_previews.peek_scene_identity

    def peek_then_lose_the_photo(*args, **kwargs):
        shown = real_peek(*args, **kwargs)
        workspace.scene_photo("shirt", None).path.unlink()
        return shown

    monkeypatch.setattr(scene_previews, "peek_scene_identity", peek_then_lose_the_photo)

    with pytest.raises(MissingError):
        remembered_scene_was_wrong(workspace, "shirt", layers, images=DISK_IMAGES)
