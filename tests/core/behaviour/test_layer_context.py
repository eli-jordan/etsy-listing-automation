"""``layers/context.py``: the data an image's references read, in the core's ``Context`` shape,
with every picture a value that names its file (technical design, *Layer context*)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.layers.context import layer_context
from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample
from tests.support.marigold import marigold_template

DESIGN = "designs/take-a-hike.png"
FIELDS = {"tagline": {"label": "Tagline", "kind": "text", "value": "Long live {listing.name}"}}
PHOTO = {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
NAME = {"id": "name", "type": "text", "label": "Pet name", "fills": "name"}


def _workspace(root: Path) -> Workspace:
    return Workspace.discover(root_override=root)


def test_a_stock_image_reads_the_listing_its_colour_and_its_design(workspace_root: Path) -> None:
    edit_listing(
        workspace_root,
        etsy={
            "title": "Take a hike tee",
            "description": {"lead": "Go outside."},
            "section": "Trail",
        },
        fields=FIELDS,
    )

    with Image.open(workspace_root / "mockup-templates" / "flat-lay-01" / "blue-jean.png") as photo:
        width, height = photo.size

    found = layer_context(
        _workspace(workspace_root),
        LISTING,
        "flat-lay-01-blue-jean",
        colour_hex=lambda template, colour: f"#{template[:2]}{colour[:4]}",
    )

    listing = found["listing"]
    assert (listing["name"], listing["title"], listing["lead"], listing["section"]) == (
        LISTING,
        "Take a hike tee",
        "Go outside.",
        "Trail",
    )
    assert listing["design"] == DESIGN
    assert listing["designs"] == {"default": DESIGN}
    assert listing["raw"]["brief"].startswith("Retro 70s")
    assert found["image"] == {
        "colour": "blue-jean",
        "colourName": "Blue Jean",
        "colourHex": "#flblue",
        "tone": "dark",
        "width": width,
        "height": height,
    }
    assert found["fields"] == [{"name": "tagline", **FIELDS["tagline"]}]


def test_a_custom_image_reads_its_sample_with_photos_and_proofs_as_pictures(
    workspace_root: Path,
) -> None:
    folder = write_sample(
        workspace_root, "s1", label="Rocky", proofs={"v1": ("2026-12-01", (9, 9, 9))}
    )
    (folder / "photo.jpg").write_bytes(b"jpeg")
    record = json.loads((folder / "sample.json").read_bytes())
    record["answers"] = {"photo": "photo.jpg", "name": "Rocky"}
    (folder / "sample.json").write_bytes(json.dumps(record).encode())
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A {subject} called {name}.", "questions": [PHOTO, NAME]},
        media=[
            {
                "id": "fl-ivory",
                "template": "flat-lay-01",
                "colour": "ivory",
                "sample": {"id": "s1", "proof": "v1"},
            }
        ],
    )

    found = layer_context(_workspace(workspace_root), LISTING, "fl-ivory")

    samples = f"listings/{LISTING}/samples/s1"
    assert found["image"]["sample"] == {"id": "s1", "proof": "v1"}
    assert found["listing"]["questions"] == [
        {"id": "photo", "fills": "subject", "label": "Your pet's photo", "type": "photo"},
        {"id": "name", "fills": "name", "label": "Pet name", "type": "text"},
    ]
    assert found["listing"]["samples"] == [
        {
            "id": "s1",
            "label": "Rocky",
            "answers": {"photo": f"{samples}/photo.jpg", "name": "Rocky"},
            "proofs": {"v1": f"{samples}/proofs/v1.png"},
            "proof": f"{samples}/proofs/v1.png",
        }
    ]
    assert "colourHex" not in found["image"]


@pytest.mark.parametrize(
    ("image", "shown"),
    [("own", "v1"), ("plain", "v3"), ("other", "v3")],
    ids=["the image printing it", "an image without a sample", "an image of another sample"],
)
def test_a_sample_shows_the_proof_the_listing_uses(
    workspace_root: Path, image: str, shown: str
) -> None:
    made = {"v1": "2026-12-01", "v2": "2026-12-03", "v3": "2026-12-02"}
    for sample in ("s1", "s2", "s3"):
        proofs = {proof: (at, (9, 9, 9)) for proof, at in made.items()}
        write_sample(workspace_root, sample, proofs=proofs)
    printed = [("plain", None), ("other", "s2/v1"), ("gone", "s1/v9"), ("first", "s1/v3")]
    media = [
        {
            "id": entry,
            "template": "flat-lay-01",
            "colour": "ivory",
            **(
                {"sample": dict(zip(("id", "proof"), choice.split("/"), strict=True))}
                if choice
                else {}
            ),
        }
        for entry, choice in [*printed, ("own", "s1/v1")]
    ]
    edit_listing(workspace_root, kind="custom", custom={"brief": "A pet."}, media=media)

    found = layer_context(_workspace(workspace_root), LISTING, image)["listing"]["samples"]

    proofs = {sample["id"]: Path(sample["proof"]).stem for sample in found}
    assert proofs == {"s1": shown, "s2": "v1", "s3": "v2"}


def test_an_unknown_entry_is_refused(workspace_root: Path) -> None:
    with pytest.raises(EntryMissingError):
        layer_context(_workspace(workspace_root), LISTING, "nope")


def test_a_colour_without_its_photo_has_no_size_even_beside_a_stray_scene(
    workspace_root: Path,
) -> None:
    folder = workspace_root / "mockup-templates" / "flat-lay-01"
    (folder / "blue-jean.png").unlink()
    Image.new("RGB", (11, 7), "white").save(folder / "scene.png")

    found = layer_context(_workspace(workspace_root), LISTING, "flat-lay-01-blue-jean")

    assert "width" not in found["image"]


def test_a_fixed_scene_template_reads_its_scene_whatever_the_entrys_colour(
    workspace_root: Path,
) -> None:
    marigold_template(workspace_root, name="shirt")
    folder = workspace_root / "mockup-templates" / "shirt"
    Image.new("RGB", (11, 7), "white").save(folder / "black.png")
    edit_listing(
        workspace_root, media=[{"id": "shirt-black", "template": "shirt", "colour": "black"}]
    )

    found = layer_context(_workspace(workspace_root), LISTING, "shirt-black")

    assert (found["image"]["width"], found["image"]["height"]) == (64, 64)
