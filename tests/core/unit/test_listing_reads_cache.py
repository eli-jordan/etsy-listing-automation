"""Dependency-verified row cache in ``core.application.listing_reads.list_listings``.

Subject: ``core.application.listing_reads.list_listings``.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest
import yaml
from PIL import Image

from etsy_listings.core.application import listing_reads
from etsy_listings.core.application.design_backdrops import wait_for_measuring
from etsy_listings.core.application.listing_reads import list_listings, listing_lead_picture
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.sqlite import cache_db, close_workspace_dbs
from etsy_listings.core.workspace.trees import remove_tree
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


def _write_common_copy(workspace: Workspace, filename: str, body: str) -> Path:
    path = workspace.common_copy_dir() / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"---\ntarget: description\n---\n\n{body}\n", encoding="utf-8")
    return path


def _seed_two_independent_listings(workspace: Workspace) -> tuple[str, str]:
    alpha, beta = FIXTURE_LISTING, "camp-fire"
    _write_common_copy(workspace, "alpha.md", "Alpha shirt details")
    _write_common_copy(workspace, "beta.md", "Beta shirt details")
    Image.new("RGBA", (200, 200), (40, 120, 40, 255)).save(workspace.design_file(beta))
    edit_listing(
        workspace.root,
        alpha,
        etsy={
            "title": "Alpha Tee",
            "description": {"lead": "Lead A", "ref": "common-copy/alpha.md"},
            "tags": ["hiking"],
            "renewal": "manual",
        },
    )
    beta_doc = yaml.safe_load(workspace.listing_file(alpha).read_text(encoding="utf-8"))
    beta_doc["design"] = {"default": f"designs/{beta}.png"}
    beta_doc["etsy"]["title"] = "Beta Tee"
    beta_doc["etsy"]["description"] = {"lead": "Lead B", "ref": "common-copy/beta.md"}
    beta_doc["media"] = [{"id": "colour-chart-01", "template": "colour-chart-01"}]
    beta_file = workspace.listing_file(beta)
    beta_file.parent.mkdir(parents=True, exist_ok=True)
    beta_file.write_text(yaml.safe_dump(beta_doc, sort_keys=False), encoding="utf-8")
    a_lock(remote={"etsy_listing_id": 101}, stages_completed=["etsy_listing"]).write(
        workspace.lock_file(alpha)
    )
    a_lock(remote={"etsy_listing_id": 102}, stages_completed=["etsy_listing"]).write(
        workspace.lock_file(beta)
    )
    return alpha, beta


def _spy_recomputed_names(monkeypatch) -> list[str]:
    recomputed: list[str] = []
    real_listing_row = listing_reads.listing_row

    def counted(workspace, name, *args, **kwargs):
        recomputed.append(name)
        return real_listing_row(workspace, name, *args, **kwargs)

    monkeypatch.setattr(listing_reads, "listing_row", counted)
    return recomputed


def test_external_edits_invalidate_only_affected_rows(workspace_root: Path, monkeypatch) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    alpha, beta = _seed_two_independent_listings(workspace)
    states = _states({101: "draft", 102: "draft"})
    list_listings(workspace, etsy_states=states)

    recomputed = _spy_recomputed_names(monkeypatch)

    # 1. Edit listing.yaml on alpha (across cold start).
    edit_listing(workspace.root, alpha, brief="Edited brief for alpha only.\n")
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert recomputed == [alpha]
    recomputed.clear()

    # 2. Edit state.lock.json on alpha (across cold start).
    a_lock(
        remote={"etsy_listing_id": 101, "printify_product_id": "p-new"}, stages_completed=[]
    ).write(workspace.lock_file(alpha))
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert recomputed == [alpha]
    recomputed.clear()

    # 3. Edit referenced common-copy file on alpha (warm RAM and cold start).
    _write_common_copy(workspace, "alpha.md", "Alpha updated copy with extra detail")
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert recomputed == [alpha]
    recomputed.clear()

    # 4. Edit design PNG used only by alpha.
    Image.new("RGBA", (220, 220), (15, 30, 210, 255)).save(workspace.design_file(alpha))
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert recomputed == [alpha]
    recomputed.clear()

    # 5. Edit template.yaml used only by alpha (flat-lay-01; beta uses colour-chart-01).
    tpl_file = workspace.template_config_file("flat-lay-01")
    tpl_file.write_text(
        tpl_file.read_text(encoding="utf-8") + "\n# external template edit\n", encoding="utf-8"
    )
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert recomputed == [alpha]
    recomputed.clear()

    # 6. Edit shop.yaml externally -> affects every listing.
    shop_file = workspace.root / "shop.yaml"
    shop_file.write_text(
        shop_file.read_text(encoding="utf-8") + "\n# external shop edit\n", encoding="utf-8"
    )
    _clear_ram_caches()
    list_listings(workspace, etsy_states=states)
    assert sorted(recomputed) == sorted([alpha, beta])


def test_list_listings_prunes_externally_deleted_orphans_from_index(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    alpha, beta = _seed_two_independent_listings(workspace)
    states = _states({101: "draft", 102: "draft"})
    list_listings(workspace, etsy_states=states)

    remove_tree(workspace.listing_dir(beta))
    rows = list_listings(workspace, etsy_states=states)

    assert [row.name for row in rows] == [alpha]
    with cache_db(workspace).read() as conn:
        indexed = [r[0] for r in conn.execute("SELECT listing_name FROM listing_index").fetchall()]
        dep_names = {
            r[0] for r in conn.execute("SELECT listing_name FROM listing_index_deps").fetchall()
        }
    assert indexed == [alpha]
    assert dep_names == {alpha}


def test_corrupt_persisted_row_and_deps_fall_back_to_recompute(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    list_listings(workspace, etsy_states=_states({}))
    wait_for_measuring()
    expected = list_listings(workspace, etsy_states=_states({}))

    with cache_db(workspace).write() as conn:
        conn.execute(
            "UPDATE listing_index SET row_json = ?, lead_picture_json = ? WHERE listing_name = ?",
            ("{not-json", "{not-json", FIXTURE_LISTING),
        )
        conn.execute(
            "UPDATE listing_index_deps SET stamp_json = ? WHERE listing_name = ?",
            ("bad-stamp", FIXTURE_LISTING),
        )

    _clear_ram_caches()
    recovered = list_listings(workspace, etsy_states=_states({}))
    assert recovered == expected
    lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert lead is not None


def test_fifty_listing_cold_start_skips_yaml_parse_and_detects_single_edit(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    template_yaml = workspace.listing_file(FIXTURE_LISTING).read_text(encoding="utf-8")
    for idx in range(1, 50):
        name = f"trail-{idx:02d}"
        target = workspace.listing_file(name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(template_yaml, encoding="utf-8")
        a_lock(remote={"etsy_listing_id": 1000 + idx}, stages_completed=["etsy_listing"]).write(
            workspace.lock_file(name)
        )
    all_states = _states({1000 + idx: "active" for idx in range(1, 50)})

    list_listings(workspace, etsy_states=all_states)
    wait_for_measuring()
    warm = list_listings(workspace, etsy_states=all_states)
    assert len(warm) == 50

    _clear_ram_caches()
    load_calls = 0
    lock_reads = 0
    real_load = Workspace.load_listing
    real_lock = Lockfile.read

    def spy_load(self: Workspace, listing: str):
        nonlocal load_calls
        load_calls += 1
        return real_load(self, listing)

    def spy_lock(path: Path):
        nonlocal lock_reads
        lock_reads += 1
        return real_lock(path)

    monkeypatch.setattr(Workspace, "load_listing", spy_load)
    monkeypatch.setattr(Lockfile, "read", staticmethod(spy_lock))

    cold = list_listings(workspace, etsy_states=all_states)
    assert cold == warm
    assert load_calls == 0
    assert lock_reads == 0

    edit_listing(workspace.root, "trail-25", brief="Single external edit on listing 25.\n")
    _clear_ram_caches()
    updated = list_listings(workspace, etsy_states=all_states)
    assert len(updated) == 50
    assert load_calls == 1
    assert lock_reads == 1


def test_missing_listing_yaml_with_lockfile_round_trips_across_cold_start(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    orphan = "lock-only"
    a_lock(remote={"etsy_listing_id": 505}, stages_completed=["etsy_listing"]).write(
        workspace.lock_file(orphan)
    )
    states = _states({505: "draft"})
    list_listings(workspace, etsy_states=states)
    wait_for_measuring()
    warm = list_listings(workspace, etsy_states=states)

    _clear_ram_caches()
    recomputed = _spy_recomputed_names(monkeypatch)
    cold = list_listings(workspace, etsy_states=states)

    assert cold == warm
    assert recomputed == []
    by_name = {row.name: row for row in cold}
    assert by_name[orphan].listing is None
    assert by_name[orphan].etsy_listing_id == 505


def test_lead_picture_invalidates_on_listing_edit_but_ignores_lockfile_edit(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    list_listings(workspace, etsy_states=_states({}))
    first_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert first_lead is not None

    a_lock(remote={"etsy_listing_id": 88}, stages_completed=["etsy_listing"]).write(
        workspace.lock_file(FIXTURE_LISTING)
    )
    _clear_ram_caches()

    load_calls = 0
    real_load = Workspace.load_listing

    def spy_load(self: Workspace, listing: str):
        nonlocal load_calls
        load_calls += 1
        return real_load(self, listing)

    monkeypatch.setattr(Workspace, "load_listing", spy_load)

    after_lock = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert after_lock == first_lead
    assert load_calls == 0

    edit_listing(
        workspace.root,
        FIXTURE_LISTING,
        media=[{"id": "colour-chart-01", "template": "colour-chart-01"}],
    )
    _clear_ram_caches()
    after_edit = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert after_edit is not None
    assert after_edit != first_lead
    assert load_calls == 1


def test_lead_picture_with_no_image_media_and_string_image_round_trips(
    workspace_root: Path, monkeypatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    edit_listing(workspace.root, FIXTURE_LISTING, media=[])
    assert (
        listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING) is None
    )
    _clear_ram_caches()

    load_calls = 0
    real_load = Workspace.load_listing

    def spy_load(self: Workspace, listing: str):
        nonlocal load_calls
        load_calls += 1
        return real_load(self, listing)

    monkeypatch.setattr(Workspace, "load_listing", spy_load)
    assert (
        listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING) is None
    )
    assert load_calls == 0

    edit_listing(workspace.root, FIXTURE_LISTING, media=["designs/take-a-hike.png"])
    _clear_ram_caches()
    string_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)
    assert string_lead is not None
    assert string_lead.entry == "designs/take-a-hike.png"
    assert string_lead.versions is None
    assert load_calls == 1

    _clear_ram_caches()
    cold_string_lead = listing_lead_picture(
        workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING
    )
    assert cold_string_lead == string_lead
    assert load_calls == 1


def test_corrupt_dep_kinds_and_dir_stamps_recover_cleanly(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    list_listings(workspace, etsy_states=_states({}))
    wait_for_measuring()
    expected = list_listings(workspace, etsy_states=_states({}))

    for dep_kind, stamp in (("dir", "not-json"), ("dir", '[["x", true, 1]]'), ("other", "null")):
        with cache_db(workspace).write() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO listing_index_deps "
                "(listing_name, dep_kind, dep_path, stamp_json) VALUES (?, ?, ?, ?)",
                (FIXTURE_LISTING, dep_kind, "synthetic-dep", stamp),
            )
        _clear_ram_caches()
        assert list_listings(workspace, etsy_states=_states({})) == expected


@pytest.mark.custom_listing
def test_custom_listing_round_trips_identically_across_cold_start(
    workspace: Workspace, monkeypatch
) -> None:
    list_listings(workspace, etsy_states=_states({}))
    wait_for_measuring()
    warm_rows = list_listings(workspace, etsy_states=_states({}))
    assert warm_rows[0].listing is not None
    assert warm_rows[0].listing.kind == "custom"
    warm_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)

    _clear_ram_caches()
    recomputed = _spy_recomputed_names(monkeypatch)
    cold_rows = list_listings(workspace, etsy_states=_states({}))
    _clear_ram_caches()
    cold_lead = listing_lead_picture(workspace, WorkspaceFacts.gather(workspace), FIXTURE_LISTING)

    assert cold_rows == warm_rows
    assert cold_lead == warm_lead
    assert recomputed == []
