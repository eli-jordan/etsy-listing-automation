"""The one resolver of the font files layers draw with, and the Google Fonts catalogue the font
picker lists (technical design, *Fonts*).

The render stage and validation call :func:`font_file`, which fetches a missing file from Google
Fonts into ``.cache/fonts/`` once; the render stage hashes the bytes into the image's recipe, so
a re-downloaded file that differs re-renders the images that use it. The browser loads the same
file through ``GET /api/fonts/file``, so a font can't draw differently in the editor and on Etsy.
The prototype's ``server/fonts-cache.mjs`` makes the same two requests.
"""

from __future__ import annotations

import json
import re
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Final, TypedDict

import httpx

from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace

CATALOGUE_URL: Final = "https://fonts.google.com/metadata/fonts"
CSS_URL: Final = "https://fonts.googleapis.com/css2"
OLD_USER_AGENT: Final = "Mozilla/4.0"
"""The CSS API answers each browser the format it can read; to a User-Agent this old it offers
TrueType, the one format both Node's canvas and the browser load."""
CATALOGUE_MAX_AGE: Final = 7 * 24 * 3600
"""Seconds before the cached catalogue is fetched again (technical design: after a week)."""
REGULAR: Final = 400
BOLD: Final = 700
WEIGHTS: Final = (REGULAR, BOLD)
"""The core's ``fontWeightOf`` draws only regular and bold."""

_FAMILY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ]*$")
_TTF_URL = re.compile(r"url\((https://[^)]+\.ttf)\)")
_TTF_MAGIC = (b"\x00\x01\x00\x00", b"true", b"OTTO")
_XSSI_PREFIX = re.compile(r"^\)\]\}'\s*")


class CatalogueFont(TypedDict):
    f: str
    """Family."""
    c: str
    """Category, e.g. ``Handwriting``."""
    p: int
    """Popularity rank: 1 is the most used."""
    w: list[int]
    """The numeric weights it has."""


class FontMissingError(MissingError):
    def __init__(
        self, family: str, weight: int, reason: str = "", *, unreachable: bool = False
    ) -> None:
        detail = f": {reason}" if reason else ""
        super().__init__(f"The font {family} (weight {weight}) isn't in the font cache{detail}")
        self.unreachable = unreachable
        """Google Fonts couldn't be reached or failed, rather than not having the font."""


class CatalogueUnavailableError(MissingError):
    def __init__(self, reason: str) -> None:
        super().__init__(f"The Google Fonts font catalogue couldn't be fetched: {reason}")


class _UnavailableError(Exception):
    """Google didn't send what was asked for; the message says why."""

    def __init__(self, reason: str, status: int | None = None) -> None:
        super().__init__(reason)
        self.status = status

    @property
    def unreachable(self) -> bool:
        return self.status is None or self.status >= httpx.codes.INTERNAL_SERVER_ERROR


_client: httpx.Client | None = None
_client_lock = threading.Lock()


def _http() -> httpx.Client:
    global _client  # noqa: PLW0603 -- one connection pool per process
    with _client_lock:
        if _client is None:
            _client = httpx.Client(timeout=30.0, follow_redirects=True)
        return _client


@contextmanager
def using_font_client(client: httpx.Client) -> Iterator[httpx.Client]:
    """Makes ``client`` the one fonts are fetched with for a block: tests fake Google with it."""
    global _client  # noqa: PLW0603 -- swapped back on exit
    with _client_lock:
        before, _client = _client, client
    try:
        yield client
    finally:
        with _client_lock:
            _client = before


def _get(
    url: str, *, params: dict[str, str] | None = None, headers: dict[str, str] | None = None
) -> httpx.Response:
    try:
        response = _http().get(url, params=params, headers=headers)
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        raise _UnavailableError(f"Google Fonts answered {status}", status) from exc
    except httpx.HTTPError as exc:
        raise _UnavailableError(f"Google Fonts couldn't be reached ({exc})") from exc
    return response


