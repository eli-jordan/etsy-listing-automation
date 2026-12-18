"""A Marigold scene preview decodes its photo and designs without holding its template's lock,
so the template's other requests are not queued behind a decode."""

from __future__ import annotations

import threading
from collections.abc import Callable
from pathlib import Path

import pytest

from etsy_listings.core.application.mockup_templates import PreviewGeometry
from etsy_listings.core.application.scene_previews import (
    DISK_IMAGES,
    RenderedScene,
    SceneDraft,
    SceneLayers,
    ScenePicture,
    draft_scene,
    saved_scene,
)
from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS
from etsy_listings.core.render.config import dump_template_config
from etsy_listings.core.workspace.calibration import CalibrationStore
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.marigold import listing_with_marigold

SHIRT = "shirt"


def _design(workspace: Workspace) -> Path:
    return workspace.design_file("take-a-hike")


def _saved(workspace: Workspace) -> ScenePicture:
    layers = SceneLayers(None, lambda _colour: _design(workspace))
    return saved_scene(workspace, SHIRT, layers, size="full", images=DISK_IMAGES)


def _draft(workspace: Workspace) -> ScenePicture:
    config = template_state(workspace, SHIRT).require()
    draft = SceneDraft(
        geometry=PreviewGeometry(
            kind=config.kind, boxes=(config.bounding_box,), colour=None, renderer=config.renderer
        ),
        document=dump_template_config(config),
        revision="",
        mask_edits=[],
        design=lambda: _design(workspace),
    )
    return draft_scene(workspace, SHIRT, draft, size="full", images=DISK_IMAGES)


def _lock_taken_elsewhere(workspace: Workspace) -> bool:
    taken = threading.Event()

    def take() -> None:
        with CalibrationStore(workspace).lock(SHIRT):
            taken.set()

    other = threading.Thread(target=take, daemon=True)
    other.start()
    return taken.wait(timeout=10)


@pytest.mark.parametrize("preview", [_saved, _draft], ids=["saved", "draft"])
def test_the_template_lock_is_free_while_the_scene_decodes(
    workspace_root: Path,
    monkeypatch: pytest.MonkeyPatch,
    preview: Callable[[Workspace], ScenePicture],
) -> None:
    workspace, _ = listing_with_marigold(workspace_root, prepare=True)
    PIXEL_DIGESTS.clear()
    free_while: list[tuple[str, bool]] = []
    real_photo, real_design = PIXEL_DIGESTS.decode_photo, PIXEL_DIGESTS.decode_design

    def photo(path, *args):
        free_while.append(("photo", _lock_taken_elsewhere(workspace)))
        return real_photo(path, *args)

    def design(path, *args):
        free_while.append(("design", _lock_taken_elsewhere(workspace)))
        return real_design(path, *args)

    monkeypatch.setattr(PIXEL_DIGESTS, "decode_photo", photo)
    monkeypatch.setattr(PIXEL_DIGESTS, "decode_design", design)

    picture = preview(workspace)

    assert isinstance(picture, RenderedScene)
    assert free_while == [("photo", True), ("design", True)]
