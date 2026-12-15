"""``layers/context.py``: the data an image's references read, in the core's ``Context`` shape,
with every picture an asset id that names its file (technical design, *Layer context*)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.layers.context import layer_context
from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.layers.renderer import shared_renderer
from etsy_listings.core.layers.scenes import EntryPreparer
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, write_sample
from tests.support.layer_doubles import INSPECTED, answer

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

    found = layer_context(
        _workspace(workspace_root),
        LISTING,
        "flat-lay-01-blue-jean",
        colour_hex=lambda template, colour: f"#{template[:2]}{colour[:4]}",
    )

    listing = found.context["listing"]
    assert (listing["name"], listing["title"], listing["lead"], listing["section"]) == (
        LISTING,
        "Take a hike tee",
        "Go outside.",
        "Trail",
    )
    assert listing["design"] == DESIGN
    assert listing["designs"] == {"default": DESIGN}
    assert listing["raw"]["brief"].startswith("Retro 70s")
    assert found.context["image"] == {
        "colour": "blue-jean",
        "colourName": "Blue Jean",
        "colourHex": "#flblue",
        "tone": "dark",
    }
    assert found.context["fields"] == [{"name": "tagline", **FIELDS["tagline"]}]
    assert found.assets == {DESIGN: workspace_root / DESIGN}


def test_a_custom_image_reads_its_sample_with_photos_and_proofs_as_assets(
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
    assert found.context["image"]["sample"] == {"id": "s1", "proof": "v1"}
    assert found.context["listing"]["questions"] == [
        {"id": "photo", "fills": "subject", "label": "Your pet's photo", "type": "photo"},
        {"id": "name", "fills": "name", "label": "Pet name", "type": "text"},
    ]
    assert found.context["listing"]["samples"] == [
        {
            "id": "s1",
            "label": "Rocky",
            "answers": {"photo": f"{samples}/photo.jpg", "name": "Rocky"},
            "proofs": {"v1": f"{samples}/proofs/v1.png"},
        }
    ]
    assert found.assets[f"{samples}/photo.jpg"] == folder / "photo.jpg"
    assert found.assets[f"{samples}/proofs/v1.png"] == folder / "proofs" / "v1.png"
    assert "colourHex" not in found.context["image"]


def test_a_layer_draws_a_custom_design_with_its_background_removed(
    workspace_root: Path, fake_layers: Path
) -> None:
    write_sample(workspace_root, "s1", proofs={"v1": ("2026-12-01", (9, 9, 9))})
    entry = TemplateMediaEntry.model_validate(
        {
            "id": "fl-ivory",
            "template": "flat-lay-01",
            "colour": "ivory",
            "sample": {"id": "s1", "proof": "v1"},
            "layers": "./layers/fl-ivory.yaml",
        }
    )
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A {subject}.", "questions": [PHOTO]},
        media=[entry.model_dump(mode="json")],
    )
    workspace = _workspace(workspace_root)
    layers = workspace.layer_file(LISTING, entry.id)
    layers.parent.mkdir()
    layers.write_bytes(b"layers:\n- {id: el_1, type: image, src: '{listing.design}'}\n")
    proof = f"listings/{LISTING}/samples/s1/proofs/v1.png"
    answer(fake_layers, "issues", {**INSPECTED, "needs": {"srcs": [proof], "fonts": []}})

    prepared = EntryPreparer(workspace, LISTING, shared_renderer())(1, entry)

    assert prepared is not None
    with Image.open(prepared.assets[proof]) as drawn:
        assert drawn.size == (64, 64)
        assert drawn.getpixel((0, 0)) == (0, 0, 0, 0)
        assert drawn.getpixel((32, 32)) == (9, 9, 9, 255)


def test_an_unknown_entry_is_refused(workspace_root: Path) -> None:
    with pytest.raises(EntryMissingError):
        layer_context(_workspace(workspace_root), LISTING, "nope")
