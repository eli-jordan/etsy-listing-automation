"""The render stage's overlay pass (technical design, *Render*): an overlaid entry is one more
output, drawn over its scene's render, that goes stale with its photo, its proof or its scene."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages import STAGES
from etsy_listings.core.engine.stages.render import (
    RenderApplied,
    RenderDesired,
    RenderStage,
    entry_image,
)

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing, write_sample

PET_PHOTO = Path(__file__).parents[2] / "fixtures" / "render" / "pet-photo.png"
PLAIN = {"id": "plain", "template": "flat-lay-01", "colour": "black"}
PET = {"ref": "common-media/pet.png"}


def _overlaid(image: dict[str, Any], **fields: Any) -> dict[str, Any]:
    return {
        "id": "overlaid",
        "template": "flat-lay-01",
        "colour": "black",
        "overlays": [{"type": "polaroid", "image": image, **fields}],
    }


def _stock(root: Path, **fields: Any) -> None:
    shared = root / "common-media"
    shared.mkdir(exist_ok=True)
    shutil.copyfile(PET_PHOTO, shared / "pet.png")
    edit_listing(root, media=[PLAIN, _overlaid(PET, **fields)])


def _apply(root: Path, lock: Lockfile | None = None) -> Lockfile:
    ctx = a_context(root)
    base = lock or a_lock()
    return execute(ctx, build_plan(ctx, LISTING, base, STAGES), base)


def _render_plan(root: Path, lock: Lockfile) -> Any:
    planned = build_plan(a_context(root), LISTING, lock, STAGES)
    return next(sp for sp in planned.plan.stage_plans if sp.stage == "render")


def _states(root: Path, lock: Lockfile) -> list[str]:
    ctx, stage = a_context(root), RenderStage()
    applied = lock.parse_applied_for("render", RenderApplied)
    desired = stage.desired(ctx, LISTING, applied)
    assert isinstance(desired, RenderDesired)
    live = stage.read_live(ctx, LISTING, lock, applied)
    return [scene.state for scene in stage.snapshot(desired, live).scenes]


def _image(root: Path, entry: dict[str, Any]) -> Path:
    ctx = a_context(root)
    listing = ctx.workspace.load_listing(LISTING)
    return entry_image(ctx.workspace, LISTING, listing, TemplateMediaEntry.model_validate(entry))


def _pixels(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"))


def test_an_overlaid_entry_plans_and_applies_one_more_output(workspace_root: Path) -> None:
    _stock(workspace_root)

    actions = _render_plan(workspace_root, a_lock()).actions
    lock = _apply(workspace_root)

    assert len(actions) == 2
    scene, overlaid = _image(workspace_root, PLAIN), _image(workspace_root, _overlaid(PET))
    assert overlaid != scene
    assert overlaid.is_file()
    assert not np.array_equal(_pixels(overlaid), _pixels(scene))
    assert len(lock.outputs) == 2
    assert _render_plan(workspace_root, lock).will_run is False


def test_a_new_photo_makes_only_the_overlay_stale(workspace_root: Path) -> None:
    _stock(workspace_root)
    lock = _apply(workspace_root)

    Image.new("RGB", (300, 300), (250, 0, 120)).save(workspace_root / "common-media" / "pet.png")

    assert _states(workspace_root, lock) == ["cached", "stale"]
    before = _pixels(_image(workspace_root, _overlaid(PET)))
    _apply(workspace_root, lock)
    assert not np.array_equal(_pixels(_image(workspace_root, _overlaid(PET))), before)


def test_a_changed_caption_or_corner_is_a_new_output(workspace_root: Path) -> None:
    _stock(workspace_root)
    first = _image(workspace_root, _overlaid(PET))

    _stock(workspace_root, caption="your photo")
    captioned = _image(workspace_root, _overlaid(PET, caption="your photo"))
    _stock(workspace_root, corner="top-left")
    moved = _image(workspace_root, _overlaid(PET, corner="top-left"))

    assert len({first, captioned, moved}) == 3
    _apply(workspace_root)
    assert moved.is_file()


def test_identical_overlaid_entries_share_one_output(workspace_root: Path) -> None:
    _stock(workspace_root)
    again = {**_overlaid(PET), "id": "again"}
    edit_listing(workspace_root, media=[PLAIN, _overlaid(PET), again])

    assert len(_render_plan(workspace_root, a_lock()).actions) == 2


def test_a_new_proof_makes_the_scene_and_the_overlay_stale(workspace_root: Path) -> None:
    sample = {"id": "s1", "proof": "v1"}
    write_sample(
        workspace_root,
        "s1",
        proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))},
        photo=PET_PHOTO,
    )
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "brief": "A woodcut badge of the {subject}.",
            "questions": [
                {"id": "photo", "type": "photo", "label": "Your pet", "fills": "subject"}
            ],
        },
        media=[{**_overlaid({"sample_photo": "s1"}), "sample": sample}],
    )
    lock = _apply(workspace_root)
    assert _states(workspace_root, lock) == ["cached", "cached"]

    write_sample(
        workspace_root,
        "s1",
        proofs={"v1": ("2026-12-01T11:00:00Z", (40, 40, 200))},
        photo=PET_PHOTO,
    )

    assert _states(workspace_root, lock) == ["stale", "stale"]


def test_a_plus_in_a_template_name_is_not_read_as_overlays(workspace_root: Path) -> None:
    entry = {"id": "plus", "template": "flat+lay", "colour": "black"}

    image = _image(workspace_root, entry)

    workspace = a_context(workspace_root).workspace
    assert image == workspace.render_file(LISTING, "flat+lay", "black", None)
