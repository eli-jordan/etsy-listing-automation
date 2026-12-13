"""Synthetic layer scenes for the renderer goldens and the parity test (plan, PR 2): every
element type, a component copy, curved text and a sticker, with the test font and sticker from
``tests/fixtures/layers`` and pictures drawn here with Pillow."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from etsy_listings.core.layers.renderer import FontFile, LayerScene, RenderJob

FIXTURES = Path(__file__).parents[1] / "fixtures" / "layers"
FONT = "Pacifico"
SIZE = (512, 512)
STICKER = "sticker:test/smiley"
PHOTO = "common-media/photo.png"


def _element(**props: Any) -> dict[str, Any]:
    return {"rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1, "visible": True, **props}


def _text(**props: Any) -> dict[str, Any]:
    return _element(
        **{"type": "text", "fontFamily": FONT, "fontSize": 40, "fill": "#1d1a16", **props}
    )


def _shape(shape: str, **props: Any) -> dict[str, Any]:
    return _element(**{"type": "shape", "shape": shape, "width": 90, "height": 70, **props})


BADGE = {
    "id": "badge",
    "name": "Badge",
    "size": [240, 240],
    "variables": [
        {"name": "label", "label": "Label", "kind": "text", "default": "Hello"},
        {"name": "colour", "label": "Colour", "kind": "colour", "default": "#3a7bd5"},
        {"name": "icon", "label": "Icon", "kind": "image", "default": STICKER},
    ],
    "elements": [
        _shape("ellipse", id="disc", x=120, y=120, width=230, height=230, fill="{var.colour}"),
        _element(type="art", id="icon", src="{var.icon}", x=120, y=95, width=110, height=110),
        _text(id="label", text="{var.label}", x=120, y=190, width=200, fontSize=34, fill="#ffffff"),
    ],
}

SCENES: dict[str, list[dict[str, Any]]] = {
    "elements": [
        _shape("rect", id="rect", x=80, y=70, fill="#e4572e", cornerRadius=12, shadow=0.5),
        _shape(
            "ellipse", id="ellipse", x=200, y=70, fill="#17bebb", stroke="#0b3954", strokeWidth=6
        ),
        _shape("triangle", id="triangle", x=320, y=70, fill="#ffc914"),
        _shape("star", id="star", x=440, y=70, fill="#76b041", rotation=12),
        _shape("line", id="line", x=256, y=150, width=400, stroke="#2e282a", strokeWidth=8),
        _element(
            type="image",
            id="photo",
            src=PHOTO,
            x=130,
            y=262,
            width=200,
            height=150,
            fit="cover",
            focusX=0.3,
            cornerRadius=16,
            shadow=0.4,
        ),
        _element(
            type="art", id="art", src=STICKER, x=380, y=262, width=150, height=150, rotation=-10
        ),
        _text(id="plain", text="Plain words wrap onto lines", x=256, y=392, width=440),
        _text(
            id="outlined",
            text="Outlined",
            x=256,
            y=482,
            width=440,
            fontSize=34,
            outline=0.5,
            outlineColour="#ffffff",
            shadow=0.6,
            letterSpacing=2,
        ),
    ],
    "curved-text": [
        _text(id="over", text="Curved over the top", x=256, y=180, width=380, arc=120),
        _text(
            id="under",
            text="and around beneath",
            x=256,
            y=340,
            width=380,
            arc=-120,
            fill="#7a4fd6",
            fontSize=34,
        ),
    ],
    "component": [
        {"id": "copy_1", "type": "component", "component": "badge", "x": 160, "y": 200},
        {
            "id": "copy_2",
            "type": "component",
            "component": "badge",
            "x": 360,
            "y": 330,
            "rotation": 8,
            "scale": 0.8,
            "values": {"label": "{listing.field.name}", "colour": "#d1495b"},
        },
    ],
    "sticker": [
        _element(
            type="art",
            id="big",
            src=STICKER,
            x=256,
            y=256,
            width=360,
            height=360,
            rotation=15,
            shadow=0.8,
            opacity=0.9,
        ),
    ],
}

CONTEXT = {
    "listing": {"name": "demo", "title": "Demo listing"},
    "fields": [{"name": "name", "label": "Name", "kind": "text", "value": "Rocky"}],
}


def write_pictures(folder: Path) -> dict[str, Path]:
    """The base mockup and the photo, drawn deterministically into ``folder``."""
    folder.mkdir(parents=True, exist_ok=True)
    base = Image.new("RGB", SIZE, "#f3efe6")
    draw = ImageDraw.Draw(base)
    for i in range(0, SIZE[0], 32):
        draw.rectangle((i, 0, i + 15, SIZE[1]), fill="#ebe5d8")
    photo = Image.new("RGB", (300, 200), "#2b59c3")
    draw = ImageDraw.Draw(photo)
    draw.ellipse((40, 30, 180, 170), fill="#f9c80e")
    draw.rectangle((190, 40, 280, 160), fill="#d1495b")
    paths = {"base": folder / "base.png", PHOTO: folder / "photo.png"}
    base.save(paths["base"])
    photo.save(paths[PHOTO])
    return paths


def jobs(folder: Path) -> dict[str, RenderJob]:
    pictures = write_pictures(folder)
    assets = {PHOTO: pictures[PHOTO], STICKER: FIXTURES / "test-sticker.svg"}
    font = FontFile(FONT, 400, FIXTURES / "Pacifico-Regular.ttf")
    return {
        name: RenderJob(
            size=SIZE,
            base=pictures["base"],
            scene=LayerScene(layers=layers, components=[BADGE], context=CONTEXT),
            assets=assets,
            fonts=[font],
        )
        for name, layers in SCENES.items()
    }
