"""What the seller changes while reviewing a batch: ``PUT /api/batches/{id}/rows/{row}/…``."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batch_review import (
    CLIP,
    DESCRIPTION,
    SIZE_GUIDE,
    SIZES,
    STANDARD_PLAN,
    seed_review_batch,
)
from tests.support.builders import edit_listing, listing_file

LISTING, APPROVED = "lake-days", "moth-and-moon"
FOLDED, CAFE = "folded-with-hat-ivory", "woman-at-a-cafe"


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    return seed_review_batch(workspace_root)


@pytest.fixture
def workspace(workspace_root: Path, batch: Batch) -> Workspace:
    """Opened after ``batch`` has rewritten its settings, which a workspace reads once."""
    return Workspace.discover(root_override=workspace_root)


class Reviewer:
    """The review page: what it reads, and what it writes on one listing."""

    def __init__(self, client: TestClient, batch: Batch) -> None:
        self.client = client
        self.url = f"/api/batches/{batch.id}"
        self._rows = {row.name: row.id for row in batch.rows}

    def put(self, name: str, what: str, body: dict[str, Any]) -> Any:
        return self.client.put(f"{self.url}/rows/{self._rows[name]}/{what}", json=body)

    def write(self, name: str, what: str, body: dict[str, Any]) -> dict[str, Any]:
        response = self.put(name, what, body)
        assert response.status_code == 200, response.text
        answer: dict[str, Any] = response.json()
        return answer

    def flag(self, name: str, image: str, *, flagged: bool = True) -> dict[str, Any]:
        return self.write(name, "flags", {"image": image, "flagged": flagged})

    def listing(self, name: str) -> dict[str, Any]:
        """As a new read of the whole batch has it."""
        listings = self.client.get(f"{self.url}/review").json()["listings"]
        found: dict[str, Any] = next(x for x in listings if x["row"] == self._rows[name])
        return found

    def on_batch_page(self, name: str) -> dict[str, Any]:
        rows = self.client.get(self.url).json()["rows"]
        found: dict[str, Any] = next(row for row in rows if row["id"] == self._rows[name])
        return found

    def edit(self, name: str, patch: dict[str, Any]) -> None:
        """In the editor."""
        response = self.client.patch(f"/api/listings/{name}", json=patch)
        assert response.status_code == 200, response.text
        assert not response.json()["field_errors"]


@pytest.fixture
def review(client: TestClient, batch: Batch) -> Reviewer:
    return Reviewer(client, batch)


# ---------------------------------------------------------------- flags


def test_a_flag_goes_on_and_off_and_takes_the_approval_away(review: Reviewer) -> None:
    assert review.listing(APPROVED)["reviewed"]

    answer = review.flag(APPROVED, CAFE)

    assert answer["flags"] == [{"image": CAFE, "changed": False}]
    assert not answer["reviewed"]
    assert answer == review.listing(APPROVED)
    on_batch_page = review.on_batch_page(APPROVED)
    assert on_batch_page["flagged"]
    assert not {"flags", "setup"} & on_batch_page.keys()

    answer = review.flag(APPROVED, CAFE, flagged=False)

    assert (answer["flags"], answer["reviewed"]) == ([], False)
    assert not review.on_batch_page(APPROVED)["flagged"]


def test_marking_a_flagged_listing_reviewed_takes_its_flags_off(review: Reviewer) -> None:
    review.flag(LISTING, CAFE)
    review.flag(LISTING, CLIP)

    review.write(LISTING, "reviewed", {"reviewed": True})

    listing = review.listing(LISTING)
    assert (listing["reviewed"], listing["flags"]) == (True, [])


def _moved(review: Reviewer, _root: Path) -> None:
    corners = [(10, 10), (40, 10), (40, 46), (10, 46)]
    box = {"bounding_box": [{"x": x, "y": y} for x, y in corners]}
    review.edit(LISTING, {"template_positions": {"folded-with-hat": box}})


def _drawn_on(review: Reviewer, _root: Path) -> None:
    layer = {"id": "el_1", "type": "text", "text": "New"}
    url = f"/api/listings/{LISTING}/layers/{FOLDED}"
    saved = review.client.put(url, json={"layers": [layer], "version": "absent"})
    assert saved.status_code == 200, saved.text


def _given_another_design(_review: Reviewer, root: Path) -> None:
    Image.new("RGBA", (90, 108), (1, 2, 3, 255)).save(root / "designs" / f"{LISTING}.png")


@pytest.mark.parametrize("change", [_moved, _drawn_on, _given_another_design])
def test_a_flagged_image_reads_changed_once_its_picture_is_another(
    review: Reviewer, workspace_root: Path, change: Callable[[Reviewer, Path], None]
) -> None:
    review.flag(LISTING, FOLDED)

    change(review, workspace_root)

    assert review.listing(LISTING)["flags"] == [{"image": FOLDED, "changed": True}]
    assert not review.on_batch_page(LISTING)["flagged"]
    assert review.flag(LISTING, FOLDED)["flags"] == [{"image": FOLDED, "changed": False}]


def test_a_flagged_video_reads_changed_once_its_file_is_another(
    review: Reviewer, workspace_root: Path
) -> None:
    clip = workspace_root / "listings" / LISTING / "clip.mp4"
    review.flag(LISTING, CLIP)
    assert review.listing(LISTING)["flags"] == [{"image": CLIP, "changed": False}]

    clip.write_bytes(clip.read_bytes() + b"\0")

    assert review.listing(LISTING)["flags"] == [{"image": CLIP, "changed": True}]


def test_a_flag_stays_through_a_new_order_an_edit_elsewhere_and_a_new_name(
    review: Reviewer, workspace: Workspace
) -> None:
    review.flag(LISTING, CAFE)
    review.flag(LISTING, CLIP)
    first, clip, *rest = workspace.load_listing(LISTING).model_dump(mode="json")["media"]

    review.edit(LISTING, {"media": [first, clip, *reversed(rest)]})
    _moved(review, workspace.root)
    renamed = review.client.post(f"/api/listings/{LISTING}/rename", json={"new_name": "lake-life"})
    assert renamed.status_code == 200, renamed.text

    listing = review.listing(LISTING)
    assert listing["name"] == "lake-life"
    assert listing["flags"] == [{"image": i, "changed": False} for i in (CAFE, CLIP)]


def test_a_flag_goes_with_its_image_and_does_not_come_back_with_it(
    review: Reviewer, workspace: Workspace
) -> None:
    review.flag(LISTING, CAFE)
    review.flag(LISTING, FOLDED)
    media = workspace.load_listing(LISTING).model_dump(mode="json")["media"]
    without = [m for m in media if not (isinstance(m, dict) and m["id"] == CAFE)]

    review.edit(LISTING, {"media": without})
    assert [flag["image"] for flag in review.listing(LISTING)["flags"]] == [FOLDED]

    review.edit(LISTING, {"media": media})
    assert [flag["image"] for flag in review.listing(LISTING)["flags"]] == [FOLDED]


def test_a_flag_on_an_image_taken_out_by_hand_holds_nothing_back(
    review: Reviewer, workspace_root: Path
) -> None:
    review.flag(LISTING, CAFE)

    edit_listing(workspace_root, LISTING, media=[{"template": "folded-with-hat", "colour": "yam"}])

    assert review.listing(LISTING)["flags"] == []
    assert not review.on_batch_page(LISTING)["flagged"]


def test_only_an_image_of_the_listings_own_can_be_flagged(
    review: Reviewer, workspace: Workspace, batch: Batch
) -> None:
    shared = review.put(LISTING, "flags", {"image": SIZE_GUIDE, "flagged": True})
    unknown = review.put(LISTING, "flags", {"image": "gone", "flagged": True})

    assert (shared.status_code, unknown.status_code) == (409, 404)
    assert "Every listing" in shared.json()["detail"]
    assert unknown.json()["detail"] == "That image isn't in the gallery any more"
    assert review.flag(LISTING, "gone", flagged=False)["flags"] == []

    batch.rows[4].ai = "running"
    BatchStore(workspace).save(batch)
    drafting = review.put(batch.rows[4].name, "flags", {"image": CAFE, "flagged": True})
    assert drafting.status_code == 409
    nobody = f"{review.url}/rows/nobody/flags"
    body = {"image": CAFE, "flagged": True}
    assert review.client.put(nobody, json=body).status_code == 404


def test_a_listing_that_cannot_be_read_takes_no_flag_and_shows_none(
    review: Reviewer, workspace_root: Path
) -> None:
    review.flag(LISTING, CAFE)
    listing_file(workspace_root, LISTING).write_text("media: [", encoding="utf-8")

    refused = review.put(LISTING, "flags", {"image": FOLDED, "flagged": True})

    assert refused.status_code == 422
    assert "not valid YAML" in refused.json()["field_errors"]["__root__"]
    assert review.listing(LISTING)["flags"] == []
    assert not review.on_batch_page(LISTING)["flagged"]


# ---------------------------------------------------------------- setup

SOURDOUGH = "sourdough-era"
"""The listing whose prices aren't the batch's."""


def _part(listing: dict[str, Any], part: str) -> dict[str, Any]:
    found: dict[str, Any] = next(line for line in listing["setup"] if line["part"] == part)
    return found


def _answer(review: Reviewer, name: str, part: str, choice: str) -> dict[str, Any]:
    return _part(review.write(name, "setup", {"part": part, "choice": choice}), part)


def _document(root: Path, name: str) -> dict[str, Any]:
    document: dict[str, Any] = yaml.safe_load(listing_file(root, name).read_text("utf-8"))
    return document


OWN_PRICES = {
    "pricing_plan": None,
    "prices": dict.fromkeys(SIZES, "31.50 USD"),
    "price_overrides": {"yam": {"S": "33 USD"}},
}
BATCH_PRICES = {"pricing_plan": STANDARD_PLAN, "prices": {}, "price_overrides": {}}


def _etsy(description: dict[str, Any]) -> dict[str, Any]:
    return {"title": "A tee", "tags": ["tee"], "description": {"lead": "Hi", **description}}


@pytest.mark.parametrize(
    ("part", "own", "batchs"),
    [
        ("pricing", OWN_PRICES, BATCH_PRICES),
        ("description", {"text": "Own"}, {"text": None, "ref": DESCRIPTION}),
        ("description", {}, {"text": None, "ref": DESCRIPTION}),
    ],
    ids=["own prices", "own text", "lead only"],
)
def test_using_the_batchs_writes_its_values_and_asking_again_puts_the_listings_back(
    review: Reviewer, workspace_root: Path, part: str, own: dict[str, Any], batchs: dict[str, Any]
) -> None:
    fields = own if part == "pricing" else {"etsy": _etsy(own)}
    written = batchs if part == "pricing" else {"etsy": _etsy(batchs)}
    edit_listing(workspace_root, LISTING, **fields)
    before = _document(workspace_root, LISTING)
    assert _part(review.listing(LISTING), part)["state"] == "open"

    assert _answer(review, LISTING, part, "batch")["state"] == "same"

    assert _document(workspace_root, LISTING) == {**before, **written}

    # Pressed again, it still knows what the listing had.
    for choice in ("batch", "listing"):
        assert _answer(review, LISTING, part, choice)["state"] == "same"
    assert _answer(review, LISTING, part, "ask")["state"] == "open"
    assert _document(workspace_root, LISTING) == before


def test_keeping_a_part_leaves_the_file_alone_until_that_part_changes(
    review: Reviewer, workspace_root: Path
) -> None:
    file = listing_file(workspace_root, SOURDOUGH)
    before = file.read_bytes()

    kept = _answer(review, SOURDOUGH, "pricing", "listing")

    assert (kept["name"], kept["state"]) == ("Launch sale", "kept")
    assert file.read_bytes() == before

    review.edit(SOURDOUGH, {"brief": "Another brief", "prices": {}})
    assert _part(review.listing(SOURDOUGH), "pricing")["state"] == "kept"

    review.edit(SOURDOUGH, {"prices": {"S": "18.99 USD"}})
    assert _part(review.listing(SOURDOUGH), "pricing")["state"] == "open"


def test_a_kept_part_is_asked_about_again_on_request(
    review: Reviewer, workspace_root: Path
) -> None:
    file = listing_file(workspace_root, SOURDOUGH)
    before = file.read_bytes()
    _answer(review, SOURDOUGH, "pricing", "listing")

    assert _answer(review, SOURDOUGH, "pricing", "ask")["state"] == "open"
    assert file.read_bytes() == before


def test_asking_again_leaves_prices_alone_that_changed_after_the_batchs_were_used(
    review: Reviewer, workspace_root: Path
) -> None:
    _answer(review, SOURDOUGH, "pricing", "batch")
    review.edit(SOURDOUGH, {"prices": {"S": "18.99 USD"}})

    asked = _answer(review, SOURDOUGH, "pricing", "ask")

    assert asked["state"] == "open"
    document = _document(workspace_root, SOURDOUGH)
    assert (document["pricing_plan"], document["prices"]) == (STANDARD_PLAN, {"S": "18.99 USD"})


def test_another_garment_can_be_kept_but_not_swapped_and_neither_can_its_prices(
    review: Reviewer, workspace_root: Path
) -> None:
    edit_listing(workspace_root, SOURDOUGH, garment_profile="another")
    before = listing_file(workspace_root, SOURDOUGH).read_bytes()

    for part in ("garment", "pricing"):
        refused = review.put(SOURDOUGH, "setup", {"part": part, "choice": "batch"})
        assert refused.status_code == 409
        assert "garment" in refused.json()["detail"]
    assert _answer(review, SOURDOUGH, "garment", "listing")["state"] == "kept"
    assert _answer(review, SOURDOUGH, "pricing", "listing")["state"] == "kept"
    assert listing_file(workspace_root, SOURDOUGH).read_bytes() == before


def test_a_part_the_listing_cannot_have_is_not_kept(review: Reviewer, workspace_root: Path) -> None:
    edit_listing(workspace_root, SOURDOUGH, prices="cheap")

    refused = review.put(SOURDOUGH, "setup", {"part": "pricing", "choice": "listing"})

    assert refused.status_code == 422
    assert list(refused.json()["field_errors"]) == ["prices"]


def test_a_swap_the_listing_refuses_is_neither_written_nor_remembered(
    review: Reviewer, workspace: Workspace, batch: Batch
) -> None:
    """The batch prices a colour this listing doesn't sell."""
    batch.template["price_overrides"] = {"white": {"S": "20 USD"}}
    BatchStore(workspace).save(batch)
    document = _document(workspace.root, SOURDOUGH)
    colours = [colour for colour in document["colors"] if colour != "white"]
    media = [
        m for m in document["media"] if not (isinstance(m, dict) and m.get("colour") == "white")
    ]
    edit_listing(workspace.root, SOURDOUGH, colors=colours, media=media)
    before = listing_file(workspace.root, SOURDOUGH).read_bytes()

    refused = review.put(SOURDOUGH, "setup", {"part": "pricing", "choice": "batch"})

    assert refused.status_code == 422
    assert "'white', which is not in colors" in refused.json()["field_errors"]["__root__"]
    assert listing_file(workspace.root, SOURDOUGH).read_bytes() == before
    saved = BatchStore(workspace).load(batch.id)
    assert saved is not None
    assert not any(row.setup for row in saved.rows)


