"""This Year's occasions over HTTP (technical design, *Occasions and matching* and *Review*'s
occasion routes; spec, *This Year*): the list with each occasion's next window and match
count, adding, editing and deleting an occasion, and its matching listings."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image

from etsy_listings.core.config.pinterest import SEEDED_OCCASIONS

from tests.support.builders import copy_listing

ETSY = {"description": {"lead": ""}, "renewal": "manual"}


@pytest.fixture
def shop(workspace_root: Path) -> None:
    """Three listings beside the fixture's: one in a New Years Eve section, one tagged NYE,
    and one whose title holds "nye" only inside "canyon"."""
    copy_listing(
        workspace_root,
        "party-tee",
        etsy={
            **ETSY,
            "title": "Happy New Year Party Shirt",
            "tags": [],
            "section": "New Years Eve",
        },
    )
    copy_listing(
        workspace_root,
        "cheers-2027",
        etsy={**ETSY, "title": "Cheers to 2027 Shirt", "tags": ["nye party"], "section": "Party"},
    )
    copy_listing(
        workspace_root,
        "canyon-sunset",
        etsy={**ETSY, "title": "Grand Canyon Sunset Tee", "tags": ["hiking"]},
    )


def _today() -> date:
    """The PC's date, as the server reads it."""
    return datetime.now(UTC).astimezone().date()


def _revision(client: TestClient) -> str:
    return str(client.get("/api/pinterest/occasions").json()["revision"])


def _put(client: TestClient, occasion_id: str, body: dict[str, Any]) -> Response:
    return client.put(
        f"/api/pinterest/occasions/{occasion_id}",
        json=body,
        headers={"If-Match": _revision(client)},
    )


def _fixed(day: date, lead_days: int, **fields: object) -> dict[str, Any]:
    return {
        "name": "Pi Day",
        "rule": {"kind": "fixed", "month": day.month, "day": day.day},
        "lead_days": lead_days,
        **fields,
    }


def _rows(answer: Response) -> dict[str, dict[str, Any]]:
    return {row["occasion"]["id"]: row for row in answer.json()["occasions"]}


@pytest.mark.usefixtures("shop")
def test_with_no_file_the_seeded_occasions_are_listed_in_date_order(
    client: TestClient,
) -> None:
    answer = client.get("/api/pinterest/occasions")

    assert answer.status_code == 200, answer.text
    rows = answer.json()["occasions"]
    assert len(rows) == len(SEEDED_OCCASIONS)
    days = [row["day"] for row in rows]
    assert days == sorted(days)
    assert answer.json()["sections"] == ["New Years Eve", "Party"]
    nye = _rows(answer)["new-years-eve"]
    assert nye["day"].endswith("-12-31")
    assert nye["matches"] == 2  # party-tee by section, cheers-2027 by its tag


@pytest.mark.usefixtures("shop")
def test_an_added_occasion_is_active_within_its_lead_and_counts_its_matches(
    client: TestClient, workspace_root: Path
) -> None:
    soon = _today() + timedelta(days=3)
    later = _today() + timedelta(days=40)

    _put(client, "soon", _fixed(soon, 10, keywords=["hiking"]))
    answer = _put(client, "later", _fixed(later, 10))

    assert answer.status_code == 200, answer.text
    rows = _rows(answer)
    assert len(rows) == len(SEEDED_OCCASIONS) + 2
    assert (rows["soon"]["active"], rows["later"]["active"]) == (True, False)
    assert rows["soon"]["day"] == soon.isoformat()
    assert rows["soon"]["start"] == (soon - timedelta(days=10)).isoformat()
    assert rows["soon"]["matches"] == 1
    written = yaml.safe_load((workspace_root / "pinterest.yaml").read_bytes())
    assert [o["id"] for o in written["occasions"]][-2:] == ["soon", "later"]


def test_an_edited_occasion_keeps_its_place_and_the_files_comments(
    client: TestClient, workspace_root: Path
) -> None:
    (workspace_root / "pinterest.yaml").write_bytes(
        b"occasions:\n"
        b"  # Pi Day sells the geek shirts.\n"
        b"  - id: pi-day\n"
        b"    name: Pi Day\n"
        b"    rule: {kind: fixed, month: 3, day: 14}\n"
        b"    lead_days: 21  # three weeks\n"
        b"  - id: halloween\n"
        b"    name: Halloween\n"
        b"    rule: {kind: fixed, month: 10, day: 31}\n"
        b"    lead_days: 60\n"
    )

    answer = _put(client, "halloween", {**_fixed(date(2027, 10, 31), 45), "name": "Halloween"})

    assert answer.status_code == 200, answer.text
    text = (workspace_root / "pinterest.yaml").read_text(encoding="utf-8")
    assert "# Pi Day sells the geek shirts." in text
    assert "lead_days: 21  # three weeks" in text
    written = yaml.safe_load(text)
    assert [o["id"] for o in written["occasions"]] == ["pi-day", "halloween"]
    assert written["occasions"][1]["lead_days"] == 45


