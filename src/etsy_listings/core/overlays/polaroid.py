"""The Polaroid's look: the only code that knows it. Every size is a fraction of the scene's
width, taken from the hand-made ``custom-metal-guitar-pet`` gallery images, which were drawn on
2048 px mockups (spec, *Overlays*)."""

from __future__ import annotations

from functools import cache
from importlib.resources import files
from io import BytesIO
from typing import Final

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

from etsy_listings.core.config.overlays import Corner, Polaroid

REFERENCE_WIDTH: Final = 2048
"""The hand-made images' mockup width: the sizes below are pixels at it."""
CARD: Final = (580, 700)
WINDOW: Final = 520
"""The photo's square, inset equally from the card's top and sides."""
INSET: Final = (CARD[0] - WINDOW) // 2
MARGIN: Final = 70
"""From the scene's edges to the tilted card's bounding box."""
CAPTION_SIZE: Final = 54
SHADOW_OFFSET: Final = (14, 22)
SHADOW_BLUR: Final = 18
SHADOW_ALPHA: Final = 110
CARD_COLOUR: Final = (252, 250, 245)
INK: Final = (40, 36, 32)
TILT: Final[dict[Corner, float]] = {
    # Degrees anticlockwise. The right-hand ones are the hand-made images' (-6 and 5); the left
    # ones mirror them, so every card leans in towards the picture.
    "bottom-right": -6,
    "top-right": 5,
    "bottom-left": 6,
    "top-left": -5,
}


@cache
def _font_bytes() -> bytes:
    """Gochi Hand, bundled: a system font would make renders differ between machines."""
    return (files(__package__) / "fonts" / "GochiHand-Regular.ttf").read_bytes()


def _flat(image: Image.Image) -> Image.Image:
    """Upright and opaque: a phone photo's EXIF turn applied, transparency on the card colour."""
    upright = (ImageOps.exif_transpose(image) or image).convert("RGBA")  # None only in place
    card = Image.new("RGBA", upright.size, (*CARD_COLOUR, 255))
    return Image.alpha_composite(card, upright).convert("RGB")


def _window(image: Image.Image, overlay: Polaroid, size: int) -> Image.Image:
    photo = _flat(image)
    if overlay.resolved_fit == "fill":
        return ImageOps.fit(photo, (size, size))
    fitted = ImageOps.contain(photo, (size, size))
    window = Image.new("RGB", (size, size), CARD_COLOUR)
    window.paste(fitted, ((size - fitted.width) // 2, (size - fitted.height) // 2))
    return window


def _card(image: Image.Image, overlay: Polaroid, scale: float) -> Image.Image:
    def px(length: float) -> int:
        return max(1, round(length * scale))

    width, height, inset = px(CARD[0]), px(CARD[1]), px(INSET)
    window = px(WINDOW)
    card = Image.new("RGBA", (width, height), (*CARD_COLOUR, 255))
    card.paste(_window(image, overlay, window), (inset, inset))
    if overlay.caption:
        # Pillow's Linux wheels lay text out with libraqm and its Windows wheels without it, so
        # the basic layout is named to draw the same caption on both.
        font = ImageFont.truetype(
            BytesIO(_font_bytes()), px(CAPTION_SIZE), layout_engine=ImageFont.Layout.BASIC
        )
        below = inset + window
        ImageDraw.Draw(card).text(
            (width / 2, (below + height) / 2), overlay.caption, font=font, fill=INK, anchor="mm"
        )
    return card.rotate(TILT[overlay.corner], resample=Image.Resampling.BICUBIC, expand=True)


def draw(scene: Image.Image, image: Image.Image, overlay: Polaroid) -> Image.Image:
    """``scene`` with ``overlay``'s card in its corner, showing ``image``. Pure and
    deterministic: the same inputs give the same pixels."""
    scale = scene.width / REFERENCE_WIDTH
    card = _card(image, overlay, scale)
    blur = SHADOW_BLUR * scale
    pad = round(3 * blur)  # room for the blur to fade out rather than stop at the card's box
    shadow = Image.new("RGBA", (card.width + 2 * pad, card.height + 2 * pad), (0, 0, 0, 0))
    shadow.paste((0, 0, 0, SHADOW_ALPHA), (pad, pad), mask=card.getchannel("A"))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur))

    margin = round(MARGIN * scale)
    right = overlay.corner.endswith("right")
    bottom = overlay.corner.startswith("bottom")
    x = scene.width - card.width - margin if right else margin
    y = scene.height - card.height - margin if bottom else margin
    shadow_at = (
        x + round(SHADOW_OFFSET[0] * scale) - pad,
        y + round(SHADOW_OFFSET[1] * scale) - pad,
    )

    canvas = scene.convert("RGBA")
    canvas.alpha_composite(_clipped(shadow, shadow_at, canvas.size), _inside(shadow_at))
    canvas.alpha_composite(card, (x, y))
    return canvas.convert("RGB")


def _inside(at: tuple[int, int]) -> tuple[int, int]:
    return max(0, at[0]), max(0, at[1])


def _clipped(layer: Image.Image, at: tuple[int, int], size: tuple[int, int]) -> Image.Image:
    """``layer``'s part that falls on a canvas of ``size`` when placed at ``at``:
    ``alpha_composite`` refuses a source that runs off the canvas."""
    left, top = max(0, -at[0]), max(0, -at[1])
    right = min(layer.width, size[0] - at[0])
    bottom = min(layer.height, size[1] - at[1])
    return layer.crop((left, top, right, bottom))
