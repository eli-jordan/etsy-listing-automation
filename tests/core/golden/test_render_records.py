"""What the render stage records for a listing: its lockfile document, hashes, snapshot, actions,
outputs, events and preview files. A change here re-renders and uploads listings again, so it has
to be made on purpose. Pinned as text, so the lockfile's key order is pinned too."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.engine import Event
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.run import preview_listing
from etsy_listings.core.engine.stages.render import RenderStage

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing, write_sample
from tests.support.goldens import check_text
from tests.support.layer_doubles import INSPECTED, answer
from tests.support.marigold import listing_with_marigold

GOLDENS = Path(__file__).parent / "goldens" / "render_records"
LAYERS = (
    b"layers:\n"
    b"- {id: inst_1, type: component, component: badge, x: 150, y: 150}\n"
    b"- {id: el_1, type: text, text: Hello, fontFamily: Caveat}\n"
)
BADGE = (
    b"name: Badge\nsize: [400, 400]\nelements:\n"
    b"- {id: pic, type: image, src: common-media/paw.png, x: 200, y: 200}\n"
)
Media = list[dict[str, Any]]


def _entry(
    entry: str, template: str, colour: str | None = None, *, layered: bool = False
) -> dict[str, Any]:
    layers = {"layers": f"./layers/{entry}.yaml"} if layered else {}
    return {
        "id": entry,
        "template": template,
        **({"colour": colour} if colour else {}),
        **layers,
    }


def _write(root: Path, relative: str, data: bytes) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _gallery(root: Path, media: Media, **listing: Any) -> None:
    for entry in media:
        if "layers" in entry:
            _write(root, f"listings/{LISTING}/layers/{entry['id']}.yaml", LAYERS)
    edit_listing(root, media=media, **listing)


def _photo_warp(root: Path) -> None:
    _gallery(
        root, [_entry("one", "flat-lay-01", "black"), _entry("chart", "colour-chart-01", None)]
    )


def _photo_warp_layers(root: Path) -> None:
    _gallery(
        root,
        [
            _entry("shared-layered", "flat-lay-01", "ivory", layered=True),
            _entry("one", "flat-lay-01", "black"),
            _entry("shared-plain", "flat-lay-01", "ivory"),
            _entry("chart", "colour-chart-01", None, layered=True),
        ],
    )


def _marigold(root: Path) -> None:
    listing_with_marigold(root, prepare=True)


def _marigold_layers(root: Path) -> None:
    listing_with_marigold(root, prepare=True)
    _gallery(root, [_entry("shirt", "shirt", layered=True), _entry("one", "flat-lay-01", "black")])


def _custom(root: Path) -> None:
    design = (root / "designs" / "take-a-hike.png").read_bytes()
    prints = {"s1": design, "s2": design + b"\x00"}
    for sample, data in prints.items():
        folder = write_sample(root, sample, proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))})
        # A design with transparency of its own prints as it is, with no cutout to encode.
        (folder / "proofs" / "v1.png").write_bytes(data)
    media = [
        _entry("a", "flat-lay-01", "ivory", layered=True),
        _entry("b", "flat-lay-01", "ivory"),
    ]
    for entry, sample in zip(media, prints, strict=True):
        entry["sample"] = {"id": sample, "proof": "v1"}
    custom = {"brief": "A badge of {subject}.", "questions": []}
    _gallery(root, media, kind="custom", custom=custom)


LISTINGS: dict[str, Callable[[Path], None]] = {
    "photo-warp": _photo_warp,
    "photo-warp-layers": _photo_warp_layers,
    "marigold": _marigold,
    "marigold-layers": _marigold_layers,
    "custom-layers": _custom,
}


@pytest.mark.parametrize("name", list(LISTINGS))
def test_what_the_stage_records_is_unchanged(
    name: str, workspace_root: Path, fake_layers: Path, *, update_goldens: bool
) -> None:
    needs = {"srcs": ["common-media/paw.png"], "fonts": [{"family": "Caveat", "weight": 400}]}
    answer(fake_layers, "issues", {**INSPECTED, "needs": needs})
    _write(workspace_root, "graphic-components/badge.yaml", BADGE)
    _write(workspace_root, "common-media/paw.png", b"paw-1")
    _write(workspace_root, ".cache/fonts/Caveat-400.ttf", b"font-1")
    for template in (workspace_root / "mockup-templates").glob("*/template.yaml"):
        # A CRLF checkout would hash differently.
        template.write_bytes(template.read_bytes().replace(b"\r\n", b"\n"))
    LISTINGS[name](workspace_root)
    events: list[Event] = []
    ctx = a_context(workspace_root, on_event=events.append)

    planned = build_plan(ctx, LISTING, a_lock(), [RenderStage()])
    (stage_plan,) = planned.plan.stage_plans
    assert stage_plan.blocked is None, stage_plan.blocked
    assert stage_plan.snapshot is not None
    (state,) = planned.states
    rewrites = state.stage.rewrites(ctx, state.desired, state.live)
    applied = state.stage.apply(ctx, state.desired, None, None, a_lock())
    preview_listing(ctx, planned)
    previews = [*(workspace_root / ".cache").glob("*previews/**/*.png")]

    def relative(path: Path) -> str:
        return path.relative_to(workspace_root).as_posix()

    record = {
        "review_hash": stage_plan.review_hash,
        "snapshot": stage_plan.snapshot.model_dump(mode="json"),
        "actions": [
            {"description": a.description, "inputs": a.inputs, "outputs": a.outputs}
            for a in stage_plan.actions
        ],
        "rewrites": [relative(output) for output in rewrites],
        "applied": applied.applied,
        "outputs": list(applied.outputs),
        "events": [[event.message, event.swatches] for event in events],
        "previews": sorted(map(relative, previews)),
    }
    text = json.dumps(record, indent=1) + "\n"
    check_text(GOLDENS / f"{name}.json", text, update=update_goldens)
