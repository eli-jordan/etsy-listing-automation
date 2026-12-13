"""Google Fonts faked at the HTTP layer: no test reaches the network. ``tests/conftest.py`` makes
every test's font client one that refuses; a test that needs fonts swaps in :class:`FakeGoogleFonts`
with ``using_font_client``."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

PACIFICO = Path(__file__).parents[1] / "fixtures" / "layers" / "Pacifico-Regular.ttf"

NO_NETWORK = "no network in tests"


def _refuse(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError(NO_NETWORK, request=request)


def refusing_client() -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(_refuse))


def metadata_family(family: str, popularity: int, weights: list[str], **extra: Any) -> Any:
    """One ``familyMetadataList`` row as fonts.google.com sends it: what's read, plus noise."""
    fonts = {w: {"thickness": None, "slant": None, "width": None} for w in weights}
    return {
        "family": family,
        "category": extra.pop("category", "Sans Serif"),
        "popularity": popularity,
        "fonts": fonts,
        "isNoto": extra.pop("isNoto", False),
        "subsets": ["latin"],
        "designers": ["Someone"],
        **extra,
    }


@dataclass
class FakeGoogleFonts:
    """``files[(family, weight)]`` is the TTF the CSS API offers for that weight; a weight it
    doesn't hold gets CSS without a TTF URL, as Google answers a weight a family lacks."""

    files: dict[tuple[str, int], bytes] = field(default_factory=dict)
    metadata: list[Any] = field(default_factory=list)
    requests: list[httpx.Request] = field(default_factory=list)

    def client(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self._answer))

    def urls(self) -> list[str]:
        return [str(r.url) for r in self.requests]

    def _answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        url = request.url
        if url.host == "fonts.google.com" and url.path == "/metadata/fonts":
            body = ")]}'\n" + json.dumps({"familyMetadataList": self.metadata})
            return httpx.Response(200, text=body)
        if url.host == "fonts.googleapis.com" and url.path == "/css2":
            return self._css(request)
        if url.host == "fonts.gstatic.com":
            family, weight = url.path.strip("/").rsplit("/", 1)
            return httpx.Response(200, content=self.files[family, int(weight.removesuffix(".ttf"))])
        return httpx.Response(404)

    def _css(self, request: httpx.Request) -> httpx.Response:
        match = re.fullmatch(r"(.+):wght@(\d+)", request.url.params["family"])
        assert match, request.url
        family, weight = match[1], int(match[2])
        if (family, weight) not in self.files:
            return httpx.Response(400, text="Font family not found")
        # An old User-Agent gets TTF URLs; a modern one would get woff2 (which the renderer can't
        # load), so only the old one is answered with a .ttf.
        old = request.headers.get("user-agent", "").startswith("Mozilla/4.0")
        ext = "ttf" if old else "woff2"
        src = f"https://fonts.gstatic.com/{family}/{weight}.{ext}"
        css = f"@font-face {{ font-family: '{family}'; src: url({src}) format('truetype'); }}"
        return httpx.Response(200, text=css)
