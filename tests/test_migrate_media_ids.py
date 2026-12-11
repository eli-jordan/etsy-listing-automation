"""`scripts/migrate_media_ids.py`: a workspace from before entry ids gets them, and its
lockfiles' Etsy image refs move from ``template:colour`` to the ids, so the next deploy
uploads nothing it already uploaded (technical design, *Migration script*).

A pre-id workspace is made by deploying the fixture listing, then putting the listing and
its lockfile back into the old shape: no ids, refs spelled ``template:colour``.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
import yaml

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import build_plan
from etsy_listings.core.engine.stages.etsy_media import IMAGE_IDS_KEY, EtsyMediaStage
from etsy_listings.core.engine.stages.render import RenderStage
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import (
    a_context,
    a_lock,
    copy_listing,
    edit_listing,
    listing_file,
    set_etsy_shop_id,
)

SCRIPT = Path(__file__).parent.parent / "scripts" / "migrate_media_ids.py"
STAGES = [RenderStage(), EtsyMediaStage()]
ETSY_LISTING_ID = 4572550919
SHOP_ID = 12345678
IDS = ["flat-lay-01-black", "flat-lay-01-blue-jean", "flat-lay-01-ivory", "flat-lay-01-moss"]


@pytest.fixture(scope="module")
def migrate() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migrate_media_ids", SCRIPT)
    assert spec
    assert spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def ctx(workspace_root: Path) -> RunContext:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    edit_listing(workspace_root, etsy={"title": "", "variation_images": "flat-lay-01"})
    etsy = FakeEtsyListingClient()
    etsy.seed_listing(ETSY_LISTING_ID, shop_id=SHOP_ID)
    return a_context(workspace_root, etsy=etsy)


def _document(root: Path, listing: str = LISTING) -> dict[str, Any]:
    loaded: dict[str, Any] = yaml.safe_load(listing_file(root, listing).read_text("utf-8"))
    return loaded


def _ids(root: Path, listing: str = LISTING) -> list[str | None]:
    return [e.get("id") if isinstance(e, dict) else None for e in _document(root, listing)["media"]]


def _without_ids(root: Path, listing: str = LISTING, **updates: Any) -> None:
    """The listing as it was written before ids, which `edit_listing` would fill in."""
    document = {**_document(root, listing), **updates}
    document["media"] = [
        {k: v for k, v in e.items() if k != "id"} if isinstance(e, dict) else e
        for e in document["media"]
    ]
    listing_file(root, listing).write_text(yaml.safe_dump(document, sort_keys=False), "utf-8")


def _old_ref(entry_id: str) -> str:
    return entry_id.replace("flat-lay-01-", "flat-lay-01:")


def _deployed_before_ids(ctx: RunContext) -> Lockfile:
    """Deploys, then turns the listing and lockfile back into their pre-id shape."""
    lock = a_lock(remote={"etsy_listing_id": ETSY_LISTING_ID})
    deployed = execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)
    applied = deployed.applied[EtsyMediaStage.name]
    old = deployed.model_copy(
        update={
            "applied": {
                **deployed.applied,
                EtsyMediaStage.name: {
                    **applied,
                    "manifest": [{**e, "ref": _old_ref(e["ref"])} for e in applied["manifest"]],
                    "variation_images": {
                        c: _old_ref(ref) for c, ref in applied["variation_images"].items()
                    },
                },
            },
            "remote": {
                **deployed.remote,
                IMAGE_IDS_KEY: {_old_ref(r): i for r, i in deployed.remote[IMAGE_IDS_KEY].items()},
            },
        }
    )
    old.write(ctx.workspace.lock_file(LISTING))
    _without_ids(ctx.workspace.root)
    return deployed


def _lock(ctx: RunContext) -> Lockfile:
    lock = Lockfile.read(ctx.workspace.lock_file(LISTING))
    assert lock is not None
    return lock


def test_every_mockup_entry_gets_an_id(migrate: ModuleType, workspace_root: Path) -> None:
    copy_listing(workspace_root, "custom-pet", kind="custom", custom={"proofs": [{"model": "m"}]})
    _without_ids(
        workspace_root,
        "custom-pet",
        media=[
            {"template": "flat-lay-01", "colour": "black", "sample": {"id": "s1", "proof": "v1"}}
        ],
    )
    _without_ids(workspace_root, media=[*_document(workspace_root)["media"], "common-media/a.png"])

    migrate.main([str(workspace_root)])

    assert _ids(workspace_root) == [*IDS, None]
    assert _document(workspace_root, "custom-pet")["media"] == [
        {
            "id": "flat-lay-01-black",
            "template": "flat-lay-01",
            "colour": "black",
            "sample": {"id": "s1", "proof": "v1"},
        }
    ]


def test_lockfile_refs_move_to_the_ids_and_the_next_deploy_uploads_nothing(
    migrate: ModuleType, ctx: RunContext
) -> None:
    deployed = _deployed_before_ids(ctx)

    migrate.main([str(ctx.workspace.root)])

    lock = _lock(ctx)
    assert lock.remote[IMAGE_IDS_KEY] == deployed.remote[IMAGE_IDS_KEY]
    assert lock.applied[EtsyMediaStage.name] == deployed.applied[EtsyMediaStage.name]
    assert set(lock.applied[EtsyMediaStage.name]["variation_images"].values()) == set(IDS)
    plans = build_plan(ctx, LISTING, lock, STAGES).plan.stage_plans
    assert not any(p.will_run for p in plans)


def test_a_second_entry_on_the_same_template_and_colour_gets_a_new_id_and_uploads(
    migrate: ModuleType, ctx: RunContext
) -> None:
    _deployed_before_ids(ctx)
    media = _document(ctx.workspace.root)["media"]
    _without_ids(ctx.workspace.root, media=[*media, media[0]])
    assert isinstance(ctx.etsy, FakeEtsyListingClient)
    uploads = len(ctx.etsy.uploads)

    migrate.main([str(ctx.workspace.root)])

    assert _ids(ctx.workspace.root) == [*IDS, "flat-lay-01-black-2"]
    lock = _lock(ctx)
    execute(ctx, build_plan(ctx, LISTING, lock, STAGES), lock)
    assert len(ctx.etsy.uploads) == uploads + 1


def test_a_dry_run_writes_nothing(migrate: ModuleType, ctx: RunContext) -> None:
    _deployed_before_ids(ctx)
    files = [listing_file(ctx.workspace.root), ctx.workspace.lock_file(LISTING)]
    before = [path.read_bytes() for path in files]

    migrate.main([str(ctx.workspace.root), "--dry-run"])

    assert [path.read_bytes() for path in files] == before


def test_a_second_run_changes_nothing(migrate: ModuleType, ctx: RunContext) -> None:
    _deployed_before_ids(ctx)
    migrate.main([str(ctx.workspace.root)])
    files = [listing_file(ctx.workspace.root), ctx.workspace.lock_file(LISTING)]
    before = [(path.read_bytes(), path.stat().st_mtime_ns) for path in files]

    migrate.main([str(ctx.workspace.root)])

    assert [(path.read_bytes(), path.stat().st_mtime_ns) for path in files] == before


def test_a_second_run_leaves_refs_alone_when_an_id_spells_another_old_ref(
    migrate: ModuleType, workspace_root: Path
) -> None:
    """``flat-lay-01:black`` becomes ``flat-lay-01-black``, which is also the old ref of a
    colourless template of that name; that template's id is ``flat-lay-01-black-2``."""
    _without_ids(
        workspace_root,
        media=[{"template": "flat-lay-01", "colour": "black"}, {"template": "flat-lay-01-black"}],
    )
    manifest = [
        {"ref": "flat-lay-01:black", "hash": "sha256:a"},
        {"ref": "flat-lay-01-black", "hash": "sha256:b"},
    ]
    a_lock(
        applied={EtsyMediaStage.name: {"manifest": manifest, "variation_images": {}}},
        remote={IMAGE_IDS_KEY: {"flat-lay-01:black": 1, "flat-lay-01-black": 2}},
    ).write(Workspace.discover(root_override=workspace_root).lock_file(LISTING))

    migrate.main([str(workspace_root)])
    migrate.main([str(workspace_root)])

    lock = Lockfile.read(Workspace.discover(root_override=workspace_root).lock_file(LISTING))
    assert lock is not None
    assert lock.remote[IMAGE_IDS_KEY] == {"flat-lay-01-black": 1, "flat-lay-01-black-2": 2}