# ---------------------------------------------------------------- words


def test_each_of_the_words_is_written_by_itself_and_the_description_stays(
    review: Reviewer, workspace_root: Path
) -> None:
    before = _document(workspace_root, APPROVED)

    review.write(APPROVED, "words", {"title": "A new title"})
    review.write(APPROVED, "words", {"lead": "A new lead"})
    answer = review.write(APPROVED, "words", {"tags": ["one", "two"]})

    assert (answer["title"], answer["lead"], answer["tags"]) == (
        "A new title",
        "A new lead",
        ["one", "two"],
    )
    assert answer["reviewed"]
    etsy = {
        **before["etsy"],
        "title": "A new title",
        "tags": ["one", "two"],
        "description": {"lead": "A new lead", "ref": DESCRIPTION},
    }
    assert _document(workspace_root, APPROVED) == {**before, "etsy": etsy}


def test_a_new_lead_leaves_a_listings_own_text_as_it_was(
    review: Reviewer, workspace_root: Path
) -> None:
    edit_listing(workspace_root, LISTING, etsy=_etsy({"text": "Its own text"}))

    review.write(LISTING, "words", {"lead": "A new lead"})

    description = _document(workspace_root, LISTING)["etsy"]["description"]
    assert description == {"lead": "A new lead", "text": "Its own text"}


