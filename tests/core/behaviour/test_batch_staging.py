"""Staging loose PNGs (batch plan PR 2; spec *Accepted input*, *Frozen
staging*, *Staging validation and naming*; name allocation, ADR-0051, staging expiry).

Through the `batches` package against a writable fixture workspace: what a
session holds after an upload, what a refusal leaves on disk (nothing), and
the names the review shows.
"""

from __future__ import annotations

import os
import re
import sys
import time
from datetime import UTC, datetime, timedelta

import pytest

from etsy_listings.core import batches
from etsy_listings.core.batches import StagingRefusedError, review

from tests.support.batches import STAGED_AT, Staging, png


class TestValidation:
    def test_opaque_and_undersized_pngs_are_not_created_rows_with_the_existing_message(
        self, staging: Staging
    ) -> None:
        session = staging.stage(
            ("Night Hike Club.png", png(1)),
            ("sketch-draft.png", png(2, mode="RGB")),
            ("tiny-logo.png", png(3, size=(40, 50))),
        )

        rows = staging.rows(session.id)
        assert rows["Night Hike Club.png"]["state"] == "ready"
        assert rows["sketch-draft.png"]["state"] == "invalid"
        assert rows["sketch-draft.png"]["message"].startswith(
            "sketch-draft.png has no alpha channel (mode 'RGB')."
        )
        assert rows["tiny-logo.png"]["state"] == "invalid"
        assert rows["tiny-logo.png"]["message"].startswith(
            "tiny-logo.png is 40x50, too small for this garment's 100x120 print area."
        )

    def test_a_file_that_is_not_a_png_refuses_the_upload(self, staging: Staging) -> None:
        with pytest.raises(StagingRefusedError, match=r"readme\.txt is not a PNG"):
            staging.stage(("a.png", png(1)), ("readme.txt", b"hello"))

        assert staging.left() == []


