"""Reviewing a pin week (plan, PR 5; technical design, *Review*; spec, *Review*): the seller's
routes against a week the build made and the agent filled through its own routes, with the
scripted ``t3`` playing T3 Code (plan P4) and renders made for real on the caller's thread."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.application.pinterest.weeks import build_week
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.pinterest.model import Board, PinMedia, PinWeek, SeoVariant, moved
from etsy_listings.core.pinterest.signals import refresh_signals
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, copy_listing, edit_listing, set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.listings import applied
from tests.support.pinterest import SynchronousPinRenders
from tests.support.t3 import T3_PATH, t3_opened, t3_shown

SHOP_ID = 67961328
HIKE, PARK = 4630158848, 4630158849
WEEK = date(2026, 12, 28)
PREPARE = datetime(2026, 12, 26, 9, 0).astimezone()
PARK_TEE = "park-tee"
MOCKUPS = {
    FIXTURE_LISTING: ".cache/renders/take-a-hike/flat-lay-01/moss.png",
    PARK_TEE: ".cache/renders/park-tee/flat-lay-01/moss.png",
}
NYE = {"title": "Cheers to 2027 Shirt", "tags": ["new year"], "section": "New Years Eve"}
PARK_ETSY = {"title": "National Park Tee", "tags": ["hiking"], "section": "National Parks"}


def _etsy(**fields: Any) -> dict[str, Any]:
    return {"description": {"lead": ""}, "renewal": "manual", **fields}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    edit_listing(workspace_root, etsy=_etsy(**NYE))
    copy_listing(workspace_root, PARK_TEE, etsy=_etsy(**PARK_ETSY))
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    applied(workspace, PARK_TEE, etsy_listing_id=PARK)
    for path in MOCKUPS.values():
        _image(workspace_root / path, (90, 110, 60))
    market = FakeEtsyMarketClient()
    market.seed_listing(market_listing(HIKE, shop_id=SHOP_ID))
    market.seed_listing(market_listing(PARK, shop_id=SHOP_ID))
    refresh_signals(workspace, market, SHOP_ID, now=datetime.now(UTC))
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "start"): t3_opened(), ("thread", "show"): t3_shown()},
    )
    assert build_week(workspace, T3Client(host), now=PREPARE, refresh=lambda: None) is not None
    return workspace


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    server = create_app(
        workspace,
        clients=FakeClients().factories(),
        pin_renders=SynchronousPinRenders(workspace),
    )
    return TestClient(server)


def _image(path: Path, colour: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (480, 480), colour).save(path)


_PIN_BODY: dict[str, Any] = {
    "listing": FIXTURE_LISTING,
    "pattern": "mockup",
    "title": "A pin",
    "description": "A tee.",
    "board": "Shirts",
    "new_board": True,
}


def _add(client: TestClient, slot: int, listing: str = FIXTURE_LISTING) -> dict[str, Any]:
    """The agent's ``pin add``, then the pin as the review shows it."""
    body = {**_PIN_BODY, "slot": slot, "listing": listing, "mockup": MOCKUPS[listing]}
    body["title"] = f"Pin {slot}"
    answer = client.post(f"/api/pinterest/weeks/{WEEK.isoformat()}/pins", json=body).json()
    assert answer["ok"], answer
    pin: dict[str, Any] = answer["pin"]
    return pin


def _ready(client: TestClient) -> None:
    assert client.post(f"/api/pinterest/weeks/{WEEK.isoformat()}/ready").status_code == 200


def _week(client: TestClient) -> dict[str, Any]:
    """The last active week: the one the fixture built."""
    response = client.get("/api/pinterest/weeks")
    assert response.status_code == 200, response.text
    week: dict[str, Any] = response.json()[-1]
    return week


def _patch(client: TestClient, pin_id: str, **changes: Any) -> Any:
    return client.patch(f"/api/pinterest/pins/{pin_id}", json=changes)


def _slot_pins(week: dict[str, Any]) -> list[str | None]:
    return [None if s["pin"] is None else s["pin"]["id"] for s in week["slots"]]


