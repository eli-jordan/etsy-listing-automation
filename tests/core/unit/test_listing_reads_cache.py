"""Dependency-verified row cache in ``core.application.listing_reads.list_listings``.

Subject: ``core.application.listing_reads.list_listings``.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path

from PIL import Image

from etsy_listings.core.application import listing_reads
from etsy_listings.core.application.listing_reads import list_listings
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
