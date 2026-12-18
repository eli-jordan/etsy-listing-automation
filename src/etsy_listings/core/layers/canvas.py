"""The blank picture a canvas image's layers are drawn over: its size, opaque white.

The same bytes every time, so a canvas's render and preview change only with its layers. The
render stage reads it as a file under ``.cache/canvases/``; previews take the bytes.
"""

from __future__ import annotations

from functools import cache
from io import BytesIO
from pathlib import Path

from PIL import Image

from etsy_listings.core.config.media import CANVAS_BACKGROUND, CANVAS_SIZES, CanvasShape
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace


def canvas_identity(shape: CanvasShape) -> str:
    """What stands for the blank picture in every hash of a canvas image."""
    width, height = CANVAS_SIZES[shape]
    red, green, blue = CANVAS_BACKGROUND
    return f"canvas:{width}x{height}:#{red:02x}{green:02x}{blue:02x}"


@cache
def blank_png(shape: CanvasShape) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", CANVAS_SIZES[shape], CANVAS_BACKGROUND).save(buffer, "PNG")
    return buffer.getvalue()


def blank_file(workspace: Workspace, shape: CanvasShape) -> Path:
    """The blank picture as a file, written the first time it is asked for."""
    path = workspace.cache("canvases") / f"{shape}.png"
    if not path.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        write_bytes_atomic(path, blank_png(shape))
    return path