# The week


def test_the_running_week_is_listed_before_next_week_s_and_a_done_one_isn_t(
    workspace: Workspace, client: TestClient
) -> None:
    store = PinterestStore(workspace)
    running = PinWeek(id=date(2026, 12, 21), status="running", created_at=PREPARE)
    store.put_week(running)
    store.put_week(PinWeek(id=date(2026, 12, 14), status="done", created_at=PREPARE))
    building = [(w["id"], w["status"]) for w in client.get("/api/pinterest/weeks").json()]
    assert building == [("2026-12-21", "running"), (WEEK.isoformat(), "building")]
    pin = _add(client, 1)
    _ready(client)

    first_week, week = client.get("/api/pinterest/weeks").json()

    assert (first_week["id"], first_week["status"]) == ("2026-12-21", "running")
    assert (week["id"], week["status"]) == (WEEK.isoformat(), "ready")
    assert len(week["slots"]) == 7
    first = week["slots"][0]
    assert (first["slot"], first["at"]) == (1, "2026-12-28T20:00:00-05:00")
    assert first["pin"]["id"] == pin["id"]
    assert first["pin"]["locked"] is False
    assert week["empty"] == 6
    assert client.get(f"/api/pinterest/weeks/{running.id.isoformat()}").json()["status"] == (
        "running"
    )


def test_a_pin_s_media_is_served_for_the_review(client: TestClient) -> None:
    pin = _add(client, 1)
    _ready(client)

    url = _week(client)["slots"][0]["pin"]["media_url"]
    response = client.get(url)

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert pin["id"] in url