class TestLimits:
    def test_26_unique_pngs_are_refused_with_nothing_on_disk(self, staging: Staging) -> None:
        files = [(f"design-{n}.png", png(n)) for n in range(26)]

        with pytest.raises(StagingRefusedError) as refused:
            staging.stage(*files)

        assert "26 different PNG designs" in str(refused.value)
        assert staging.left() == []

    def test_26_files_that_collapse_to_25_are_accepted_as_one_merged_row(
        self, staging: Staging
    ) -> None:
        files = [(f"design-{n}.png", png(n)) for n in range(25)]
        files.append(("exports/design-0 copy.png", png(0)))

        session = staging.stage(*files)

        assert len(session.rows) == 25
        merged = review(staging.workspace, session).rows[0]
        assert merged.sources == ["design-0.png", "exports/design-0 copy.png"]
        assert (
            merged.note == "2 identical files, staged once: design-0.png, exports/design-0 copy.png"
        )

    def test_a_png_over_the_per_file_limit_is_refused_with_nothing_on_disk(
        self, staging: Staging, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(batches.staging, "MAX_PNG_BYTES", 100)

        with pytest.raises(StagingRefusedError, match=r"big\.png is larger than"):
            staging.stage(("big.png", png(1)))

        assert staging.left() == []

    def test_an_upload_over_the_total_limit_is_refused_with_nothing_on_disk(
        self, staging: Staging, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(batches.staging, "MAX_UPLOAD_BYTES", len(png(1)) + 10)

        with pytest.raises(StagingRefusedError, match="together"):
            staging.stage(("a.png", png(1)), ("b.png", png(2)))

        assert staging.left() == []


class TestNames:
    def test_a_generated_name_that_is_taken_gets_the_next_suffix_and_says_so(
        self, staging: Staging
    ) -> None:
        session = staging.stage(("Take a Hike.png", png(1)), ("take_a_hike.png", png(2)))

        rows = staging.rows(session.id)
        assert rows["Take a Hike.png"]["name"] == "take-a-hike-2"
        assert rows["Take a Hike.png"]["note"] == "take-a-hike is taken, so -2 was added"
        assert rows["take_a_hike.png"]["name"] == "take-a-hike-3"
        assert rows["take_a_hike.png"]["state"] == "ready"

    def test_a_listing_folder_without_a_listing_yaml_still_takes_its_name(
        self, staging: Staging
    ) -> None:
        staging.workspace.listing_dir("lake-loop").mkdir(parents=True)

        session = staging.stage(("lake-loop.png", png(1)))

        assert staging.rows(session.id)["lake-loop.png"]["name"] == "lake-loop-2"

    def test_a_name_with_no_letters_or_digits_must_be_typed(self, staging: Staging) -> None:
        session = staging.stage(("★★★.png", png(1)))

        row = staging.rows(session.id)["★★★.png"]
        assert row["state"] == "name"
        assert row["name"] == ""
        assert (
            row["message"]
            == "The file name has no letters or digits. Type a name for this listing."
        )

    def test_a_typed_name_that_is_taken_is_flagged_with_a_suggestion_not_changed(
        self, staging: Staging
    ) -> None:
        session = staging.stage(("moss and miles.png", png(1)))
        row_id = session.rows[0].id

        staging.store.save(session.renamed(row_id, "take-a-hike", now=STAGED_AT))

        row = staging.rows(session.id)["moss and miles.png"]
        assert row["name"] == "take-a-hike"
        assert row["state"] == "name"
        assert row["message"] == "take-a-hike is already a listing."
        assert row["suggestion"] == "take-a-hike-2"

    def test_a_typed_name_the_generated_names_avoid(self, staging: Staging) -> None:
        session = staging.stage(("lake-loop.png", png(1)), ("other.png", png(2)))
        typed = session.renamed(session.rows[1].id, "lake-loop", now=STAGED_AT)
        staging.store.save(typed)

        rows = staging.rows(session.id)
        assert rows["other.png"]["name"] == "lake-loop"
        assert rows["other.png"]["state"] == "ready"
        assert rows["lake-loop.png"]["name"] == "lake-loop-2"


class TestFrozenTemplate:
    def test_staging_records_when_the_listing_template_was_saved(self, staging: Staging) -> None:
        session = staging.stage(("a.png", png(1)))

        saved = staging.workspace.listing_template_file("heavyweight-tee").stat().st_mtime
        assert session.template_saved_at == datetime.fromtimestamp(saved, tz=UTC)
        assert re.fullmatch(r"heavyweight-tee · \d{1,2} Sep \d\d:\d\d", session.label)

    @pytest.mark.skipif(sys.platform == "win32", reason="time.tzset is POSIX-only")
    def test_the_default_label_is_in_local_time(
        self, staging: Staging, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("TZ", "Europe/Oslo")
        time.tzset()
        try:
            session = staging.stage(("a.png", png(1)))
        finally:
            monkeypatch.undo()
            time.tzset()

        assert session.label == "heavyweight-tee · 27 Sep 13:42"


class TestLifetime:
    def test_the_sweep_removes_a_session_seven_days_after_its_last_edit(
        self, staging: Staging
    ) -> None:
        session = staging.stage(("a.png", png(1)))
        staging.store.save(session.relabelled("Autumn", now=STAGED_AT + timedelta(days=2)))

        staging.store.sweep(now=STAGED_AT + timedelta(days=8))
        assert staging.store.load(session.id) is not None

        staging.store.sweep(now=STAGED_AT + timedelta(days=9, seconds=1))
        assert staging.store.load(session.id) is None
        assert staging.left() == []

    def test_a_session_folder_with_no_readable_record_expires_by_its_own_age(
        self, staging: Staging
    ) -> None:
        now = datetime.now(UTC)
        stale, fresh = (
            staging.workspace.staging_dir("stale"),
            staging.workspace.staging_dir("fresh"),
        )
        for folder in (stale, fresh):
            folder.mkdir(parents=True)
            (folder / "upload.png").write_bytes(png(1))
        eight_days_ago = (now - timedelta(days=8)).timestamp()
        os.utime(stale, (eight_days_ago, eight_days_ago))

        staging.store.sweep(now=now)

        assert not stale.exists()
        assert fresh.is_dir()

    def test_a_record_with_an_unknown_schema_is_absent(self, staging: Staging) -> None:
        session = staging.stage(("a.png", png(1)))
        file = staging.workspace.staging_session_file(session.id)
        file.write_text(file.read_text().replace('"schema": 1', '"schema": 99'))

        assert staging.store.load(session.id) is None


class TestDesignReuse:
    """Identical bytes already in ``designs/`` (spec, *Content
    deduplication*; batch plan PR 7)."""

    def test_a_row_with_the_bytes_of_an_existing_design_says_it_reuses_it(
        self, staging: Staging
    ) -> None:
        staging.workspace.design_file("fjord-mornings").write_bytes(png(4))
        session = staging.stage(("fjord-mornings-final.png", png(4)), ("b.png", png(5)))

        rows = staging.rows(session.id)
        assert rows["fjord-mornings-final.png"]["name"] == "fjord-mornings-final"
        assert rows["fjord-mornings-final.png"]["reuse"] == "fjord-mornings"
        assert rows["fjord-mornings-final.png"]["note"] == (
            "Same image as designs/fjord-mornings.png. The listing reuses that file"
        )
        assert rows["b.png"]["reuse"] is None

    def test_of_two_designs_with_the_same_bytes_the_first_by_name_is_reused(
        self, staging: Staging
    ) -> None:
        staging.workspace.design_file("fjord-b").write_bytes(png(4))
        staging.workspace.design_file("fjord-a").write_bytes(png(4))
        session = staging.stage(("fjord.png", png(4)))

        assert staging.rows(session.id)["fjord.png"]["reuse"] == "fjord-a"

    def test_a_same_sized_design_with_other_bytes_is_not_reused(self, staging: Staging) -> None:
        other = bytearray(png(4))
        other[-5] ^= 0xFF  # inside the IEND CRC: same length, other bytes
        staging.workspace.design_file("look-alike").write_bytes(bytes(other))
        session = staging.stage(("fjord.png", png(4)))

        assert staging.rows(session.id)["fjord.png"]["reuse"] is None

    def test_a_reusing_row_may_take_the_name_of_the_design_it_reuses(
        self, staging: Staging
    ) -> None:
        staging.workspace.design_file("fjord-mornings").write_bytes(png(4))
        session = staging.stage(("Fjord Mornings.png", png(4)))

        row = staging.rows(session.id)["Fjord Mornings.png"]
        assert (row["name"], row["state"], row["reuse"]) == (
            "fjord-mornings",
            "ready",
            "fjord-mornings",
        )

    def test_a_typed_name_may_be_the_design_it_reuses_but_not_another(
        self, staging: Staging
    ) -> None:
        staging.workspace.design_file("fjord-mornings").write_bytes(png(4))
        session = staging.stage(("a.png", png(4)))
        row_id = session.rows[0].id

        staging.store.save(session.renamed(row_id, "fjord-mornings", now=STAGED_AT))
        assert staging.rows(session.id)["a.png"]["state"] == "ready"

        staging.store.save(session.renamed(row_id, "take-a-hike", now=STAGED_AT))
        row = staging.rows(session.id)["a.png"]
        assert (row["state"], row["message"]) == ("name", "take-a-hike is already a listing.")

    def test_a_merged_row_that_reuses_a_design_says_both(self, staging: Staging) -> None:
        staging.workspace.design_file("fjord-mornings").write_bytes(png(4))
        session = staging.stage(("a.png", png(4)), ("b.png", png(4)))

        assert staging.rows(session.id)["a.png"]["note"] == (
            "2 identical files, staged once: a.png, b.png; "
            "Same image as designs/fjord-mornings.png. The listing reuses that file"
        )
