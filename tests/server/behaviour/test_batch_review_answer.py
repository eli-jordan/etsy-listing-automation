"""``GET /api/batches/{id}/review``: a batch's listings to check, in one answer."""

from __future__ import annotations

import shutil
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops

from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.batch_review import (
    DESCRIPTION,
    GARMENT,
    SALE_PLAN,
    SIZES,
    STANDARD_PLAN,
    seed_full_batch,
    seed_review_batch,
)
from tests.support.builders import edit_listing, listing_file
from tests.support.clients import FakeClients
from tests.support.listings import applied


@pytest.fixture
def drafting() -> int:
    return 0


@pytest.fixture
def batch(workspace_root: Path, drafting: int) -> Batch:
    return seed_review_batch(workspace_root, drafting=drafting)


@pytest.fixture
def workspace(workspace_root: Path, batch: Batch) -> Workspace:
    """Opened after ``batch`` has rewritten its settings, which a workspace reads once."""
    return Workspace.discover(root_override=workspace_root)


def _review(client: TestClient, batch: Batch) -> dict[str, Any]:
    response = client.get(f"/api/batches/{batch.id}/review")
    assert response.status_code == 200, response.text
    answer: dict[str, Any] = response.json()
    return answer


@pytest.mark.parametrize("drafting", [2])
def test_the_listings_come_in_the_batchs_order_without_the_rows_nobody_can_review(
    client: TestClient, workspace: Workspace, batch: Batch
) -> None:
    names = [row.name for row in batch.rows]
    batch.rows[4].deleted = True
    batch.rows[5].creation = "failed"
    batch.rows[6].creation = "pending"
    BatchStore(workspace).save(batch)

    answer = _review(client, batch)

    assert (answer["id"], answer["label"]) == (batch.id, "Cottage & trail, spring")
    assert answer["listing_template"] == "comfort-tee"
    assert [listing["name"] for listing in answer["listings"]] == [*names[:4], names[9]]
    assert [listing["reviewed"] for listing in answer["listings"]] == [True] * 3 + [False] * 2
    assert answer["drafting"] == 3


def test_a_batch_that_does_not_exist_is_not_found(client: TestClient) -> None:
    response = client.get("/api/batches/nothing-here/review")

    assert response.status_code == 404
    assert "nothing-here" in response.json()["detail"]


def _setup(answer: dict[str, Any], name: str) -> dict[str, dict[str, Any]]:
    lines = _listing(answer, name)["setup"]
    return {line["part"]: {k: v for k, v in line.items() if k != "part"} for line in lines}


def _facts(part: dict[str, Any]) -> dict[str, str]:
    return {fact["label"]: fact["value"] for fact in part["facts"]}


def _listing(answer: dict[str, Any], name: str) -> dict[str, Any]:
    found: dict[str, Any] = next(one for one in answer["listings"] if one["name"] == name)
    return found


def test_the_setup_says_what_the_batch_chose_and_which_listing_has_something_else(
    client: TestClient, batch: Batch
) -> None:
    answer = _review(client, batch)

    assert {part: (chose["name"], chose["about"]) for part, chose in answer["setup"].items()} == {
        "garment": ("Comfort Colors 1717", None),
        "description": ("Everyday tee", None),
        "pricing": ("Standard tee", "$24.99 to $29.99"),
    }
    open_parts = {
        (listing["name"], line["part"])
        for listing in answer["listings"]
        for line in listing["setup"]
        if line["state"] == "open"
    }
    assert open_parts == {("sourdough-era", "pricing")}
    pricing = _setup(answer, "sourdough-era")["pricing"]
    assert (pricing["name"], pricing["about"]) == ("Launch sale", "$19.99 to $24.99")
    assert pricing["offer_batch"]


