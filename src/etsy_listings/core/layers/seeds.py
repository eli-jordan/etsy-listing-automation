"""The seed graphic components, read from the editor's own ``seeds.json``."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Final

from etsy_listings.core.config.layers import GraphicComponent, component_document
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.yaml_source import yaml_bytes

POLAROID: Final = "polaroid"


def seed_components() -> dict[str, GraphicComponent]:
    """A wheel carries the file beside this module (``hatch_build.py``); a checkout has it in
    ``src/ui``."""
    packaged = Path(__file__).with_name("seeds.json")
    checkout = Path(__file__).parents[3] / "ui/src/layers/core/seeds.json"
    documents = json.loads((packaged if packaged.is_file() else checkout).read_bytes())
    return {seed["id"]: GraphicComponent.model_validate(seed) for seed in documents}


def write_seed(path: Path, seed: GraphicComponent) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, yaml_bytes(b"", component_document(seed)))