def test_a_video_pin_serves_its_mp4_and_its_cover(workspace: Workspace, client: TestClient) -> None:
    store = PinterestStore(workspace)
    pin = store.pin(_add(client, 1)["id"])
    assert pin is not None
    folder = workspace.pinterest_dir() / WEEK.isoformat() / "media"
    (folder / f"{pin.id}.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    _image(folder / f"{pin.id}-cover.jpg", (90, 110, 60))
    media = PinMedia(
        file=f".state/pinterest/{WEEK.isoformat()}/media/{pin.id}.mp4",
        cover=f".state/pinterest/{WEEK.isoformat()}/media/{pin.id}-cover.jpg",
        render="done",
    )
    store.put_pin(pin.model_copy(update={"pattern": "video", "media": media}))
    _add(client, 2)

    first, second = (slot["pin"] for slot in _week(client)["slots"][:2])

    assert client.get(first["media_url"]).headers["content-type"] == "video/mp4"
    cover = client.get(first["cover_url"])
    assert (cover.status_code, cover.headers["content-type"]) == (200, "image/jpeg")
    assert second["cover_url"] is None
    assert client.get(f"/api/pinterest/pins/{second['id']}/cover").status_code == 404


def test_no_week_yet_is_an_empty_list(workspace: Workspace, client: TestClient) -> None:
    PinterestStore(workspace).delete_week(WEEK)

    assert client.get("/api/pinterest/weeks").json() == []


# Approve, skip, undo, remove


def test_each_pin_carries_its_listing_s_title_for_links_to(client: TestClient) -> None:
    """Pin details' Links to names the listing by its title (interactions, *Pin details*)."""
    pin = _add(client, 1)["id"]

    [first, *_] = _week(client)["slots"]
    assert first["pin"]["listing_title"] == NYE["title"]
    assert _patch(client, pin, status="approved").json()["listing_title"] == NYE["title"]


def test_approve_skip_undo_and_remove(client: TestClient) -> None:
    pin = _add(client, 1)["id"]

    assert _patch(client, pin, status="approved").json()["status"] == "approved"
    assert _patch(client, pin, status="pending").json()["status"] == "pending"
    assert _patch(client, pin, status="skipped").json()["status"] == "skipped"
    assert _patch(client, pin, status="pending").json()["status"] == "pending"
    removed = _patch(client, pin, status="removed").json()

    assert (removed["status"], removed["slot_at"]) == ("removed", None)
    assert _slot_pins(_week(client))[0] is None
    assert _patch(client, pin, status="pending").status_code == 422


def test_a_pin_whose_render_failed_can_t_be_approved(
    workspace: Workspace, client: TestClient
) -> None:
    pin = _add(client, 1)["id"]
    store = PinterestStore(workspace)
    found = store.pin(pin)
    assert found is not None
    store.put_pin(found.model_copy(update={"media": PinMedia(render="failed", render_error="x")}))

    response = _patch(client, pin, status="approved")

    assert response.status_code == 422
    assert "image" in response.json()["detail"]


def test_edit_text_pick_a_variant_and_change_the_board(
    workspace: Workspace, client: TestClient
) -> None:
    pin = _add(client, 1)["id"]
    store = PinterestStore(workspace)
    store.put_board(Board(name="Hiking Shirts"))
    other = SeoVariant(id="v2", title="Trail Tee", description="For hikers.", created_at=PREPARE)
    store.put_seo(FIXTURE_LISTING, (*store.seo(FIXTURE_LISTING), other))

    edited = _patch(client, pin, title="My own title", description="My own words").json()
    assert (edited["title"], edited["variant_id"]) == ("My own title", None)
    picked = _patch(client, pin, variant_id="v2").json()
    assert (picked["title"], picked["description"], picked["variant_id"]) == (
        "Trail Tee",
        "For hikers.",
        "v2",
    )
    known = _patch(client, pin, board="Hiking Shirts").json()
    assert (known["board"], known["new_board"]) == ("Hiking Shirts", False)
    proposed = _patch(client, pin, board="Trail Shirts").json()
    assert (proposed["board"], proposed["new_board"]) == ("Trail Shirts", True)

    too_long = _patch(client, pin, title="x" * 101)
    assert too_long.status_code == 422
    assert _patch(client, pin, variant_id="nope").status_code == 422


# Moving


def test_move_to_an_empty_slot_and_swap(client: TestClient) -> None:
    first = _add(client, 1)["id"]
    second = _add(client, 2)["id"]

    moved_week = client.post(f"/api/pinterest/pins/{first}/move", json={"slot": 4}).json()
    assert _slot_pins(moved_week)[:4] == [None, second, None, first]

    swapped = client.post(f"/api/pinterest/pins/{second}/move", json={"slot": 4}).json()
    assert _slot_pins(swapped)[:4] == [None, first, None, second]
    assert swapped["slots"][3]["pin"]["slot_at"] == swapped["slots"][3]["at"]


def test_an_uploading_pin_doesn_t_move_and_can_t_be_swapped_with(
    workspace: Workspace, client: TestClient
) -> None:
    first = _add(client, 1)["id"]
    second = _add(client, 2)["id"]
    store = PinterestStore(workspace)
    found = store.pin(first)
    assert found is not None
    store.put_pin(moved(moved(found, "approved"), "uploading"))

    own = client.post(f"/api/pinterest/pins/{first}/move", json={"slot": 3})
    onto = client.post(f"/api/pinterest/pins/{second}/move", json={"slot": 1})

    assert (own.status_code, onto.status_code) == (422, 422)
    assert _week(client)["slots"][0]["pin"]["locked"] is True
    assert _slot_pins(_week(client))[:2] == [first, second]


# Change image


def test_an_image_change_re_renders_the_pin(workspace: Workspace, client: TestClient) -> None:
    pin = _add(client, 1)["id"]
    assert _patch(client, pin, status="approved").status_code == 200

    response = client.post(
        f"/api/pinterest/pins/{pin}/image", json={"pattern": "artwork", "colour": "#1E40AF"}
    )

    assert response.status_code == 200, response.text
    changed = response.json()
    assert (changed["pattern"], changed["status"]) == ("artwork", "pending")
    assert changed["source"]["colour"] == "#1e40af"
    assert changed["media"]["render"] == "done"
    with Image.open(workspace.root / changed["media"]["file"]) as image:
        red, green, blue = image.convert("RGB").getpixel((990, 1490))
    assert abs(red - 0x1E) + abs(green - 0x40) + abs(blue - 0xAF) < 12
    refused = client.post(f"/api/pinterest/pins/{pin}/image", json={"pattern": "mockup"})
    assert refused.status_code == 422


def test_options_list_the_listing_s_mockups_colours_variants_and_the_boards(
    workspace: Workspace, client: TestClient
) -> None:
    pin = _add(client, 1)["id"]
    store = PinterestStore(workspace)
    store.put_board(Board(name="Hiking Shirts"))
    used = SeoVariant(id="v1", title="t", description="d", created_at=PREPARE, used_at=PREPARE)
    store.put_seo(FIXTURE_LISTING, (used, used.model_copy(update={"id": "v2", "used_at": None})))

    options = client.get(f"/api/pinterest/options/{pin}").json()

    [mockup] = options["mockups"]
    assert mockup["path"] == MOCKUPS[FIXTURE_LISTING]
    assert client.get(mockup["url"]).status_code == 200
    names = [colour["name"] for colour in options["colours"]]
    assert names[-3:] == ["Black", "White", "Cream"]
    assert options["artwork"] is True
    # Every stored variant, a used one too, so the versions list shows them all.
    assert [(v["id"], v["used_at"] is None) for v in options["variants"]] == [
        ("v1", False),
        ("v2", True),
    ]
    assert options["boards"] == ["Hiking Shirts"]


# Fill


def test_fill_makes_a_plain_mockup_pin_with_the_next_unused_variant_and_a_matching_board(
    workspace: Workspace, client: TestClient
) -> None:
    store = PinterestStore(workspace)
    store.put_board(Board(name="New Years Eve Shirts"))
    store.put_board(Board(name="Funny Shirts"))
    variant = SeoVariant(
        id="v1", title="NYE 2027 Tee", description="Ring it in.", created_at=PREPARE
    )
    store.put_seo(FIXTURE_LISTING, (variant,))

    response = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/fill",
        json={"slot": 3, "listing": FIXTURE_LISTING},
    )

    assert response.status_code == 200, response.text
    pin = response.json()
    assert (pin["pattern"], pin["source"]["mockup"]) == ("mockup", MOCKUPS[FIXTURE_LISTING])
    assert (pin["title"], pin["description"], pin["variant_id"]) == (
        "NYE 2027 Tee",
        "Ring it in.",
        "v1",
    )
    assert (pin["board"], pin["new_board"]) == ("New Years Eve Shirts", False)
    assert pin["slot_at"] == "2026-12-30T20:00:00-05:00"
    assert pin["media"]["render"] == "done"
    assert pin["link"] == f"https://naturallyinkedstudio.etsy.com/listing/{HIKE}"
    taken = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/fill",
        json={"slot": 3, "listing": PARK_TEE},
    )
    assert taken.status_code == 422


