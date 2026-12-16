"""Whether a YAML document names a value, however it is written and even when it is damaged."""

from __future__ import annotations

import pytest

from etsy_listings.core.workspace.yaml_source import names_value

REF = "common-media/Rocky at the lake.png"


@pytest.mark.parametrize(
    ("source", "named"),
    [
        (b"- {src: common-media/rocky at the lake.PNG}", True),
        (b"src: common-media/Rocky at\n  the lake.png", True),
        (b"src: common-media/Rocky at the lake.png.bak", False),
        (b"common-media/Rocky at the lake.png: 1", False),
        (b"", False),
        (b"src: [common-media/Rocky at\n  the lake.png", True),
        (b'src: ["common-media/Rocky at \\\n  the lake.png"', True),
        (b"src: [common-media/paw.png", False),
        (b"\xff src: common-media/Rocky at the lake.png", True),
    ],
)
def test_finds_a_value(source: bytes, *, named: bool) -> None:
    assert names_value(source, REF) is named
