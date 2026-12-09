"""``core/application/style_references.py``: what a custom listing takes as its style reference."""

from __future__ import annotations

from io import BytesIO

import pytest
from PIL import Image

from etsy_listings.core.application.style_references import save_style_reference
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.workspace import Workspace


def _gif() -> bytes:
    out = BytesIO()
    Image.new("RGB", (4, 4), "red").save(out, format="GIF")
    return out.getvalue()


@pytest.mark.parametrize(
    ("payload", "refusal"),
    [
        (b"not an image", "not a readable image"),
        (_gif(), "must be a PNG or JPEG, and this is a GIF image"),
    ],
)
def test_only_a_png_or_jpeg_is_saved(ws: Workspace, payload: bytes, refusal: str) -> None:
    with pytest.raises(RefusedError, match=refusal):
        save_style_reference(ws, "take-a-hike", payload)

    assert not any(ws.listing_dir("take-a-hike").glob("style-reference.*"))
