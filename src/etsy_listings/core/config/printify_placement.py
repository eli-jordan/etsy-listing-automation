"""Where a design sits in its Printify print area (ADR-0062)."""

from __future__ import annotations

import math
from typing import Final

from pydantic import BaseModel, ConfigDict, Field

__all__ = ["CENTRED", "PrintifyPlacement"]


class PrintifyPlacement(BaseModel):
    """Printify's own image coordinates: ``x``/``y`` place the design's centre
    as a fraction of the print area's width and height, ``scale`` is the
    design's width as a fraction of the print area's width, ``angle`` is in
    whole degrees, the only angle Printify accepts."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    x: float
    y: float
    scale: float = Field(gt=0)
    angle: int = 0

    def matches(self, other: PrintifyPlacement | None) -> bool:
        """Printify stores floats; a value read back may differ in its last digits."""
        if other is None:
            return False
        pairs = zip(_values(self), _values(other), strict=True)
        return all(math.isclose(a, b, abs_tol=_TOLERANCE) for a, b in pairs)

    def label(self) -> str:
        text = f"x {self.x:.3f}, y {self.y:.3f}, scale {self.scale:.3f}"
        return f"{text}, angle {self.angle}" if self.angle else text


_TOLERANCE: Final = 1e-4


def _values(placement: PrintifyPlacement) -> tuple[float, float, float, int]:
    return (placement.x, placement.y, placement.scale, placement.angle)


CENTRED: Final = PrintifyPlacement(x=0.5, y=0.5, scale=1.0)
"""What every product got before placements were recorded, and what a new
print area with nothing to inherit gets."""
