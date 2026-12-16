"""An entry with layers uploads its layers over its scene in place of the scene, under its own
ref, and a layer edit replaces only that image (technical design, *Render stage*: ``entry_image``
and ``etsy_media._manifest_entry``). The worker is the fake, filling the canvas (P6)."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.change import MediaChange
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages.etsy_media import EtsyMediaSnapshot, EtsyMediaStage
from etsy_listings.core.engine.stages.render import RenderStage

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, a_lock, edit_listing, set_etsy_shop_id
from tests.support.layer_doubles import FILLED, answer

ETSY_LISTING_ID = 4572550919
SHOP_ID = 12345678
ENTRY = "flat-lay-01-ivory"
LAYERS = f"listings/{LISTING}/layers/{ENTRY}.yaml"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": f"./layers/{ENTRY}.yaml"},
]
STAGES = [RenderStage(), EtsyMediaStage()]


@pytest.fixture
def ctx(workspace_root: Path) -> RunContext:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    edit_listing(workspace_root, media=GALLERY)
    _layers(workspace_root, "Hello")
    etsy = FakeEtsyListingClient()
    etsy.seed_listing(ETSY_LISTING_ID, shop_id=SHOP_ID)
    return a_context(workspace_root, etsy=etsy)


def _layers(root: Path, text: str) -> None:
    path = root / LAYERS
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(f"layers:\n- {{id: el_1, type: text, text: {text}}}\n".encode())


def _deploy(ctx: RunContext, lock: Lockfile | None = None) -> Lockfile:
    lock = lock or a_lock(remote={"etsy_listing_id": ETSY_LISTING_ID})
    return execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)


def _etsy(ctx: RunContext) -> FakeEtsyListingClient:
    assert isinstance(ctx.etsy, FakeEtsyListingClient)
    return ctx.etsy


def test_the_layered_image_is_uploaded_in_place_of_its_scene(
    ctx: RunContext, workspace_root: Path
) -> None:
    planned = build_plan(ctx, LISTING, a_lock(remote={"etsy_listing_id": ETSY_LISTING_ID}), STAGES)
    media = next(sp for sp in planned.plan.stage_plans if sp.stage == "etsy_media")
    assert isinstance(media.snapshot, EtsyMediaSnapshot)
    assert [(row.ref, row.file) for row in media.snapshot.desired] == [
        ("flat-lay-01-black", f".cache/renders/{LISTING}/flat-lay-01/black.png"),
        (ENTRY, f".cache/layer-renders/{LISTING}/{ENTRY}.png"),
    ]

    _deploy(ctx)

    layered = (workspace_root / f".cache/layer-renders/{LISTING}/{ENTRY}.png").read_bytes()
    scene = (workspace_root / f".cache/renders/{LISTING}/flat-lay-01/ivory.png").read_bytes()
    assert layered in _etsy(ctx).uploads
    assert scene not in _etsy(ctx).uploads


def test_a_layer_edit_replaces_only_that_image_under_the_same_ref(
    ctx: RunContext, fake_layers: Path
) -> None:
    lock = _deploy(ctx)
    uploads = len(_etsy(ctx).uploads)
    _layers(ctx.workspace.root, "Goodbye")
    answer(fake_layers, "render", {**FILLED, "fill": [10, 200, 30, 255]})

    planned = build_plan(ctx, LISTING, lock, STAGES)
    media = next(sp for sp in planned.plan.stage_plans if sp.stage == "etsy_media")
    assert media.changes == (MediaChange(rank=2, before=ENTRY, after=ENTRY),)
    _deploy(ctx, lock)

    assert len(_etsy(ctx).uploads) == uploads + 1


def _media_runs(ctx: RunContext, lock: Lockfile) -> bool:
    planned = build_plan(ctx, LISTING, lock, STAGES)
    return next(sp for sp in planned.plan.stage_plans if sp.stage == "etsy_media").will_run


def test_a_second_deploy_with_nothing_changed_uploads_nothing(ctx: RunContext) -> None:
    lock = _deploy(ctx)
    uploads = len(_etsy(ctx).uploads)

    assert not _media_runs(ctx, lock)
    _deploy(ctx, lock)

    assert len(_etsy(ctx).uploads) == uploads


def test_a_layered_image_missing_from_the_cache_is_drawn_again_and_not_uploaded(
    ctx: RunContext,
) -> None:
    lock = _deploy(ctx)
    uploads = len(_etsy(ctx).uploads)
    layered = ctx.workspace.layer_render_file(LISTING, ENTRY)
    layered.unlink()

    _deploy(ctx, lock)

    assert layered.is_file()
    assert len(_etsy(ctx).uploads) == uploads
