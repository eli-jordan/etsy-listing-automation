"""The one picture each proof has (ADR-0068). A generated design arrives small, on its key
colour; it is upscaled and cut out to the garment's print area before it is saved, and only
that file is kept. So the mockups, the layers, the buyer and the print all get the same pixels,
and nothing reads a proof that still has its background.
"""

from __future__ import annotations

import tempfile
from dataclasses import dataclass
from pathlib import Path

from etsy_listings.core.config.listing_validation import required_design_pixels
from etsy_listings.core.errors import RefusedError, UserFacingError
from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.imaging.realesrgan import UpscaleError, Upscaler
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class PrintArea:
    canvas: tuple[int, int]
    """The print area in pixels, which the cutout fills."""
    required: tuple[int, int]
    """The least a print file may have: the print area less the resolution tolerance."""


def print_area(workspace: Workspace, listing: str) -> PrintArea:
    """From the listing's garment profile, the same print area its stock listings print on."""
    try:
        profile = workspace.load_garment_profile(workspace.load_listing(listing).garment_profile)
    except (OSError, ValueError, UserFacingError) as exc:
        raise RefusedError(f"The listing's garment profile doesn't load: {exc}") from exc
    area = profile.print_area
    return PrintArea(canvas=(area.width, area.height), required=required_design_pixels(profile))


def print_ready(workspace: Workspace, listing: str, image: bytes, upscaler: Upscaler) -> bytes:
    """``image``, a design on its key colour, as the transparent PNG ``listing``'s garment
    prints. Raises :class:`RefusedError` when it can't be upscaled or cut out."""
    canvas = print_area(workspace, listing).canvas
    with tempfile.TemporaryDirectory(prefix="etsy-listings-design-") as folder:
        raw, upscaled, cut = (Path(folder) / f"{name}.png" for name in ("raw", "upscaled", "cut"))
        raw.write_bytes(image)
        try:
            upscaler.upscale(raw, upscaled)
            cut_out(upscaled, cut, canvas)
        except UpscaleError as exc:
            raise RefusedError(str(exc)) from exc
        except (ValueError, OSError) as exc:
            raise RefusedError(f"Cutting out the key colour failed: {exc}.") from exc
        return cut.read_bytes()