@pytest.mark.parametrize(
    ("words", "reason"),
    [
        ({"title": "x" * 141}, "141 characters, over Etsy's 140-character limit"),
        ({"tags": ["x" * 21]}, "21 characters, over Etsy's 20-character-per-tag limit"),
        ({"tags": [f"tag {n}" for n in range(14)]}, "14 tags, over Etsy's 13-tag limit"),
    ],
)
def test_words_etsy_would_not_take_are_refused_as_the_editor_refuses_them(
    review: Reviewer, workspace_root: Path, words: dict[str, Any], reason: str
) -> None:
    before = listing_file(workspace_root, LISTING).read_bytes()

    refused = review.put(LISTING, "words", words)

    assert refused.status_code == 422
    in_editor = review.client.patch(f"/api/listings/{LISTING}", json={"etsy": words}).json()
    assert refused.json()["field_errors"] == in_editor["field_errors"]
    assert reason in refused.json()["field_errors"]["etsy"]
    assert listing_file(workspace_root, LISTING).read_bytes() == before


def test_a_title_already_too_long_in_the_file_can_be_mended(
    review: Reviewer, workspace_root: Path
) -> None:
    long = {**_document(workspace_root, LISTING)["etsy"], "title": "x" * 160}
    edit_listing(workspace_root, LISTING, etsy=long)
    assert [line["part"] for line in review.listing(LISTING)["blocked"]] == ["title"]

    still = review.put(LISTING, "words", {"lead": "Another lead"})
    assert (still.status_code, list(still.json()["field_errors"])) == (422, ["etsy"])

    mended = review.write(LISTING, "words", {"title": "A title that fits"})

    assert (mended["title"], mended["blocked"]) == ("A title that fits", [])
    assert mended["images"]
    assert _document(workspace_root, LISTING)["etsy"] == {**long, "title": "A title that fits"}


