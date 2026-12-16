"""``layers/images.py``: each image of a listing is one of no layers, broken and why, or ready to
draw (technical design, *Render stage*, *Validation*). The worker is the fake (P6); the problems
only the core finds are ``test_layer_reference_issues.py``'s."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.layers.images import (
    BrokenLayers,
    DrawableLayers,
    LayeredImages,
    NoLayers,
)
from etsy_listings.core.layers.renderer import LayerRenderError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing, listing_file, write_sample
from tests.support.layer_doubles import FILLED, INSPECTED, answer, calls

BLACK, IVORY = "flat-lay-01-black", "flat-lay-01-ivory"
OWN = f"./layers/{IVORY}.yaml"
TEXT = b"layers:\n- {id: el_1, type: text, text: Hi}\n"
COPY = "- {{id: inst_{0}, type: component, component: {1}, x: 1, y: 1}}\n"


def _entry(entry_id: str, layers: str | None = None) -> dict[str, Any]:
    entry = {"id": entry_id, "template": "flat-lay-01", "colour": entry_id.rpartition("-")[2]}
    return entry if layers is None else {**entry, "layers": layers}


def _write(root: Path, relative: str, data: bytes) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _layers(root: Path, data: bytes = TEXT, entry: str = IVORY) -> None:
    _write(root, f"listings/{LISTING}/layers/{entry}.yaml", data)


def _copies(*components: str) -> bytes:
    copies = (COPY.format(n, component) for n, component in enumerate(components))
    return ("layers:\n" + "".join(copies)).encode()


def _images(root: Path) -> LayeredImages:
    return LayeredImages(Workspace.discover(root_override=root), LISTING)


@pytest.fixture
def root(workspace_root: Path) -> Path:
    edit_listing(workspace_root, media=[_entry(BLACK), _entry(IVORY, OWN)])
    _layers(workspace_root)
    return workspace_root


def _unlink_layers(root: Path) -> None:
    (root / "listings" / LISTING / "layers" / f"{IVORY}.yaml").unlink()


def _unparsable_component(root: Path) -> None:
    _write(root, "graphic-components/badge.yaml", b"name: [")
    _layers(root, _copies("badge"))


def _empty_component(root: Path) -> None:
    _write(root, "graphic-components/badge.yaml", b"")
    _layers(root, _copies("badge"))


UNREADABLE = f"Image 2: its layer file {OWN} can't be read: "
BROKEN: dict[str, tuple[Callable[[Path], None], list[str]]] = {
    "a missing layer file": (_unlink_layers, [f"{UNREADABLE}it is missing."]),
    "an unreadable layer file": (lambda root: _layers(root, b"layers: ["), [UNREADABLE]),
    "a path that isn't its own": (
        lambda root: edit_listing(root, media=[_entry(BLACK), _entry(IVORY, "./layers/x.yaml")]),
        [f"Image 2: its layers must be in {OWN}, not ./layers/x.yaml."],
    ),
    "another image's layer file": (
        lambda root: edit_listing(root, media=[_entry(IVORY, OWN), _entry(BLACK, OWN)]),
        [
            f"Image 2: its layers must be in ./layers/{BLACK}.yaml, not {OWN}.",
            "Image 2: shares its layer file with image 1; each image needs its own.",
        ],
    ),
    "graphic components that are gone, each named once": (
        lambda root: _layers(root, _copies("ribbon", "badge", "ribbon")),
        [
            "Image 2: uses the graphic component ribbon, which doesn't exist.",
            "Image 2: uses the graphic component badge, which doesn't exist.",
        ],
    ),
    "an empty graphic component": (
        _empty_component,
        ["Image 2: uses the graphic component badge, which doesn't exist."],
    ),
    "an unreadable graphic component": (
        _unparsable_component,
        ["Image 2: graphic component badge can't be read: "],
    ),
}


@pytest.mark.parametrize("cause", list(BROKEN))
def test_a_broken_image_says_why_and_so_does_its_listing(
    root: Path, cause: str, fake_layers: Path
) -> None:
    damage, expected = BROKEN[cause]
    damage(root)
    images = _images(root)

    found = [images.image(entry) for entry in (BLACK, IVORY)]

    (broken,) = [image for image in found if isinstance(image, BrokenLayers)]
    assert len(broken.problems) == len(expected)
    assert all(p.startswith(e) for p, e in zip(broken.problems, expected, strict=True))
    assert images.problems() == list(broken.problems)


def test_an_image_without_layers_has_none_and_one_that_is_gone_is_refused(root: Path) -> None:
    assert _images(root).image(BLACK) == NoLayers()
    with pytest.raises(EntryMissingError):
        _images(root).image("nope")


def test_sound_layers_are_drawable_and_no_problem(root: Path) -> None:
    images = _images(root)

    assert isinstance(images.image(IVORY), DrawableLayers)
    assert images.problems() == []


def test_asking_about_one_image_asks_the_worker_about_no_other(
    root: Path, fake_layers: Path
) -> None:
    edit_listing(root, media=[_entry(BLACK, f"./layers/{BLACK}.yaml"), _entry(IVORY, OWN)])
    _layers(root, entry=BLACK)

    _images(root).image(IVORY)

    assert calls(fake_layers) == ["issues"]


def test_a_field_name_written_twice_is_a_problem_of_the_listing(root: Path) -> None:
    """A YAML mapping keeps the last of two equal keys, so the first would vanish unseen."""
    field = "  tagline: {label: Tagline, kind: text, value: Hi}\n"
    with listing_file(root).open("ab") as listing:
        listing.write(f"fields:\n{field}{field}".encode())

    assert _images(root).problems() == [
        "Listing field tagline is written twice in listing.yaml; give each field its own name."
    ]


def _drawable(root: Path) -> DrawableLayers:
    image = _images(root).image(IVORY)
    assert isinstance(image, DrawableLayers), image
    return image


def test_a_drawable_image_draws_itself_over_a_picture_of_any_size(
    root: Path, tmp_path: Path
) -> None:
    base, target = tmp_path / "base.png", tmp_path / "new" / "out.png"
    Image.new("RGB", (30, 20)).save(base)

    _drawable(root).draw(base, target)

    with Image.open(target) as drawn:
        assert drawn.size == (30, 20)
        assert drawn.getpixel((3, 3)) == tuple(FILLED["fill"])


def test_a_failed_drawing_leaves_the_picture_before_it(
    root: Path, tmp_path: Path, fake_layers: Path
) -> None:
    base, target = tmp_path / "base.png", tmp_path / "out.png"
    Image.new("RGB", (30, 20)).save(base)
    target.write_bytes(b"before")
    answer(fake_layers, "render", {"ok": False, "error": "no canvas"})

    with pytest.raises(LayerRenderError, match="no canvas"):
        _drawable(root).draw(base, target)

    assert target.read_bytes() == b"before"
    assert sorted(p.name for p in tmp_path.iterdir() if p.is_file()) == ["base.png", "out.png"]


def test_what_is_drawn_changes_with_a_pictures_bytes_and_not_with_the_context(
    root: Path, fake_layers: Path
) -> None:
    needs = {"srcs": ["common-media/paw.png"], "fonts": []}
    answer(fake_layers, "issues", {**INSPECTED, "needs": needs})
    _write(root, "common-media/paw.png", b"paw-1")
    before = _drawable(root).drawn()

    edit_listing(root, brief="Another brief")
    assert _drawable(root).drawn() == before

    _write(root, "common-media/paw.png", b"paw-2")
    assert _drawable(root).drawn() != before


def test_the_workspace_files_drawn_leave_out_a_bundled_sticker(
    root: Path, fake_layers: Path
) -> None:
    needs = {"srcs": ["sticker:fluent/red_heart", "common-media/paw.png"], "fonts": []}
    answer(fake_layers, "issues", {**INSPECTED, "needs": needs})
    _write(root, "common-media/paw.png", b"paw")

    files = [path.relative_to(root).as_posix() for path in _drawable(root).files()]

    assert files == [f"listings/{LISTING}/layers/{IVORY}.yaml", "common-media/paw.png"]


def test_a_layer_draws_a_custom_design_with_its_background_removed(
    root: Path, fake_layers: Path
) -> None:
    write_sample(root, "s1", proofs={"v1": ("2026-12-01", (9, 9, 9))})
    photo = {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    edit_listing(
        root,
        kind="custom",
        custom={"brief": "A {subject}.", "questions": [photo]},
        media=[{**_entry(IVORY, OWN), "sample": {"id": "s1", "proof": "v1"}}],
    )
    proof = f"listings/{LISTING}/samples/s1/proofs/v1.png"
    answer(fake_layers, "issues", {**INSPECTED, "needs": {"srcs": [proof], "fonts": []}})

    with Image.open(_drawable(root).assets[proof]) as drawn:
        assert drawn.size == (64, 64)
        assert drawn.getpixel((0, 0)) == (0, 0, 0, 0)
        assert drawn.getpixel((32, 32)) == (9, 9, 9, 255)
