"""``config/layers.py``: an image's layer file and a graphic component, as YAML documents.

The attribute keys, kinds and defaults come from the shared ``layers-schema.json``
(technical design, *File formats*), so these tests use attributes the core defines.
"""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import ValidationError

from etsy_listings.core.config.layers import (
    component_document,
    layer_file_document,
    new_component_id,
    parse_component,
    parse_layer_file,
)

COPY = {
    "id": "inst_1",
    "type": "component",
    "component": "polaroid",
    "x": 1650,
    "y": 1560,
    "rotation": -6,
    "values": {"caption": "Rocky's real face"},
}
TEXT = {
    "id": "el_2",
    "type": "text",
    "text": "{listing.field.gift_line}",
    "x": 1024,
    "y": 180,
    "fontFamily": "Caveat",
    "fontSize": 96,
    "groupId": "g_1",
}


class TestLayerFile:
    def test_a_written_file_reads_back_as_it_was(self) -> None:
        document = {"layers": [COPY, TEXT]}

        assert layer_file_document(parse_layer_file(document)) == document

    def test_attributes_equal_to_their_defaults_are_left_out_when_written(self) -> None:
        """``opacity: 1`` and a copy's ``scale: 1`` are the schema's defaults."""
        text = {**TEXT, "opacity": 1, "visible": True, "fontWeight": 400}
        copy = {**COPY, "scale": 1, "visible": True, "values": {}}

        written = layer_file_document(parse_layer_file({"layers": [copy, text]}))

        assert written == {"layers": [{k: v for k, v in COPY.items() if k != "values"}, TEXT]}

    def test_only_a_locked_layer_says_whether_it_is(self) -> None:
        held = {"layers": [{**COPY, "locked": True}, {**TEXT, "locked": True}]}
        free = {"layers": [{**COPY, "locked": False}, {**TEXT, "locked": False}]}

        assert layer_file_document(parse_layer_file(held)) == held
        assert layer_file_document(parse_layer_file(free)) == {"layers": [COPY, TEXT]}

    def test_an_empty_document_has_no_layers(self) -> None:
        assert parse_layer_file(None).layers == []

    @pytest.mark.parametrize(
        ("layer", "says"),
        [
            ({"id": "a", "type": "text", "colour": "#fff"}, "colour"),
            ({"id": "a", "type": "text", "fontSize": "big"}, "fontSize"),
            ({"id": "a", "type": "shape", "shape": "hexagon"}, "shape"),
            ({"id": "a", "type": "text", "visible": "yes"}, "visible"),
            ({"id": "a", "type": "image", "width": "{var.w} px"}, "width"),
            ({"id": "a", "type": "sparkle"}, "type"),
        ],
    )
    def test_an_attribute_the_schema_does_not_allow_is_refused(
        self, layer: dict[str, Any], says: str
    ) -> None:
        with pytest.raises(ValidationError, match=says):
            parse_layer_file({"layers": [layer]})

    def test_a_setting_may_hold_one_reference_of_any_kind(self) -> None:
        layer = {
            "id": "a",
            "type": "image",
            "src": "{listing.sample.first_image}",
            "width": "{var.w}",
        }

        assert parse_layer_file({"layers": [layer]}).layers[0].model_extra == {
            "src": "{listing.sample.first_image}",
            "width": "{var.w}",
        }

    def test_two_layers_with_one_id_are_refused(self) -> None:
        with pytest.raises(ValidationError, match="inst_1"):
            parse_layer_file({"layers": [COPY, COPY]})


ROUND_BADGE = {
    "name": "Round badge",
    "size": [520, 520],
    "variables": {
        "top": {"label": "Top line", "kind": "text", "default": "Made for"},
        "show_icon": {"label": "Show icon", "kind": "visible", "default": True},
    },
    "elements": [
        {"id": "disc", "type": "shape", "shape": "ellipse", "x": 260, "y": 260, "fill": "{var.c}"},
        {"id": "top", "type": "text", "text": "{var.top}", "visible": "{var.show_icon}"},
    ],
}


class TestComponent:
    def test_variables_are_an_ordered_mapping_on_disk_and_a_list_in_the_model(self) -> None:
        component = parse_component("round-badge", ROUND_BADGE)

        assert component.id == "round-badge"
        assert [(v.name, v.kind) for v in component.variables] == [
            ("top", "text"),
            ("show_icon", "visible"),
        ]
        assert component_document(component) == ROUND_BADGE

    @pytest.mark.parametrize("size", [[49, 300], [300, 2049]])
    def test_a_size_outside_50_to_2048_is_refused(self, size: list[int]) -> None:
        with pytest.raises(ValidationError, match="size"):
            parse_component("x", {**ROUND_BADGE, "size": size})

    def test_a_component_holds_no_copies_of_components(self) -> None:
        with pytest.raises(ValidationError):
            parse_component("x", {**ROUND_BADGE, "elements": [COPY]})

    def test_ids_are_slugs_of_the_name_made_unique(self) -> None:
        assert new_component_id([], "Round badge") == "round-badge"
        assert new_component_id(["round-badge"], "Round Badge") == "round-badge-2"
        assert new_component_id([], "!!!") == "component"