def test_words_written_at_the_same_time_all_land_with_a_rename_between_them(
    review: Reviewer,
) -> None:
    writes: list[Callable[[], Any]] = [
        lambda: review.write(LISTING, "words", {"title": "Title"}),
        lambda: review.write(LISTING, "words", {"lead": "Lead"}),
        lambda: review.client.post(f"/api/listings/{LISTING}/rename", json={"new_name": "lake"}),
        lambda: review.write(LISTING, "words", {"tags": ["tag"]}),
        lambda: review.flag(LISTING, CAFE),
        lambda: review.write(SOURDOUGH, "setup", {"part": "pricing", "choice": "batch"}),
        lambda: review.flag(SOURDOUGH, CAFE),
    ]

    with ThreadPoolExecutor(max_workers=len(writes)) as pool:
        for write in [pool.submit(write) for write in writes]:
            write.result(timeout=60)

    lake, sourdough = review.listing(LISTING), review.listing(SOURDOUGH)
    assert (lake["name"], lake["title"], lake["lead"], lake["tags"]) == (
        "lake",
        "Title",
        "Lead",
        ["tag"],
    )
    assert _part(sourdough, "pricing")["state"] == "same"
    flag = [{"image": CAFE, "changed": False}]
    assert (lake["flags"], sourdough["flags"]) == (flag, flag)
