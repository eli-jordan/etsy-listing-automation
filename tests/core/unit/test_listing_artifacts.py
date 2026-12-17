"""Everything keyed by a listing's name, moved and removed together.

Rename, wipe and a pending delete work from one list, so each test here
seeds every artifact and checks that all of them followed. A store missing
from the list fails here, not in a seller's workspace.
"""

from __future__ import annotations

import stat
import threading

import pytest

from etsy_listings.core.listing_artifacts import discard_research, move_listing, remove_listing
from etsy_listings.core.market import snapshot as market_snapshot
from etsy_listings.core.workspace import Workspace, layout
from etsy_listings.core.workspace.listing_documents import (
    ListingDocuments,
    ListingMissingError,
    ListingNameTakenError,
)
from etsy_listings.core.workspace.sqlite import cache_db, state_db

from tests.support.ai_runs import has_proposal, seed_proposal, seed_snapshot
from tests.support.builders import FIXTURE_LISTING as NAME


def _seed_caches(workspace: Workspace, name: str = NAME) -> None:
    render = workspace.renders_dir(name) / "flat-lay-01" / "black.png"
    render.parent.mkdir(parents=True)
    render.write_bytes(b"render")
    preview = workspace.preview_file(name, "flat-lay-01", "black", "deadbeef")
    preview.parent.mkdir(parents=True)
    preview.write_bytes(b"preview")
    for layered in (
        workspace.layer_render_file(name, "flat-lay-01-black"),
        workspace.layer_preview_file(name, "flat-lay-01-black", "deadbeef"),
    ):
        layered.parent.mkdir(parents=True)
        layered.write_bytes(b"layers")
    seed_snapshot(workspace.root, name)
    seed_proposal(workspace.root, name)
    _seed_listing_index(workspace, name)


def _seed_listing_index(workspace: Workspace, name: str) -> None:
    with cache_db(workspace).write() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO listing_index "
            "(listing_name, facts_key, etsy_state, row_json, lead_picture_json, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (name, "fk", None, "{}", None, 1.0),
        )
        conn.execute(
            "INSERT OR REPLACE INTO listing_index_deps "
            "(listing_name, dep_kind, dep_path, stamp_json) VALUES (?, ?, ?, ?)",
            (name, "file", str(workspace.listing_file(name)), "[1, 2]"),
        )


def _has_listing_index(workspace: Workspace, name: str) -> tuple[bool, bool]:
    with cache_db(workspace).read() as conn:
        has_row = (
            conn.execute("SELECT 1 FROM listing_index WHERE listing_name = ?", (name,)).fetchone()
            is not None
        )
        has_dep = (
            conn.execute(
                "SELECT 1 FROM listing_index_deps WHERE listing_name = ?", (name,)
            ).fetchone()
            is not None
        )
    return has_row, has_dep


def _keyed_by(workspace: Workspace, name: str) -> dict[str, bool]:
    return {
        "listing": workspace.listing_file(name).is_file(),
        "renders": workspace.renders_dir(name).is_dir(),
        "previews": workspace.preview_dir(name).is_dir(),
        "layer renders": workspace.layer_render_file(name, "flat-lay-01-black").is_file(),
        "layer previews": workspace.layer_preview_file(
            name, "flat-lay-01-black", "deadbeef"
        ).is_file(),
        "snapshot": market_snapshot.load(workspace, name) is not None,
        "proposal": has_proposal(workspace.root, name),
    }