def test_fill_falls_back_to_the_etsy_title_and_a_new_board_named_for_the_section(
    workspace: Workspace, client: TestClient
) -> None:
    PinterestStore(workspace).put_board(Board(name="New Years Eve Shirts"))

    pin = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/fill",
        json={"slot": 5, "listing": PARK_TEE},
    ).json()

    assert (pin["title"], pin["description"]) == ("National Park Tee", "National Park Tee")
    assert pin["variant_id"] is None  # the Etsy title is no SEO variant (PR 12 replaces P3)
    assert PinterestStore(workspace).seo(PARK_TEE) == ()
    assert (pin["board"], pin["new_board"]) == ("National Parks", True)


def test_fill_skips_a_used_variant_and_one_another_pin_of_the_week_holds(
    workspace: Workspace, client: TestClient
) -> None:
    """Fill picks the listing's next unused variant (plan, PR 12)."""
    variants = [
        SeoVariant(id=f"v{n}", title=f"Hike {n}", description="Words", created_at=PREPARE)
        for n in (1, 2, 3)
    ]
    used = variants[0].model_copy(update={"used_at": PREPARE})
    PinterestStore(workspace).put_seo(FIXTURE_LISTING, (used, *variants[1:]))

    first, second = (
        client.post(
            f"/api/pinterest/weeks/{WEEK.isoformat()}/fill",
            json={"slot": slot, "listing": FIXTURE_LISTING},
        ).json()
        for slot in (3, 4)
    )

    assert [(p["variant_id"], p["title"]) for p in (first, second)] == [
        ("v2", "Hike 2"),
        ("v3", "Hike 3"),
    ]