def test_each_part_says_its_file_and_what_is_in_it(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    copy = "---\ntitle: Everyday tee\nsummary: Sizing and care\ntargets: [description]\n---\n"
    (workspace_root / DESCRIPTION).write_text(f"{copy}Soft.\n\n  Relaxed fit.\nLast.\nMore.\n")
    prices = {"XL": "24.99 USD", "XXL": "26.99 USD", "XXXL": "26.99 USD"}
    edit_listing(workspace_root, "lake-days", prices=prices, price_overrides=COLOUR_PRICES)

    setup = _setup(_review(client, batch), "lake-days")

    assert {part: line["file"] for part, line in setup.items()} == {
        "garment": f"garment-profiles/{GARMENT}.yaml",
        "description": DESCRIPTION,
        "pricing": STANDARD_PLAN,
    }
    garment = _facts(setup["garment"])
    assert garment["Sizes"] == "S to XXXL"
    assert garment["Colours"] == "5 of the 10 it comes in"
    assert garment["Print area"] == "90 × 108 px, front"
    assert _facts(setup["description"]) == {
        "About": "Sizing and care",
        "Starts with": "Soft.\nRelaxed fit.\nLast.",
    }
    priced = _facts(setup["pricing"])
    assert priced.pop("Priced apart") == "Crimson"
    assert priced["XXL to XXXL"] == "$26.99"


def test_what_has_no_file_shows_its_text_and_a_long_one_is_cut(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    text = "It is long. " * 40
    edit_listing(workspace_root, "lake-days", etsy={"description": {"lead": "Hi", "text": text}})
    gone = {"description": {"lead": "Hi", "ref": "common-copy/gone.md"}}
    edit_listing(workspace_root, "sourdough-era", etsy=gone)

    answer = _review(client, batch)

    own = _setup(answer, "lake-days")["description"]
    assert own["file"] is None
    start = _facts(own)["Starts with"]
    assert start.endswith("…")
    assert len(start) < 200
    missing = _setup(answer, "sourdough-era")["description"]
    assert (missing["file"], missing["facts"]) == ("common-copy/gone.md", [])


def test_changing_the_listing_template_afterwards_changes_nothing(
    client: TestClient, workspace: Workspace, batch: Batch
) -> None:
    before = _review(client, batch)
    template = workspace.load_listing_template("comfort-tee")
    changes = {"pricing_plan": SALE_PLAN, "garment_profile": "another", "media": []}
    workspace.write_listing_template("comfort-tee", template.model_copy(update=changes))

    assert _review(client, batch) == before


def test_a_listings_own_choices_are_named_as_its_own(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    own = {"etsy": {"description": {"lead": "Hi", "text": "Its own words"}}}
    prices = dict.fromkeys(SIZES, "31.50 USD")
    edit_listing(workspace_root, "lake-days", **own, pricing_plan=None, prices=prices)

    setup = _setup(_review(client, batch), "lake-days")

    assert (setup["description"]["name"], setup["description"]["state"]) == ("Own text", "open")
    assert (setup["pricing"]["name"], setup["pricing"]["about"]) == ("Own prices", "$31.50")


COLOUR_PRICES = {"crimson": {"S": "25.99 USD"}}


@pytest.mark.parametrize(
    ("own", "name"),
    [
        ({"price_overrides": COLOUR_PRICES}, "Colour prices"),
        ({"prices": {"M": "25.99 USD"}}, "Own prices"),
        ({"prices": {"M": "25.99 USD"}, "price_overrides": COLOUR_PRICES}, "Own prices"),
        (
            {"pricing_plan": "pricing-plans/standard-tee-comfort-colors-1717.yaml"},
            "Standard tee comfort colors 1717",
        ),
        ({"pricing_plan": "pricing-plans/standard_tee.yaml"}, "pricing-plans/standard_tee.yaml"),
    ],
)
def test_a_price_that_reads_like_the_batchs_says_what_is_its_own(
    client: TestClient, workspace_root: Path, batch: Batch, own: dict[str, Any], name: str
) -> None:
    for copy in ("standard-tee-comfort-colors-1717", "standard_tee"):
        shutil.copy(workspace_root / STANDARD_PLAN, workspace_root / f"pricing-plans/{copy}.yaml")
    edit_listing(workspace_root, "lake-days", **own)

    answer = _review(client, batch)

    pricing = _setup(answer, "lake-days")["pricing"]
    assert (pricing["name"], pricing["state"]) == (name, "open")
    assert pricing["about"] == answer["setup"]["pricing"]["about"]


def test_a_description_that_reads_like_the_batchs_goes_by_its_file(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    own = {"etsy": {"description": {"lead": "Hi", "ref": "common-copy/everyday_tee.md"}}}
    edit_listing(workspace_root, "lake-days", **own)

    answer = _review(client, batch)

    assert answer["setup"]["description"]["name"] == "Everyday tee"
    assert _setup(answer, "lake-days")["description"]["name"] == "common-copy/everyday_tee.md"


def test_a_batch_with_words_and_prices_in_its_template_calls_them_the_batchs(
    client: TestClient, workspace: Workspace, workspace_root: Path, batch: Batch
) -> None:
    prices = dict.fromkeys(SIZES, "31.50 USD")
    batch.template["etsy"]["description"] = {"text": "The batch's words"}
    batch.template |= {"pricing_plan": None, "prices": prices, "price_overrides": COLOUR_PRICES}
    BatchStore(workspace).save(batch)
    same = {"etsy": {"description": {"lead": "Hi", "text": "The batch's words"}}}
    priced = {"pricing_plan": None, "prices": prices}
    edit_listing(workspace_root, "lake-days", **same, **priced, price_overrides=COLOUR_PRICES)
    own = {"etsy": {"description": {"lead": "Hi", "text": "Its own words"}}}
    edit_listing(workspace_root, "sourdough-era", **own, **priced)

    answer = _review(client, batch)

    def named(name: str) -> dict[str, tuple[str, str]]:
        setup = _setup(answer, name)
        return {part: (setup[part]["name"], setup[part]["state"]) for part in setup}

    assert answer["setup"]["description"]["name"] == "Batch's text"
    assert answer["setup"]["pricing"]["name"] == "Batch's prices"
    assert named("lake-days") == {
        "garment": ("Comfort Colors 1717", "same"),
        "description": ("Batch's text", "same"),
        "pricing": ("Batch's prices", "same"),
    }
    assert named("sourdough-era") == {
        "garment": ("Comfort Colors 1717", "same"),
        "description": ("Own text", "open"),
        "pricing": ("Own prices", "open"),
    }


def test_a_listing_without_the_batchs_colour_prices_says_so(
    client: TestClient, workspace: Workspace, batch: Batch
) -> None:
    batch.template["price_overrides"] = COLOUR_PRICES
    BatchStore(workspace).save(batch)

    answer = _review(client, batch)

    assert answer["setup"]["pricing"]["name"] == "Standard tee"
    assert _setup(answer, "lake-days")["pricing"]["name"] == "Plan prices only"


def test_another_garment_is_the_listings_to_change_and_its_prices_go_with_it(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    """Two profiles of one blank read the same, so they go by their own names."""
    profiles = workspace_root / "garment-profiles"
    shutil.copy(profiles / "comfort-colors-1717.yaml", profiles / "comfort-colors-eu.yaml")
    edit_listing(workspace_root, "lake-days", garment_profile="comfort-colors-eu")
    edit_listing(workspace_root, "sourdough-era", garment_profile="gone")

    answer = _review(client, batch)

    eu, gone = (_setup(answer, name)["garment"] for name in ("lake-days", "sourdough-era"))
    assert (eu["name"], eu["file"]) == (
        "comfort-colors-eu",
        "garment-profiles/comfort-colors-eu.yaml",
    )
    assert (gone["name"], gone["file"], gone["facts"]) == ("gone", None, [])
    assert {(line["state"], line["offer_batch"]) for line in (eu, gone)} == {("open", False)}
    assert not _setup(answer, "sourdough-era")["pricing"]["offer_batch"]


def test_each_gallery_image_says_what_it_is(client: TestClient, batch: Batch) -> None:
    listing = _listing(_review(client, batch), "moth-and-moon")

    shown = [
        (i["id"], i["kind"], i["label"], i["colour"], i["editable"]) for i in listing["images"]
    ]
    assert shown[:4] == [
        ("folded-with-hat-ivory", "colour", "Folded with hat", "Ivory", True),
        ("./clip.mp4", "video", "Clip", None, False),
        ("common-media/size-guide.png", "shared", "Size guide", None, False),
        ("woman-at-a-cafe", "photo", "Woman at a cafe", "Ivory", True),
    ]
    assert [kind for _, kind, *_ in shown[4:]] == ["photo"] * 6 + ["shared"] + ["colour"] * 4
    assert shown[-4][3] == "Blue jean"
    assert listing["images"][0]["entry"] == {
        "template": "folded-with-hat",
        "colour": "ivory",
        "id": "folded-with-hat-ivory",
    }
    detail = client.get("/api/listings/moth-and-moon").json()
    assert listing["picture_versions"] == detail["picture_versions"]


TURNED = [(50, 20), (80, 50), (50, 80), (20, 50)]
MOVED = [(10, 10), (40, 10), (40, 46), (10, 46)]


@pytest.mark.parametrize("corners", [None, MOVED, TURNED], ids=["default", "moved", "turned"])
def test_the_print_is_where_the_artwork_is_in_the_picture(
    client: TestClient, workspace_root: Path, batch: Batch, corners: list[tuple[int, int]] | None
) -> None:
    """Read off the rendered scene: the artwork is opaque, so it is what the photo doesn't show."""
    if corners is not None:
        box = [{"x": x, "y": y} for x, y in corners]
        edit_listing(
            workspace_root,
            "lake-days",
            template_positions={"folded-with-hat": {"bounding_box": box}},
        )

    image = _listing(_review(client, batch), "lake-days")["images"][0]

    entry = {**image["entry"], "scale": "full"}
    scene = client.get("/api/listings/lake-days/scene-preview", params=entry).content
    photo = Image.open(workspace_root / "mockup-templates/folded-with-hat/ivory.png")
    changed = ImageChops.difference(Image.open(BytesIO(scene)).convert("RGB"), photo).getbbox()
    assert changed is not None
    left, top, right, bottom = changed
    width, height = photo.size
    seen = {
        "x": (left + right) / 2 / width * 100,
        "y": (top + bottom) / 2 / height * 100,
        "width": (right - left) / width * 100,
    }
    assert image["print"] == pytest.approx(seen, abs=1.5)


def test_an_image_without_one_print_in_a_known_place_says_nothing_about_it(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    media = [
        {"template": "colour-chart-01"},
        "./clip.mp4",
        {"id": "canvas", "canvas": "square"},
        {"template": "folded-with-hat", "colour": "ivory"},
        {"template": "woman-at-a-cafe"},
    ]
    edit_listing(workspace_root, "lake-days", media=media)
    (workspace_root / "mockup-templates/woman-at-a-cafe/scene.png").write_bytes(b"not a picture")

    images = _listing(_review(client, batch), "lake-days")["images"]

    assert [image["print"] is not None for image in images] == [False, False, False, True, False]
    assert [(i["editable"], i["label"]) for i in images[1:3]] == [(False, "Clip"), (True, "Canvas")]


def test_what_keeps_a_listing_from_etsy_names_the_words_that_are_missing(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    etsy = {"title": "", "description": {"lead": "", "ref": "common-copy/gone.md"}, "tags": []}
    edit_listing(workspace_root, "lake-days", etsy=etsy)

    answer = _review(client, batch)

    assert _listing(answer, "moth-and-moon")["blocked"] == []
    blocked = _listing(answer, "lake-days")["blocked"]
    assert [line["part"] for line in blocked] == ["title", "lead", "other"]
    assert "common-copy/gone.md" in blocked[2]["message"]
    assert all(line["where"] and line["message"] for line in blocked)


def test_a_listing_that_cannot_be_read_says_so_beside_the_ones_that_can(
    client: TestClient, workspace_root: Path, batch: Batch
) -> None:
    long = "Lake days " * 20
    edit_listing(
        workspace_root,
        "lake-days",
        etsy={"title": long, "description": {"lead": "Its lead"}, "tags": ["lake"]},
    )
    listing_file(workspace_root, "night-hike").write_text("media: [", encoding="utf-8")
    listing_file(workspace_root, "plant-person").unlink()

    answer = _review(client, batch)

    assert len(answer["listings"]) == 10
    too_long = _listing(answer, "lake-days")
    assert (too_long["title"], too_long["lead"], too_long["tags"]) == (long, "Its lead", ["lake"])
    assert [line["part"] for line in too_long["blocked"]] == ["title"]
    for name in ("night-hike", "plant-person"):
        listing = _listing(answer, name)
        assert [line["part"] for line in listing["blocked"]] == ["other"]
        assert not listing["deployable"]
    for name in ("lake-days", "night-hike", "plant-person"):
        assert (_listing(answer, name)["images"], _listing(answer, name)["setup"]) == ([], [])
    assert len(_listing(answer, "sourdough-era")["images"]) == 15


def test_one_gathering_of_the_workspace_serves_a_full_batch_and_etsy_is_never_asked(
    workspace_root: Path, fake_clients: FakeClients, monkeypatch: pytest.MonkeyPatch
) -> None:
    batch = seed_full_batch(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    deployed, *others = [row.name for row in batch.rows]
    applied(workspace, deployed, etsy_listing_id=4271093384)
    asked: list[Path] = []
    clients = replace(fake_clients.factories(), etsy_listing=asked.append)
    client = TestClient(create_app(workspace, clients=clients))
    gathered: list[Workspace] = []
    gather = WorkspaceFacts.gather
    monkeypatch.setattr(WorkspaceFacts, "gather", lambda w: gathered.append(w) or gather(w))

    answer = _review(client, batch)

    assert [len(listing["images"]) for listing in answer["listings"]] == [21] * 25
    assert _listing(answer, deployed)["on_etsy"]
    assert not any(_listing(answer, name)["on_etsy"] for name in others)
    assert len(gathered) == 1
    assert asked == []
