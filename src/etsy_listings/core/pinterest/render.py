"""A pin's image (technical design, *Media and rendering*): the plain mockup as a 1000 × 1000
square above its colour label, or artwork alone on a colour or the agent's AI scene at 1000 ×
1500; then the logo through ``LayerRenderer`` and a JPEG. The slideshow, ``video.py``, crops its
slides here too.

The geometry is pure, so it is tested without the Node renderer."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

from PIL import Image

from etsy_listings.core.config.listing import TemplateMediaEntry
from etsy_listings.core.config.template_positions import layer_boxes
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers.renderer import LayerRenderer, LayerScene, RenderJob
from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    MockupSource,
    Pin,
    PinSource,
    SceneSource,
)
from etsy_listings.core.render.config import scene_boxes
from etsy_listings.core.workspace.template_state import TemplateLoaded, template_state
from etsy_listings.core.workspace.workspace import Workspace

PORTRAIT_SIZE: Final = (1000, 1500)
"""An AI scene's or artwork-alone pin's size, 2:3."""
SQUARE_SIZE: Final = (1000, 1000)
"""A plain mockup's or slideshow's size: the shop's square mockups are already cropped tight
for Etsy, so a 2:3 crop of them would cut into the shirt."""
PORTRAIT: Final = 2 / 3
SCENE_TOLERANCE: Final = 0.01
"""An AI scene may be off 2:3 by 1% of the ratio: Kittl's 2K portrait is 1365 × 2048."""
SCENE_MIN_WIDTH: Final = 1000
ARTWORK_WIDTH: Final = 0.7
ARTWORK_HEIGHT: Final = 0.6
ARTWORK_CENTRE: Final = 0.45
"""Of the height: "centred slightly above middle" (technical design), as the S4 artwork pin."""
LOGO_SIDE: Final = 120
LOGO_MARGIN: Final = 40
"""The S3 pin's placement (technical design, *Media and rendering*)."""
JPEG_QUALITY: Final = 90
LABEL_BAND: Final = 0.10
"""Of a gallery mockup's height. Every mockup template photo has its colour's name drawn in the
bottom-left corner, rows 1873-1986 of 2048 (91-97% down) in all 23 of the shop's templates
(checked 2026-12-21), and the renders keep it. No render without it exists, so a pin's crop
stops above it, leaving 30 px to spare."""


def above_label(size: tuple[int, int]) -> tuple[int, int]:
    """The part of a gallery mockup ``size`` a pin may show: all but its bottom
    :data:`LABEL_BAND`, so the colour name never reaches a pin (spec: no text but the logo)."""
    width, height = size
    return width, round(height * (1 - LABEL_BAND))


class PinRenderError(UserFacingError):
    """Why a pin's image can't be made; recorded as its ``render_error``."""


class CropCutsPrintError(PinRenderError):
    def __init__(self) -> None:
        super().__init__(
            "the crop cuts the print: its print area doesn't fit in a square of the mockup"
            " above its colour label"
        )


class SceneRefusedError(PinRenderError):
    pass


@dataclass(frozen=True)
class Box:
    left: float
    top: float
    right: float
    bottom: float

    def contains(self, other: Box) -> bool:
        return (
            self.left <= other.left
            and self.top <= other.top
            and other.right <= self.right
            and other.bottom <= self.bottom
        )


def _span(length: int, window: int, centre: float) -> tuple[int, int]:
    """A ``window`` long run of ``length`` centred on ``centre``, stopped at either end."""
    start = min(max(round(centre - window / 2), 0), length - window)
    return start, start + window


def crop_window(size: tuple[int, int], print_area: Box | None) -> Box:
    """The largest square of an image ``size``, centred on the print area (on the image without
    one) along the side it trims; refused when the print area isn't inside it."""
    width, height = size
    area = print_area or Box(0, 0, width, height)
    side = min(width, height)
    left, right = _span(width, side, (area.left + area.right) / 2)
    top, bottom = _span(height, side, (area.top + area.bottom) / 2)
    window = Box(left, top, right, bottom)
    if print_area is not None and not window.contains(print_area):
        raise CropCutsPrintError
    return window