def test_fill_isn_t_kept_from_a_variant_by_another_listing_s_pin_with_the_same_id(
    workspace: Workspace, client: TestClient
) -> None:
    """Variant ids are the listing's own: another listing's "v1" holds nothing of this one."""
    store = PinterestStore(workspace)
    for name in (PARK_TEE, FIXTURE_LISTING):
        store.put_seo(name, (SeoVariant(id="v1", title=name, description="d", created_at=PREPARE),))
    park = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/fill", json={"slot": 3, "listing": PARK_TEE}
    ).json()

    hike = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/fill",
        json={"slot": 4, "listing": FIXTURE_LISTING},
    ).json()

    assert (park["variant_id"], hike["variant_id"]) == ("v1", "v1")
    assert hike["title"] == FIXTURE_LISTING


def test_the_eligible_listings_put_the_shortlist_first(
    workspace: Workspace, client: TestClient
) -> None:
    path = f"/api/pinterest/weeks/{WEEK.isoformat()}/listings"
    listings = client.get(path).json()

    names = [listing["name"] for listing in listings]
    assert set(names) == {FIXTURE_LISTING, PARK_TEE}
    assert listings[0]["shortlisted"] is True
    assert listings[0]["reasons"]["seasonal"][0]["id"] == "new-years-eve"
    found = client.get(path, params={"q": "park"}).json()
    assert [listing["name"] for listing in found] == [PARK_TEE]


def test_each_week_s_eligible_listings_follow_its_own_shortlist(
    workspace: Workspace, client: TestClient
) -> None:
    running = PinWeek(id=date(2026, 12, 21), status="running", created_at=PREPARE)
    PinterestStore(workspace).put_week(running)

    listings = client.get("/api/pinterest/weeks/2026-12-21/listings").json()

    assert {listing["name"] for listing in listings} == {FIXTURE_LISTING, PARK_TEE}
    assert not any(listing["shortlisted"] for listing in listings)
    assert client.get("/api/pinterest/weeks/2026-12-14/listings").status_code == 404


def test_shared_images_are_never_offered_as_mockups(
    workspace: Workspace, client: TestClient
) -> None:
    shared = "common-media/size-guide.png"
    _image(workspace.root / shared, (255, 255, 255))
    listing = workspace.listing_file(FIXTURE_LISTING)
    text = listing.read_bytes().decode().replace("\r\n", "\n")
    assert "\nmedia:\n" in text
    listing.write_bytes(text.replace("\nmedia:\n", f"\nmedia:\n- {shared}\n", 1).encode())
    pin = _add(client, 1)["id"]

    options = client.get(f"/api/pinterest/options/{pin}").json()
    print(
        "DBG",
        options,
        workspace.load_listing(FIXTURE_LISTING).media[:2],
        (workspace.root / shared).is_file(),
    )
    added = client.post(
        f"/api/pinterest/weeks/{WEEK.isoformat()}/pins",
        json={**_PIN_BODY, "slot": 2, "mockup": shared},
    ).json()
    changed = client.post(
        f"/api/pinterest/pins/{pin}/image", json={"pattern": "mockup", "mockup": shared}
    )

    assert [m["path"] for m in options["mockups"]] == [MOCKUPS[FIXTURE_LISTING]]
    assert [e["field"] for e in added["errors"]] == ["mockup"]
    assert changed.status_code == 422