class TestMove:
    def test_everything_keyed_by_the_name_follows(self, workspace: Workspace) -> None:
        _seed_caches(workspace)

        move_listing(workspace, NAME, "hike-away")

        assert set(_keyed_by(workspace, "hike-away").values()) == {True}
        assert set(_keyed_by(workspace, NAME).values()) == {False}
        assert _has_listing_index(workspace, NAME) == (False, False)
        assert _has_listing_index(workspace, "hike-away") == (False, False)
        assert not workspace.proposals_dir().exists()
        with state_db(workspace).read() as conn:
            names = [
                row[0] for row in conn.execute("SELECT listing_name FROM proposals").fetchall()
            ]
        assert names == ["hike-away"]

    def test_leftover_caches_at_the_new_name_are_replaced(self, workspace: Workspace) -> None:
        """A free name's caches belong to no listing. They must not block the
        move or survive it."""
        _seed_caches(workspace)
        original_snapshot = market_snapshot.load(workspace, NAME)
        stale = workspace.preview_file("hike-away", "flat-lay-01", "black", "stale")
        stale.parent.mkdir(parents=True)
        stale.write_bytes(b"stale")
        seed_snapshot(workspace.root, "hike-away", scored=0)
        seed_proposal(workspace.root, "hike-away")
        _seed_listing_index(workspace, "hike-away")

        move_listing(workspace, NAME, "hike-away")

        assert not stale.exists()
        assert workspace.preview_file("hike-away", "flat-lay-01", "black", "deadbeef").is_file()
        assert market_snapshot.load(workspace, "hike-away") == original_snapshot
        assert market_snapshot.load(workspace, NAME) is None
        assert has_proposal(workspace.root, "hike-away")
        assert not has_proposal(workspace.root, NAME)
        assert _has_listing_index(workspace, NAME) == (False, False)
        assert _has_listing_index(workspace, "hike-away") == (False, False)
        assert not workspace.cache(layout.MARKET_DIR).exists()
        assert not workspace.proposals_dir().exists()

    def test_refuses_a_missing_listing(self, workspace: Workspace) -> None:
        with pytest.raises(ListingMissingError):
            move_listing(workspace, "no-such", "whatever")

    def test_refuses_a_taken_name_and_moves_nothing(self, workspace: Workspace) -> None:
        _seed_caches(workspace)
        workspace.listing_dir("taken").mkdir(parents=True)

        with pytest.raises(ListingNameTakenError):
            move_listing(workspace, NAME, "taken")

        assert set(_keyed_by(workspace, NAME).values()) == {True}

    def test_waits_for_a_writer_holding_the_listings_lock(self, workspace: Workspace) -> None:
        documents = ListingDocuments(workspace)
        moved = threading.Event()

        with documents.lock(NAME):
            mover = threading.Thread(
                target=lambda: (move_listing(workspace, NAME, "hike-away"), moved.set())
            )
            mover.start()
            assert not moved.wait(0.2)
            assert documents.exists(NAME)
        mover.join(timeout=5)

        assert moved.is_set()
        assert documents.exists("hike-away")


class TestRemove:
    def test_everything_keyed_by_the_name_goes(self, workspace: Workspace) -> None:
        _seed_caches(workspace)

        remove_listing(workspace, NAME)

        assert set(_keyed_by(workspace, NAME).values()) == {False}
        assert _has_listing_index(workspace, NAME) == (False, False)
        assert not workspace.listing_dir(NAME).exists()

    def test_another_listings_artifacts_stay(self, workspace: Workspace) -> None:
        _seed_caches(workspace, "another-listing")

        remove_listing(workspace, NAME)

        keyed = _keyed_by(workspace, "another-listing")
        assert {key: value for key, value in keyed.items() if key != "listing"} == {
            "renders": True,
            "previews": True,
            "layer renders": True,
            "layer previews": True,
            "snapshot": True,
            "proposal": True,
        }
        assert _has_listing_index(workspace, "another-listing") == (True, True)

    def test_the_reusable_files_it_was_built_from_stay(self, workspace: Workspace) -> None:
        listing = workspace.load_listing(NAME)
        plan = workspace.pricing_plans_dir() / "tees.yaml"
        plan.parent.mkdir(parents=True, exist_ok=True)
        plan.write_text("{}\n", encoding="utf-8")
        reusable = [
            *workspace.design_files(),
            workspace.garment_profile_file(listing.garment_profile),
            plan,
        ]

        remove_listing(workspace, NAME)

        assert len(reusable) > 2
        assert all(path.is_file() for path in reusable)

    def test_survives_a_read_only_listing_directory(self, workspace: Workspace) -> None:
        """The bug as a seller met it: Delete wiped ``listing.yaml`` and then
        failed on the directory, leaving an empty husk the listings table
        still showed."""
        listing_dir = workspace.listing_dir(NAME)
        listing_dir.chmod(stat.S_IREAD | stat.S_IEXEC)

        remove_listing(workspace, NAME)

        assert not listing_dir.exists()


class TestDiscardResearch:
    def test_the_snapshot_and_proposal_go_and_the_listing_stays(self, workspace: Workspace) -> None:
        _seed_caches(workspace)

        discard_research(workspace, NAME)

        assert _keyed_by(workspace, NAME) == {
            "listing": True,
            "renders": True,
            "previews": True,
            "layer renders": True,
            "layer previews": True,
            "snapshot": False,
            "proposal": False,
        }
        assert _has_listing_index(workspace, NAME) == (True, True)


def test_layer_renders_share_no_folder_with_a_template_named_layers(workspace: Workspace) -> None:
    """Entry ids and colours are both slugs, so a template called ``layers`` must not hold an
    entry's layer render (or its preview) among its scenes."""
    scene = workspace.render_file(NAME, "layers", "black")
    preview = workspace.preview_file(NAME, "layers", "black", "deadbeef")

    assert workspace.layer_render_file(NAME, "black").parent != scene.parent
    assert not workspace.layer_render_file(NAME, "black").is_relative_to(
        workspace.renders_dir(NAME)
    )
    assert not workspace.layer_preview_file(NAME, "black", "deadbeef").is_relative_to(
        preview.parents[1]
    )