def artwork_box(size: tuple[int, int]) -> Box:
    """Where a design ``size`` sits on the pin: fitted in 70% of its width and 60% of its
    height, centred across and slightly above middle."""
    pin_width, pin_height = PORTRAIT_SIZE
    scale = min(pin_width * ARTWORK_WIDTH / size[0], pin_height * ARTWORK_HEIGHT / size[1])
    width, height = size[0] * scale, size[1] * scale
    x, y = pin_width / 2, pin_height * ARTWORK_CENTRE
    return Box(x - width / 2, y - height / 2, x + width / 2, y + height / 2)


def logo_layer(src: str) -> dict[str, Any]:
    """The logo as an image layer; layers place an element by its centre."""
    centre = LOGO_MARGIN + LOGO_SIDE / 2
    return {
        "id": "logo",
        "type": "image",
        "src": src,
        "x": centre,
        "y": centre,
        "width": LOGO_SIDE,
        "height": LOGO_SIDE,
        "fit": "contain",
    }


def check_scene(size: tuple[int, int]) -> None:
    """An AI scene is taken at 2:3 within 1% and at least 1000 px wide."""
    width, height = size
    if abs(width / height - PORTRAIT) > PORTRAIT * SCENE_TOLERANCE:
        raise SceneRefusedError(f"the scene is {width} × {height}, not 2:3")
    if width < SCENE_MIN_WIDTH:
        raise SceneRefusedError(
            f"the scene is {width} px wide; it needs at least {SCENE_MIN_WIDTH} px"
        )


def print_area(workspace: Workspace, listing: str, photo: Path) -> Box | None:
    """The print area of the template a gallery ``photo`` of ``listing`` was rendered from, in
    the photo's pixels and with the listing's own positions; ``None`` for a photo that isn't a
    template's render (a common-media photo), which is cropped on its middle."""
    template = _template_of(workspace, listing, photo)
    if template is None:
        return None
    state = template_state(workspace, template)
    if not isinstance(state, TemplateLoaded):
        return None
    positions = workspace.load_listing(listing).template_positions
    points = [p for box in scene_boxes(state.config, layer_boxes(positions, template)) for p in box]
    scale = _scale(workspace, template, state, photo)
    return Box(
        min(p.x for p in points) * scale,
        min(p.y for p in points) * scale,
        max(p.x for p in points) * scale,
        max(p.y for p in points) * scale,
    )


def is_template_render(workspace: Workspace, listing: str, ref: str) -> bool:
    """A gallery image of ``listing`` that a template rendered: a mockup photo, not a card from
    common-media (a size guide, an info card)."""
    return _template_of(workspace, listing, workspace.resolve(ref, workspace.root)) is not None


def _template_of(workspace: Workspace, listing: str, photo: Path) -> str | None:
    if photo.is_relative_to(workspace.renders_dir(listing)):
        return photo.relative_to(workspace.renders_dir(listing)).parts[0]
    if photo.is_relative_to(workspace.layer_renders_dir(listing)):
        entries = workspace.load_listing(listing).media
        return next(
            (
                e.template
                for e in entries
                if isinstance(e, TemplateMediaEntry) and e.id == photo.stem
            ),
            None,
        )
    return None


def _scale(workspace: Workspace, template: str, state: TemplateLoaded, photo: Path) -> float:
    """Bounding boxes are in the template photo's pixels; a render is usually that size."""
    try:
        main = workspace.template_main_photo(template, state.config)
        with Image.open(main) as base, Image.open(photo) as rendered:
            return float(rendered.width / base.width)
    except FileNotFoundError:
        return 1.0


def plain_mockup(photo: Path, area: Box | None) -> Image.Image:
    """The mockup's largest square above its colour-name label, at :data:`SQUARE_SIZE`."""
    with Image.open(photo) as image:
        window = crop_window(above_label(image.size), area)
        box = (int(window.left), int(window.top), int(window.right), int(window.bottom))
        cropped: Image.Image = image.convert("RGB").crop(box)
    return cropped.resize(SQUARE_SIZE, Image.Resampling.LANCZOS)


