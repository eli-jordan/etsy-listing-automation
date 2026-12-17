"""Dependency-verified row cache in ``core.application.listing_reads.list_listings``.

Subject: ``core.application.listing_reads.list_listings``.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path

from PIL import Image

from etsy_listings.core.application import listing_reads
from etsy_listings.core.application.design_backdrops import wait_for_measuring
from etsy_listings.core.application.listing_reads import list_listings, listing_lead_picture
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.sqlite import cache_db, close_workspace_dbs
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, a_lock, edit_listing


def _states(mapping: Mapping[int, str | None]):
    def lookup(ids: Sequence[int]) -> Mapping[int, str | None]:
        return {listing_id: mapping.get(listing_id) for listing_id in ids}

    return lookup


def test_list_listings_cache_reuses_unchanged_rows_and_invalidates_on_edits(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    calls = 0
    real_listing_row = listing_reads.listing_row

    def counted(*args, **kwargs):
        nonlocal calls
        calls += 1
        return real_listing_row(*args, **kwargs)

    monkeypatch.setattr(listing_reads, "listing_row", counted)

    first = list_listings(workspace, etsy_states=_states({}))
    assert calls == 1
    assert first[0].name == FIXTURE_LISTING

    second = list_listings(workspace, etsy_states=_states({}))
    assert calls == 1
    assert second[0].status == first[0].status

    assert first[0].listing is not None
    edit_listing(
        workspace_root,
        etsy={**first[0].listing.etsy.model_dump(mode="json"), "title": "Updated Trail Tee"},
    )
    third = list_listings(workspace, etsy_states=_states({}))
    assert calls == 2
    assert third[0].listing is not None
    assert third[0].listing.etsy.title == "Updated Trail Tee"

    Image.new("RGBA", (200, 200), (10, 20, 200, 255)).save(workspace.design_file("take-a-hike"))
    list_listings(workspace, etsy_states=_states({}))
    assert calls == 3


def test_list_listings_cache_invalidates_when_etsy_state_or_settings_change(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    a_lock(remote={"etsy_listing_id": 42}, stages_completed=["etsy_listing"]).write(
        workspace.lock_file(FIXTURE_LISTING)
    )
    calls = 0
    real_listing_row = listing_reads.listing_row

    def counted(*args, **kwargs):
        nonlocal calls
        calls += 1
        return real_listing_row(*args, **kwargs)

    monkeypatch.setattr(listing_reads, "listing_row", counted)

    draft = list_listings(workspace, etsy_states=_states({42: "draft"}))
    assert calls == 1
    assert draft[0].status == "deployed"

    live = list_listings(workspace, etsy_states=_states({42: "active"}))
    assert calls == 2
    assert live[0].status == "live"

    workspace.settings_file().write_text(
        "etsy:\n  shipping_profile_id: 999\n",
        encoding="utf-8",
    )
    list_listings(workspace, etsy_states=_states({42: "active"}))
    assert calls == 3


def _clear_ram_caches() -> None:
    listing_reads._ROW_CACHE.clear()
    listing_reads._LOCK_IDS.clear()


def test_cold_start_serves_listing_rows_and_lead_picture_without_parsing_yaml(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    a_lock(
        remote={"etsy_listing_id": 77, "printify_product_id": "prod-77"},
        stages_completed=["etsy_listing"],
    ).write(workspace.lock_file(FIXTURE_LISTING))

    warm_rows = list_listings(workspace, etsy_states=_states({77: "active"}))
    wait_for_measuring()
    warm_rows = list_listings(workspace, etsy_states=_states({77: "active"}))
    assert warm_rows[0].design_backdrop is not None
    warm_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert warm_lead is not None

    _clear_ram_caches()

    load_calls = 0
    lock_reads = 0
    real_load = Workspace.load_listing
    real_lock_read = Lockfile.read

    def spy_load(self: Workspace, listing: str):
        nonlocal load_calls
        load_calls += 1
        return real_load(self, listing)

    def spy_lock(path: Path):
        nonlocal lock_reads
        lock_reads += 1
        return real_lock_read(path)

    monkeypatch.setattr(Workspace, "load_listing", spy_load)
    monkeypatch.setattr(Lockfile, "read", staticmethod(spy_lock))

    cold_rows = list_listings(workspace, etsy_states=_states({77: "active"}))
    assert cold_rows == warm_rows
    assert load_calls == 0
    assert lock_reads == 0

    _clear_ram_caches()
    cold_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert cold_lead == warm_lead
    assert load_calls == 0


def test_cold_start_lead_picture_before_list_listings_persists_and_reuses(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    warm_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert warm_lead is not None

    _clear_ram_caches()

    load_calls = 0
    real_load = Workspace.load_listing

    def spy_load(self: Workspace, listing: str):
        nonlocal load_calls
        load_calls += 1
        return real_load(self, listing)

    monkeypatch.setattr(Workspace, "load_listing", spy_load)

    cold_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert cold_lead == warm_lead
    assert load_calls == 0

    rows = list_listings(workspace, etsy_states=_states({}))
    assert len(rows) == 1
    assert rows[0].name == FIXTURE_LISTING
    assert load_calls == 1


def test_deleting_cache_db_transparently_rebuilds_listing_index(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    list_listings(workspace, etsy_states=_states({}))
    wait_for_measuring()
    first = list_listings(workspace, etsy_states=_states({}))
    assert workspace.cache_db_file().is_file()

    close_workspace_dbs(workspace.root)
    workspace.cache_db_file().unlink()
    _clear_ram_caches()

    list_listings(workspace, etsy_states=_states({}))
    wait_for_measuring()
    rebuilt = list_listings(workspace, etsy_states=_states({}))
    assert rebuilt == first
    with cache_db(workspace).read() as conn:
        count = conn.execute("SELECT COUNT(*) FROM listing_index").fetchone()[0]
    assert count == 1
