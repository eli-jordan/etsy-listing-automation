"""The layer schema is available as installed Python package data."""

import json
from importlib.resources import files

from etsy_listings.core import layers


def test_layer_schema_is_packaged_with_kinds_defaults_and_reference_roots() -> None:
    schema = json.loads(files(layers).joinpath("layers-schema.json").read_bytes())

    assert schema["reference_roots"] == ["listing", "var"]
    assert set(schema["elements"]) == {"text", "image", "shape", "art"}
    assert schema["elements"]["text"]["opacity"] == {
        "kind": "number",
        "default": 1,
        "factor": 100,
    }
    assert schema["kind_defaults"]["font"] == "Montserrat"
