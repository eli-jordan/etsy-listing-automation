"""The CSV that Pinterest's Bulk create Pins page takes (technical design, *Posting*; spikes, S3).

Named ``bulk_csv`` rather than the technical design's ``csv.py``, which would shadow the
standard library's ``csv`` (ruff A005).

Pinterest fetches each pin's media from the shop's GitHub Pages site, so the Media URL and a
video's Thumbnail point there, under ``media/<week>/``. The publish date has no zone: Pinterest
reads it in the account's own zone (S3), so the slot is converted to that zone first."""

from __future__ import annotations

import csv
import io
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from pathlib import PurePosixPath
from typing import Final

from etsy_listings.core.config.pinterest import PostingSettings
from etsy_listings.core.pinterest.model import Pin

COLUMNS: Final = (
    "Title",
    "Media URL",
    "Pinterest board",
    "Thumbnail",
    "Description",
    "Link",
    "Publish date",
    "Keywords",
)


def pages_path(media_file: str, week: date) -> str:
    """Where a rendered file goes in the Pages clone: ``media/<week>/<file name>``."""
    name = PurePosixPath(media_file.replace("\\", "/")).name
    return f"media/{week.isoformat()}/{name}"


def _publish_date(slot_at: datetime) -> str:
    """Pinterest reads a zone-less publish date as UTC, whatever the account's country: a
    `19:00:00` row published at 19:07 UTC (spike S3, 2026-12-21)."""
    return slot_at.astimezone(UTC).replace(tzinfo=None).isoformat(timespec="seconds")


def bulk_csv(
    pins: Sequence[Pin], keywords: Mapping[str, Sequence[str]], posting: PostingSettings
) -> str:
    """One row per pin; ``keywords`` by pin id, from each pin's SEO variant."""
    base = posting.pages_url.rstrip("/") + "/"
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(COLUMNS)
    for pin in pins:
        assert pin.media.file is not None, f"pin {pin.id} has no media to post"
        assert pin.slot_at is not None, f"pin {pin.id} has no slot"
        cover = pin.media.cover
        writer.writerow(
            (
                pin.title,
                base + pages_path(pin.media.file, pin.week_id),
                pin.board,
                "" if cover is None else base + pages_path(cover, pin.week_id),
                pin.description,
                pin.link or "",
                _publish_date(pin.slot_at),
                ",".join(keywords.get(pin.id, ())),
            )
        )
    return out.getvalue()
