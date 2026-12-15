"""The four-state lifecycle rule, on its own (`engine/status.py`).

Pure, so the whole transition table fits here without a workspace, a lockfile
or a network. The end-to-end version -- where the three facts actually come
from -- is `tests/server/behaviour/test_listings_api.py`'s `TestListingStatus`.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from etsy_listings.core.engine.status import (
    DeployChange,
    ListingStatus,
    StatusInputs,
    deploy_change,
    edited_since_apply,
    is_live_etsy_state,
    listing_gestures,
    listing_status,
)


def _status(**facts: object) -> str:
    """The status of an applied, unedited, live listing with ``facts`` over it."""
    return listing_status(StatusInputs(**{"applied": True, "edited": False, "live": True, **facts}))


@pytest.mark.parametrize(
    ("facts", "status"),
    [
        pytest.param({"applied": False, "live": False}, "draft", id="never-applied-is-a-draft"),
        pytest.param({"live": False}, "deployed", id="applied-and-untouched-is-deployed"),
        pytest.param({}, "live", id="published-on-etsy-is-live"),
        # Nobody is looking at the stale copy, so there is nothing to distinguish
        # it from work that has never been applied at all.
        pytest.param({"edited": True, "live": False}, "draft", id="editing-unpublished-is-draft"),
        # The asymmetry with the case above: a buyer *is* looking at the stale
        # copy, which is the gap `dirty` exists to name.
        pytest.param({"edited": True}, "dirty", id="editing-something-published-is-dirty"),
        # Contradictory facts -- Etsy has it, the lockfile does not -- resolve
        # towards what a shop visitor can see, which is the half a user cannot
        # fix by re-running anything.
        pytest.param({"applied": False}, "live", id="live-wins-over-never-applied"),
    ],
)
def test_the_transition_table(facts: dict[str, object], status: str) -> None:
    assert _status(**facts) == status


@pytest.mark.parametrize(
    ("facts", "status"),
    [
        pytest.param({"incomplete": True}, "dirty", id="marked-live-reads-dirty"),
        pytest.param({"incomplete": False}, "live", id="unmarked-live-still-reads-live"),
        # Never live and never fully applied is `draft` regardless -- the marker
        # piggybacks on the existing `edited` branch rather than adding a state
        # of its own.
        pytest.param(
            {"applied": False, "live": False, "incomplete": True},
            "draft",
            id="no-new-status-for-a-never-applied-listing",
        ),
        # ADR-0035, ADR-0036's lifecycle badges take precedence over live/dirty
        # already; the marker must not change that ordering.
        pytest.param(
            {"lifecycle": "retired", "etsy_state": "active", "incomplete": True},
            "pending-retire",
            id="delete-retire-still-win-over-a-marked-listing",
        ),
    ],
)
def test_the_incomplete_marker(facts: dict[str, object], status: str) -> None:
    """ADR-0037. A per-stage lockfile write makes `state.lock.json` newer than
    `listing.yaml` partway through a deploy that then fails, so
    `edited_since_apply` alone would read a partially-applied live listing as
    clean. A set marker must read exactly like an edit would."""
    assert _status(**facts) == status


RETIRED_INACTIVE = {"lifecycle": "retired", "etsy_state": "inactive"}


@pytest.mark.parametrize(
    ("facts", "status"),
    [
        pytest.param(
            {"live": False, "lifecycle": "deleted"}, "pending-delete", id="deleted-is-pending"
        ),
        pytest.param(
            {"lifecycle": "retired", "etsy_state": "active"},
            "pending-retire",
            id="retired-while-etsy-is-still-active-is-pending-retire",
        ),
        pytest.param(
            {**RETIRED_INACTIVE, "last_applied_lifecycle": "retired"},
            "inactive",
            id="retired-applied-and-etsy-inactive-is-inactive",
        ),
        # A typo fix must not paint the row dirty — Un-retire is its own gesture,
        # not a side-effect of saving the yaml.
        pytest.param(
            {**RETIRED_INACTIVE, "last_applied_lifecycle": "retired", "edited": True},
            "inactive",
            id="edits-while-retired-stay-retired",
        ),
        pytest.param({"etsy_state": "inactive"}, "inactive", id="etsy-paused-us-is-inactive"),
        pytest.param({"etsy_state": "removed"}, "inactive", id="etsy-removed-us-is-inactive"),
        pytest.param({"etsy_state": "expired"}, "expired", id="expired-is-named-because-money"),
        # Inventory, not a pause — apply does not treat it as retirement.
        pytest.param({"etsy_state": "sold_out"}, "live", id="sold-out-stays-live"),
        pytest.param(
            {"etsy_state": "inactive", "last_applied_lifecycle": "retired"},
            "draft",
            id="un-retire-is-draft-because-we-want-it-on-sale",
        ),
        pytest.param(
            {"lifecycle": "renew", "etsy_state": "expired"}, "draft", id="pending-renew-is-draft"
        ),
        # Retire on an already-inactive listing writes `retired`; Etsy is not
        # still active, so calling it pending-retire would lie.
        pytest.param(RETIRED_INACTIVE, "inactive", id="adopting-a-remote-pause-is-inactive"),
    ],
)
def test_delete_and_retire_badges(facts: dict[str, object], status: str) -> None:
    """ADR-0035, ADR-0036: the original four remain; these add, and win when both
    could apply. `live` still means "has left draft"; `etsy_state` names
    which published condition, so inactive/expired are not painted live."""
    assert _status(**facts) == status


@pytest.mark.parametrize(
    ("facts", "gestures"),
    [
        ({"published": False}, ("delete",)),
        ({"published": True, "etsy_state": "active"}, ("retire",)),
        ({"lifecycle": "retired", "etsy_state": "active"}, ("un-retire",)),
        ({"lifecycle": "retired", "etsy_state": "inactive"}, ("un-retire",)),
        ({"lifecycle": "deleted"}, ("cancel",)),
        ({"published": True, "etsy_state": "inactive"}, ("retire", "renew")),
        ({"published": True, "etsy_state": "expired"}, ("retire", "renew")),
        ({"published": True, "etsy_state": "sold_out"}, ("retire",)),
    ],
    ids=[
        "never-live-is-delete",
        "live-with-no-lifecycle-is-retire",
        "pending-retire-is-un-retire",
        "retired-applied-is-un-retire",
        "pending-delete-is-cancel",
        "etsy-paused-us-is-retire-and-renew",
        "expired-is-retire-and-renew",
        "sold-out-is-retire-only",
    ],
)
def test_gestures(facts: dict[str, object], gestures: tuple[str, ...]) -> None:
    """lifecycle actions: which buttons the listings table offers. Derived from the
    same facts as the badge, so the two cannot disagree about the row."""
    assert listing_gestures(**facts) == gestures


@pytest.mark.parametrize(
    ("status", "etsy_listing_id", "change"),
    [
        ("draft", None, "add"),
        ("draft", 2, "edit"),
        ("dirty", 1, "edit"),
        ("pending-retire", 1, "edit"),
        ("pending-delete", 1, "remove"),
        ("live", 3, None),
        ("deployed", None, None),
    ],
)
def test_deploy_change(
    status: ListingStatus, etsy_listing_id: int | None, change: DeployChange | None
) -> None:
    """Which list the listings page's Deploy all names a listing in."""
    assert deploy_change(status, etsy_listing_id) == change


