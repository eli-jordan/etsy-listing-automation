"""Position fit digests persist in `.cache/cache.db` across restarts without decompressing
`.npz` archives, and invalidate whenever a fit file's version changes (ADR-0078, P4)."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from etsy_listings.core.preparation import position_fits
from etsy_listings.core.preparation.artifacts import Artifacts
from etsy_listings.core.preparation.position_fits import FitRequest, PositionFits, positioned_quads
from etsy_listings.core.render.config import BoundingBox
from etsy_listings.core.render.positions import Pose, compose
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.template_state import template_state

from tests.support.marigold import listing_with_prepared_marigold

POSE = Pose(scale=0.9, offset_x=0.05, offset_y=-0.04, rotation=10)


def _fit_request(workspace) -> FitRequest:
    config = template_state(workspace, "shirt").require()
    box: BoundingBox = compose(config.bounding_box, POSE)
    inputs = Artifacts(workspace).saved_inputs("shirt")
    requests = PositionFits(workspace).requests(
        "shirt", inputs, positioned_quads(config, {None: box})
    )
    return requests[None]


def test_ensure_digest_persists_in_cache_db_across_restarts_without_reloading_npz(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = listing_with_prepared_marigold(workspace_root)
    fits = PositionFits(workspace)
    request = _fit_request(workspace)
    first = fits.ensure_digest(request)

    position_fits._FIT_DIGESTS.clear()
    position_fits._FITS.clear()

    def refuse_load(*_args: object, **_kwargs: object) -> object:
        raise AssertionError("re-read maps.npz instead of reading fit_digests from cache.db")

    monkeypatch.setattr(PositionFits, "_load", staticmethod(refuse_load))

    assert fits.ensure_digest(request) == first


def test_ensure_digest_invalidates_when_fit_archive_version_changes(workspace_root: Path) -> None:
    workspace = listing_with_prepared_marigold(workspace_root)
    fits = PositionFits(workspace)
    request = _fit_request(workspace)
    first = fits.ensure_digest(request)

    # Forge a stale digest in cache.db, then rewrite maps.npz so its file_version changes.
    with cache_db(workspace).write() as conn:
        updated = conn.execute(
            "UPDATE fit_digests SET digest = ? WHERE fit_key = ?",
            ("0" * 64, request.key),
        ).rowcount
    assert updated == 1

    archive = workspace.position_fit(request.key) / position_fits._ARCHIVE
    raw = archive.read_bytes()
    archive.write_bytes(raw)
    stat = archive.stat()
    os.utime(archive, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
    position_fits._FIT_DIGESTS.clear()
    position_fits._FITS.clear()

    assert fits.ensure_digest(request) == first


def test_prune_removes_fit_digest_row_from_cache_db(workspace_root: Path) -> None:
    workspace = listing_with_prepared_marigold(workspace_root)
    fits = PositionFits(workspace)
    request = _fit_request(workspace)
    fits.ensure_digest(request)

    assert fits.prune([]) == [request.key]
    with cache_db(workspace).read() as conn:
        row = conn.execute(
            "SELECT digest FROM fit_digests WHERE fit_key = ?", (request.key,)
        ).fetchone()
    assert row is None