def test_an_occasion_with_a_date_its_month_doesnt_have_is_refused(
    client: TestClient, workspace_root: Path
) -> None:
    answer = _put(
        client,
        "leap",
        _fixed(date(2027, 2, 1), 7) | {"rule": {"kind": "fixed", "month": 2, "day": 30}},
    )

    assert answer.status_code == 422, answer.text
    assert not (workspace_root / "pinterest.yaml").exists()


def test_deleting_a_seeded_occasion_leaves_the_others(client: TestClient) -> None:
    answer = client.delete(
        "/api/pinterest/occasions/pride", headers={"If-Match": _revision(client)}
    )

    assert answer.status_code == 200, answer.text
    assert len(answer.json()["occasions"]) == len(SEEDED_OCCASIONS) - 1
    assert "pride" not in _rows(client.get("/api/pinterest/occasions"))


def test_deleting_an_occasion_there_isnt_is_not_found(client: TestClient) -> None:
    answer = client.delete(
        "/api/pinterest/occasions/pi-day", headers={"If-Match": _revision(client)}
    )

    assert answer.status_code == 404, answer.text


@pytest.mark.usefixtures("shop")
def test_an_occasions_listings_are_its_matches_with_the_nevered_apart(
    client: TestClient,
) -> None:
    body = _fixed(
        date(2027, 12, 31),
        30,
        name="New Year's Eve",
        sections=["New Years Eve"],
        keywords=["nye"],
        always=["take-a-hike"],
        never=["party-tee"],
    )
    _put(client, "new-years-eve", body)

    answer = client.get("/api/pinterest/occasions/new-years-eve/listings")

    assert answer.status_code == 200, answer.text
    assert [_without_thumbnail(m) for m in answer.json()["matches"]] == [
        {"name": "cheers-2027", "title": "Cheers to 2027 Shirt", "reason": "Keyword nye"},
        {"name": "take-a-hike", "title": "", "reason": "Always"},
    ]
    assert [_without_thumbnail(n) for n in answer.json()["never"]] == [
        {"name": "party-tee", "title": "Happy New Year Party Shirt"}
    ]


def _without_thumbnail(listing: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in listing.items() if key != "thumbnail_url"}


@pytest.mark.usefixtures("shop")
def test_each_listing_an_occasion_lists_has_its_first_gallery_image_as_a_thumbnail(
    workspace_root: Path, client: TestClient
) -> None:
    """The matched dialog shows each listing by its first gallery image (interactions, *This
    Year*); a listing with none on disk answers not found, so the dialog shows no picture."""
    mockup = workspace_root / ".cache/renders/take-a-hike/flat-lay-01/moss.png"
    mockup.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (480, 480), (90, 110, 60)).save(mockup)
    _put(client, "hikes", _fixed(date(2027, 5, 1), 30, name="Hikes", always=["take-a-hike"]))
    _put(client, "parties", _fixed(date(2027, 12, 31), 30, name="Parties", never=["party-tee"]))

    [hike] = client.get("/api/pinterest/occasions/hikes/listings").json()["matches"]
    [party] = client.get("/api/pinterest/occasions/parties/listings").json()["never"]

    thumbnail = client.get(hike["thumbnail_url"])
    assert thumbnail.status_code == 200, thumbnail.text
    assert thumbnail.headers["content-type"].startswith("image/")
    assert client.get(party["thumbnail_url"]).status_code == 404


def test_the_listings_of_an_occasion_there_isnt_are_not_found(client: TestClient) -> None:
    assert client.get("/api/pinterest/occasions/pi-day/listings").status_code == 404


@pytest.mark.usefixtures("shop")
def test_one_occasion_reads_as_its_row(client: TestClient) -> None:
    answer = client.get("/api/pinterest/occasions/new-years-eve")

    assert answer.status_code == 200, answer.text
    assert answer.json()["occasion"]["name"] == "New Year's Eve"
    assert answer.json()["occasion"]["rule"] == {"kind": "fixed", "month": 12, "day": 31}
    assert answer.json()["day"].endswith("-12-31")
    assert answer.json()["matches"] == 2


def test_an_occasion_there_isnt_is_not_found(client: TestClient) -> None:
    assert client.get("/api/pinterest/occasions/pi-day").status_code == 404