@pytest.mark.parametrize(
    ("state", "live"),
    [
        *[(state, True) for state in ["active", "inactive", "sold_out", "expired", "removed"]],
        ("draft", False),
        # A state we could not read is reported as not-live: that is the reading
        # that never overstates what has happened to a shop.
        (None, False),
        ("something-etsy-added-later", False),
    ],
)
def test_what_counts_as_live(state: str | None, *, live: bool) -> None:
    assert is_live_etsy_state(state) is live


class TestEditedSinceApply:
    def _pair(self, tmp_path: Path, *, listing_offset: float) -> tuple[Path, Path]:
        listing = tmp_path / "listing.yaml"
        lock = tmp_path / "state.lock.json"
        listing.write_text("garment_profile: tee\n", encoding="utf-8")
        lock.write_text("{}", encoding="utf-8")
        stamp = time.time() + listing_offset
        os.utime(listing, (stamp, stamp))
        return listing, lock

    def test_a_listing_written_after_the_lockfile_counts_as_edited(self, tmp_path: Path) -> None:
        listing, lock = self._pair(tmp_path, listing_offset=10)
        assert edited_since_apply([listing], lock)

    def test_a_listing_older_than_the_lockfile_does_not(self, tmp_path: Path) -> None:
        listing, lock = self._pair(tmp_path, listing_offset=-10)
        assert not edited_since_apply([listing], lock)

    def test_no_lockfile_is_not_an_edit(self, tmp_path: Path) -> None:
        """ "Never applied" is a fact `listing_status` reads on its own; saying
        it twice would make a never-applied listing look edited."""
        listing = tmp_path / "listing.yaml"
        listing.write_text("garment_profile: tee\n", encoding="utf-8")
        assert not edited_since_apply([listing], tmp_path / "state.lock.json")

    def test_a_missing_listing_is_not_an_edit(self, tmp_path: Path) -> None:
        lock = tmp_path / "state.lock.json"
        lock.write_text("{}", encoding="utf-8")
        assert not edited_since_apply([tmp_path / "listing.yaml"], lock)
