"""The bulk-create CSV (technical design, *Posting*; spikes, S3): Pinterest's columns, the media
on the Pages site, and each publish date in the account's zone with no zone written."""

from __future__ import annotations

import csv
import io
from datetime import date, datetime

from etsy_listings.core.config.pinterest import PostingSettings
from etsy_listings.core.pinterest.bulk_csv import COLUMNS, bulk_csv, pages_path
from etsy_listings.core.pinterest.model import MockupSource, Pin, PinMedia, SlidesSource
from etsy_listings.core.pinterest.slots import EASTERN

WEEK = date(2026, 12, 28)
PAGES = "https://eli-jordan.github.io/naturallyinkedstudio-pins/"


def _pin(n: int, **fields: object) -> Pin:
    values: dict[str, object] = {
        "id": f"2026-12-28-{n}",
        "week_id": WEEK,
        "slot_at": datetime(2026, 12, 28, 20, 0, tzinfo=EASTERN),
        "listing_name": "take-a-hike",
        "status": "approved",
        "pattern": "mockup",
        "source": MockupSource(mockup="m.png"),
        "media": PinMedia(
            file=f".state/pinterest/2026-12-28/media/2026-12-28-{n}.jpg", render="done"
        ),
        "title": "New Year's Eve Shirt",
        "description": "A retro tee, for the party.",
        "board": "New Years Eve Shirts",
        "link": "https://naturallyinkedstudio.etsy.com/listing/4630158848",
    }
    return Pin.model_validate(values | fields)


def _rows(text: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text)))


def test_an_image_pin_s_row() -> None:
    text = bulk_csv(
        [_pin(1)], {"2026-12-28-1": ("new years eve shirt", "2027 party")}, PostingSettings()
    )

    assert text.splitlines()[0] == ",".join(COLUMNS)
    assert COLUMNS == (
        "Title",
        "Media URL",
        "Pinterest board",
        "Thumbnail",
        "Description",
        "Link",
        "Publish date",
        "Keywords",
    )
    [row] = _rows(text)
    assert row == {
        "Title": "New Year's Eve Shirt",
        "Media URL": f"{PAGES}media/2026-12-28/2026-12-28-1.jpg",
        "Pinterest board": "New Years Eve Shirts",
        "Thumbnail": "",
        "Description": "A retro tee, for the party.",
        "Link": "https://naturallyinkedstudio.etsy.com/listing/4630158848",
        "Publish date": "2026-12-29T01:00:00",
        "Keywords": "new years eve shirt,2027 party",
    }


def test_a_video_pin_s_row_names_its_cover_as_the_thumbnail() -> None:
    video = _pin(
        2,
        pattern="video",
        source=SlidesSource(slides=("a.png", "b.png")),
        media=PinMedia(
            file=".state/pinterest/2026-12-28/media/2026-12-28-2.mp4",
            cover=".state/pinterest/2026-12-28/media/2026-12-28-2-cover.jpg",
            render="done",
        ),
    )

    [row] = _rows(bulk_csv([video], {}, PostingSettings()))

    assert row["Media URL"] == f"{PAGES}media/2026-12-28/2026-12-28-2.mp4"
    assert row["Thumbnail"] == f"{PAGES}media/2026-12-28/2026-12-28-2-cover.jpg"
    assert row["Keywords"] == ""


def test_the_publish_date_is_the_slot_in_utc_whatever_the_account_s_zone() -> None:
    pacific = PostingSettings(account_time_zone="America/Los_Angeles")

    [row] = _rows(bulk_csv([_pin(1)], {}, pacific))

    assert row["Publish date"] == "2026-12-29T01:00:00"


def test_a_pages_url_without_its_last_slash_still_joins() -> None:
    settings = PostingSettings(pages_url=PAGES.rstrip("/"))

    [row] = _rows(bulk_csv([_pin(1)], {}, settings))

    assert row["Media URL"] == f"{PAGES}media/2026-12-28/2026-12-28-1.jpg"


def test_each_media_file_s_place_on_the_pages_site() -> None:
    assert pages_path(".state/pinterest/2026-12-28/media/2026-12-28-1.jpg", WEEK) == (
        "media/2026-12-28/2026-12-28-1.jpg"
    )
