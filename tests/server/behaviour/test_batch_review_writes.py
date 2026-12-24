"""What the seller changes while reviewing a batch: ``PUT /api/batches/{id}/rows/{row}/…``."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batch_review import CLIP, SIZE_GUIDE, seed_review_batch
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