def font_file(workspace: Workspace, family: str, weight: int) -> Path:
    """``.cache/fonts/<Family-Name>-<weight>.ttf``, fetched from Google Fonts when missing."""
    if not _FAMILY.match(family):
        raise FontMissingError(family, weight, "that isn't a font family name")
    if weight not in WEIGHTS:
        raise FontMissingError(family, weight, "only weights 400 and 700 are drawn")
    path = workspace.font_cache_dir() / f"{family.replace(' ', '-')}-{weight}.ttf"
    if path.is_file():
        return path
    try:
        data = _download(family, weight)
    except _UnavailableError as exc:
        raise FontMissingError(family, weight, str(exc), unreachable=exc.unreachable) from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, data)
    return path


def _download(family: str, weight: int) -> bytes:
    # A family without a bold draws its regular file, as the prototype does; it's cached under
    # the weight asked for, so the fallback isn't asked for again.
    tried = (BOLD, REGULAR) if weight == BOLD else (weight,)
    for each in tried:
        url = _ttf_url(family, each)
        if url is None:
            continue
        data = _get(url).content
        if not data.startswith(_TTF_MAGIC):
            raise _UnavailableError(f"Google Fonts sent {url}, which is not a TrueType font", 200)
        return data
    raise _UnavailableError(f"Google Fonts has no TrueType file for {family}", 404)


def _ttf_url(family: str, weight: int) -> str | None:
    params = {"family": f"{family}:wght@{weight}"}
    try:
        css = _get(CSS_URL, params=params, headers={"User-Agent": OLD_USER_AGENT}).text
    except _UnavailableError as exc:
        # The CSS API answers 400 for a family or weight it doesn't have.
        if exc.status == httpx.codes.BAD_REQUEST:
            return None
        raise
    found = _TTF_URL.search(css)
    return found[1] if found else None


def font_catalogue(workspace: Workspace) -> list[CatalogueFont]:
    """Google's families, most popular first, from ``.cache/fonts/catalogue.json`` while it is
    under a week old. An older copy is still answered when Google can't be reached."""
    path = workspace.font_cache_dir() / "catalogue.json"
    cached = _cached_catalogue(path)
    if cached is not None and time.time() - path.stat().st_mtime < CATALOGUE_MAX_AGE:
        return cached
    try:
        raw = json.loads(_XSSI_PREFIX.sub("", _get(CATALOGUE_URL).text))
        found = _trimmed(raw["familyMetadataList"])
    except (_UnavailableError, ValueError, KeyError, TypeError) as exc:
        if cached is not None:
            return cached
        raise CatalogueUnavailableError(str(exc)) from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, json.dumps(found, separators=(",", ":")).encode())
    return found


def _cached_catalogue(path: Path) -> list[CatalogueFont] | None:
    try:
        found = json.loads(read_bytes_retrying(path))
    except (FileNotFoundError, ValueError):
        return None
    return _drawable(found) if isinstance(found, list) else None


def _trimmed(families: list[dict[str, object]]) -> list[CatalogueFont]:
    # Noto's hundreds of per-script families would bury the picker; keep its two general ones.
    kept = [
        CatalogueFont(
            f=str(m["family"]),
            c=str(m["category"]),
            p=int(str(m["popularity"])),
            w=_weights(m.get("fonts")),
        )
        for m in families
        if not m.get("isNoto") or m["family"] in ("Noto Sans", "Noto Serif")
    ]
    return sorted(_drawable(kept), key=lambda font: font["p"])


def _drawable(fonts: list[CatalogueFont]) -> list[CatalogueFont]:
    """Those with a regular weight, which every text falls back to."""
    return [font for font in fonts if REGULAR in font["w"]]


def _weights(fonts: object) -> list[int]:
    """``fonts`` keys are ``400``, ``400i``, …; the italics are left out."""
    return sorted(int(k) for k in fonts if k.isdigit()) if isinstance(fonts, dict) else []
