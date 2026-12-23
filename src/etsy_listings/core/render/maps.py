from __future__ import annotations

import hashlib
import io
import logging
from collections.abc import Callable
from pathlib import Path

import cv2
import numpy as np

from etsy_listings.core.render.types import RGB, FloatMap

_log = logging.getLogger(__name__)

_FLAT_RANGE = 1e-6


def luminance_map(base_rgb: RGB) -> FloatMap:
    gray = np.asarray(cv2.cvtColor(base_rgb, cv2.COLOR_RGB2GRAY), dtype=np.uint8)
    normalized = gray.astype(np.float32) / 255.0
    lo, hi = float(normalized.min()), float(normalized.max())
    if hi - lo < _FLAT_RANGE:
        return np.full_like(normalized, 0.5)
    return (normalized - lo) / (hi - lo)


def height_map(base_rgb: RGB, blur_ksize: int = 15) -> FloatMap:
    gray = np.asarray(cv2.cvtColor(base_rgb, cv2.COLOR_RGB2GRAY), dtype=np.uint8)
    normalized = gray.astype(np.float32) / 255.0
    ksize = blur_ksize if blur_ksize % 2 == 1 else blur_ksize + 1
    blurred = np.asarray(
        cv2.GaussianBlur(normalized, (ksize, ksize), sigmaX=0, borderType=cv2.BORDER_REPLICATE),
        dtype=np.float32,
    )
    lo, hi = float(blurred.min()), float(blurred.max())
    if hi - lo < _FLAT_RANGE:
        return np.full_like(blurred, 0.5)
    return (blurred - lo) / (hi - lo)


def _cache_key(base_rgb: RGB, kind: str, params: str) -> str:
    digest = hashlib.sha256(base_rgb.tobytes())
    digest.update(kind.encode("utf-8"))
    digest.update(params.encode("utf-8"))
    return digest.hexdigest()[:16]


class DerivedMapCache:
    def __init__(self, derived_dir: Path) -> None:
        self._dir = derived_dir

    def luminance(self, colour: str, base_rgb: RGB) -> FloatMap:
        return self._get_or_compute(colour, "luminance", "", base_rgb, luminance_map)

    def height(self, colour: str, base_rgb: RGB, blur_ksize: int = 15) -> FloatMap:
        return self._get_or_compute(
            colour, "height", str(blur_ksize), base_rgb, lambda b: height_map(b, blur_ksize)
        )

    def _make_dir(self) -> None:
        """Never the template's own folder: one renamed while a map was made would come back
        under its old name."""
        self._dir.parent.mkdir(exist_ok=True)
        self._dir.mkdir(exist_ok=True)

    def _get_or_compute(
        self,
        colour: str,
        kind: str,
        params: str,
        base_rgb: RGB,
        compute: Callable[[RGB], FloatMap],
    ) -> FloatMap:
        from etsy_listings.core.workspace.atomic import (  # noqa: PLC0415 -- cycle
            read_bytes_retrying,
            write_bytes_atomic,
        )

        key = _cache_key(base_rgb, kind, params)
        path = self._dir / f"{colour}-{kind}-{key}.npy"
        try:
            kept: FloatMap = np.load(io.BytesIO(read_bytes_retrying(path)))
        except FileNotFoundError:
            pass
        except (EOFError, ValueError) as exc:
            _log.warning("%s is cut short; making it again: %s", path, exc)
        else:
            return kept
        result = compute(base_rgb)
        stored = io.BytesIO()
        np.save(stored, result)
        try:
            self._make_dir()
            write_bytes_atomic(path, stored.getvalue())
        except FileNotFoundError:
            _log.info("%s isn't kept: its template was renamed or deleted", path)
        return result