def artwork_alone(design: Path, colour: str) -> Image.Image:
    """The design trimmed to what it draws, so a print file's empty margins don't shrink it."""
    pin = Image.new("RGB", PORTRAIT_SIZE, colour)
    with Image.open(design) as image:
        art = image.convert("RGBA")
    drawn = art.getchannel("A").getbbox()
    if drawn is None:
        raise PinRenderError(f"the design {design.name} is empty")
    art = art.crop(drawn)
    box = artwork_box(art.size)
    size = (round(box.right - box.left), round(box.bottom - box.top))
    fitted = art.resize(size, Image.Resampling.LANCZOS)
    pin.paste(fitted, (round(box.left), round(box.top)), fitted)
    return pin


def ai_scene(scene: Path) -> Image.Image:
    with Image.open(scene) as image:
        check_scene(image.size)
        converted: Image.Image = image.convert("RGB")
    return converted.resize(PORTRAIT_SIZE, Image.Resampling.LANCZOS)


@dataclass(frozen=True)
class Logo:
    src: str
    """As ``pinterest.yaml`` names it: the layer's picture value."""
    file: Path


def render_pin(
    workspace: Workspace, pin: Pin, out: Path, *, logo: Logo | None, renderer: LayerRenderer
) -> None:
    """Writes the pin's JPEG to ``out``, or raises :class:`PinRenderError` (or the
    ``OSError`` of an unreadable image) with nothing written."""
    base = _base(workspace, pin.listing_name, pin.source)
    save_jpeg(with_logo(base, out, logo=logo, renderer=renderer), out)


def with_logo(
    image: Image.Image, near: Path, *, logo: Logo | None, renderer: LayerRenderer
) -> Image.Image:
    """``image`` with the logo drawn on through ``LayerRenderer`` at ``image``'s own size, which
    works on files: they are written beside ``near`` and removed. Without a logo file, ``image``
    as it is."""
    if logo is None:
        return image
    near.parent.mkdir(parents=True, exist_ok=True)
    temporary = near.with_name(f".{near.name}.{uuid.uuid4().hex}.png")
    drawn = temporary.with_name(f"{temporary.stem}-logo.png")
    try:
        image.save(temporary, format="PNG")
        scene = LayerScene([logo_layer(logo.src)], components=[], context={})
        renderer.render(RenderJob(image.size, temporary, scene, {logo.src: logo.file}), drawn)
        with Image.open(drawn) as rendered:
            converted: Image.Image = rendered.convert("RGB")
        return converted
    finally:
        temporary.unlink(missing_ok=True)
        drawn.unlink(missing_ok=True)


def save_jpeg(image: Image.Image, out: Path) -> None:
    """``out`` appears whole or not at all."""
    out.parent.mkdir(parents=True, exist_ok=True)
    temporary = out.with_name(f".{out.name}.{uuid.uuid4().hex}")
    try:
        image.save(temporary, format="JPEG", quality=JPEG_QUALITY)
        temporary.replace(out)
    finally:
        temporary.unlink(missing_ok=True)


def _base(workspace: Workspace, listing: str, source: PinSource) -> Image.Image:
    match source:
        case MockupSource(mockup=ref):
            return cropped_mockup(workspace, listing, ref)
        case ArtworkSource(artwork=ref, colour=colour):
            return artwork_alone(_existing(workspace, ref), colour)
        case SceneSource(scene=ref):
            return ai_scene(_existing(workspace, ref))
    raise PinRenderError("a slideshow is not an image pin")


def cropped_mockup(workspace: Workspace, listing: str, ref: str) -> Image.Image:
    """A gallery image of ``listing`` cropped as a plain-mockup pin is: a slideshow's slide."""
    photo = _existing(workspace, ref)
    return plain_mockup(photo, print_area(workspace, listing, photo))


def _existing(workspace: Workspace, ref: str) -> Path:
    path = workspace.resolve(ref, workspace.root)
    if not path.is_file():
        raise PinRenderError(f"{ref} doesn't exist")
    return path
