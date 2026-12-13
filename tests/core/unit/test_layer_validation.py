"""``check_layers``: the structural problems of a listing's layers, each a block issue on the
Images tab naming the gallery position (technical design, *Validation*; spec, *References*:
problems block deploying, P7)."""

from __future__ import annotations

from typing import Any

import pytest

from etsy_listings.core.config.layers import parse_layer_file
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import Issue, LayerFacts, check_layers

FILE = "./layers/flat-lay-01-ivory.yaml"
COPY = {"id": "inst_1", "type": "component", "component": "polaroid", "x": 1, "y": 1}


def _listing(*media: Any, fields: dict[str, Any] | None = None) -> Listing:
    return Listing.model_validate(
        {
            "garment_profile": "comfort-colors-1717",
            "colors": ["black", "ivory"],
            "brief": "",
            "prices": {"S": "349 NOK"},
            "media": ["common-media/size.png", *media],
            "fields": fields or {},
        }
    )


def _entry(entry_id: str = "flat-lay-01-ivory", layers: str | None = FILE) -> dict[str, Any]:
    colour = "ivory" if "ivory" in entry_id else "black"
    return {"id": entry_id, "template": "flat-lay-01", "colour": colour, "layers": layers}


def _facts(*layers: dict[str, Any], **more: Any) -> LayerFacts:
    found = {FILE: parse_layer_file({"layers": list(layers)})} if layers else {}
    return LayerFacts(files=more.pop("files", found), components=frozenset({"polaroid"}), **more)


def _messages(issues: list[Issue]) -> list[str]:
    assert all((i.severity, i.tab) == ("block", "images") for i in issues)
    return [issue.message for issue in issues]


def test_a_listing_with_sound_layers_has_no_issues() -> None:
    assert check_layers(_listing(_entry()), _facts(COPY)) == []


def test_a_listing_without_layers_has_no_issues() -> None:
    assert check_layers(_listing(_entry(layers=None)), LayerFacts()) == []


def test_a_missing_layer_file_names_the_image() -> None:
    facts = _facts(files={FILE: "it is missing"})

    assert _messages(check_layers(_listing(_entry()), facts)) == [
        f"Image 2: its layer file {FILE} can't be read: it is missing."
    ]


def test_a_layers_path_that_is_not_the_entrys_own_is_refused() -> None:
    listing = _listing(_entry(layers="./layers/other.yaml"))

    assert _messages(check_layers(listing, _facts())) == [
        f"Image 2: its layers must be in {FILE}, not ./layers/other.yaml."
    ]


def test_two_images_may_not_share_a_layer_file() -> None:
    listing = _listing(_entry(), _entry("flat-lay-01-black", layers=FILE))

    assert _messages(check_layers(listing, _facts(COPY))) == [
        f"Image 3: its layers must be in ./layers/flat-lay-01-black.yaml, not {FILE}.",
        "Image 3: shares its layer file with image 2; each image needs its own.",
    ]


def test_a_copy_of_a_component_that_does_not_exist_names_it() -> None:
    issues = check_layers(_listing(_entry()), _facts({**COPY, "component": "ribbon"}))

    assert _messages(issues) == ["Image 2: uses the graphic component ribbon, which doesn't exist."]


@pytest.mark.parametrize(
    "layer",
    [
        {"id": "el_1", "type": "text", "text": "Hi {var.caption}"},
        {**COPY, "values": {"caption": "{var.caption}"}},
    ],
)
def test_a_variable_outside_a_component_is_refused(layer: dict[str, Any]) -> None:
    issues = check_layers(_listing(_entry()), _facts(layer))

    assert _messages(issues) == [
        f"Image 2: layer {layer['id']} uses {{var.caption}}, which works only inside a "
        "graphic component."
    ]


def test_a_listing_field_may_not_use_a_variable() -> None:
    listing = _listing(fields={"tag": {"label": "Tag", "kind": "text", "value": "{var.x}"}})

    assert _messages(check_layers(listing, LayerFacts())) == [
        "Listing field tag uses {var.x}, which works only inside a graphic component."
    ]


def test_a_field_name_written_twice_is_refused() -> None:
    """A YAML mapping keeps the last of two equal keys, so the first would vanish unseen."""
    issues = check_layers(_listing(), LayerFacts(duplicate_fields=("tagline",)))

    assert _messages(issues) == [
        "Listing field tagline is written twice in listing.yaml; give each field its own name."
    ]
