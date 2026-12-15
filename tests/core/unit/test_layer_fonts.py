"""The one font resolver and the font catalogue (technical design, *Fonts*): a font is found in
the workspace's font cache or fetched once from Google Fonts into it. Google is faked at the HTTP
layer (``tests/support/google_fonts.py``)."""

from __future__ import annotations

import json
import os
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

from etsy_listings.core.layers.fonts import (
    CatalogueUnavailableError,
    FontMissingError,
    font_catalogue,
    font_file,
    using_font_client,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import a_context
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family

TTF = PACIFICO.read_bytes()


def _workspace(root: Path) -> Workspace:
    return a_context(root).workspace


@pytest.fixture
def google() -> Iterator[FakeGoogleFonts]:
    fake = FakeGoogleFonts(files={("Bebas Neue", 400): TTF})
    with fake.client() as client, using_font_client(client):
        yield fake


def test_a_cached_font_is_found_without_asking_google(
    workspace_root: Path, google: FakeGoogleFonts
) -> None:
    cached = workspace_root / ".cache" / "fonts" / "Bebas-Neue-700.ttf"
    cached.parent.mkdir(parents=True)
    cached.write_bytes(b"ttf")

    assert font_file(_workspace(workspace_root), "Bebas Neue", 700) == cached
    assert google.requests == []


def test_a_missing_font_is_fetched_once_as_ttf_into_the_cache(
    workspace_root: Path, google: FakeGoogleFonts
) -> None:
    workspace = _workspace(workspace_root)

    path = font_file(workspace, "Bebas Neue", 400)
    again = font_file(workspace, "Bebas Neue", 400)

    assert path == again == workspace_root / ".cache" / "fonts" / "Bebas-Neue-400.ttf"
    assert path.read_bytes() == TTF
    css, ttf = google.requests
    assert css.url.params["family"] == "Bebas Neue:wght@400"
    assert css.headers["user-agent"] == "Mozilla/4.0"
    assert (ttf.url.host, ttf.url.path) == ("fonts.gstatic.com", "/Bebas Neue/400.ttf")


def test_bold_falls_back_to_the_regular_file_when_the_family_has_no_bold(
    workspace_root: Path, google: FakeGoogleFonts
) -> None:
    workspace = _workspace(workspace_root)

    path = font_file(workspace, "Bebas Neue", 700)

    assert path.name == "Bebas-Neue-700.ttf"
    assert path.read_bytes() == TTF
    asked = len(google.requests)
    font_file(workspace, "Bebas Neue", 700)
    assert len(google.requests) == asked  # the fallback is cached under the weight asked for


def test_a_family_google_does_not_have_names_the_family_and_weight(
    workspace_root: Path, google: FakeGoogleFonts
) -> None:
    with pytest.raises(FontMissingError, match=r"Nope Sans \(weight 400\) .*Google Fonts"):
        font_file(_workspace(workspace_root), "Nope Sans", 400)
    assert not (workspace_root / ".cache" / "fonts" / "Nope-Sans-400.ttf").exists()


def test_without_network_the_refusal_says_the_download_failed(workspace_root: Path) -> None:
    with pytest.raises(FontMissingError, match=r"Caveat \(weight 400\).*no network in tests"):
        font_file(_workspace(workspace_root), "Caveat", 400)


def test_an_answer_that_is_not_a_font_is_not_cached(workspace_root: Path) -> None:
    fake = FakeGoogleFonts(files={("Caveat", 400): b"<html>sign in</html>"})
    with (
        fake.client() as client,
        using_font_client(client),
        pytest.raises(FontMissingError, match="not a TrueType font"),
    ):
        font_file(_workspace(workspace_root), "Caveat", 400)
    assert not (workspace_root / ".cache" / "fonts" / "Caveat-400.ttf").exists()


@pytest.mark.parametrize("family", ["../../secrets", "Caveat/x", ""])
def test_a_family_cannot_name_a_path_outside_the_cache(
    family: str, workspace_root: Path, google: FakeGoogleFonts
) -> None:
    with pytest.raises(FontMissingError):
        font_file(_workspace(workspace_root), family, 400)
    assert google.requests == []


def test_only_regular_and_bold_are_fetched(workspace_root: Path, google: FakeGoogleFonts) -> None:
    with pytest.raises(FontMissingError, match="weight 300"):
        font_file(_workspace(workspace_root), "Bebas Neue", 300)
    assert google.requests == []


CATALOGUE = [
    metadata_family("Roboto", 2, ["100", "400", "400i", "700"]),
    metadata_family("Pacifico", 9, ["400"], category="Handwriting"),
    metadata_family("Montserrat", 1, ["400", "700"]),
    metadata_family("Noto Sans JP", 5, ["400"], isNoto=True),
    metadata_family("Noto Sans", 7, ["400", "700"], isNoto=True),
]


def test_the_catalogue_is_trimmed_to_what_the_picker_needs_by_popularity(
    workspace_root: Path,
) -> None:
    fake = FakeGoogleFonts(metadata=CATALOGUE)
    with fake.client() as client, using_font_client(client):
        found = font_catalogue(_workspace(workspace_root))

    assert found == [
        {"f": "Montserrat", "c": "Sans Serif", "p": 1, "w": [400, 700]},
        {"f": "Roboto", "c": "Sans Serif", "p": 2, "w": [100, 400, 700]},
        {"f": "Noto Sans", "c": "Sans Serif", "p": 7, "w": [400, 700]},
        {"f": "Pacifico", "c": "Handwriting", "p": 9, "w": [400]},
    ]
    cached = workspace_root / ".cache" / "fonts" / "catalogue.json"
    assert json.loads(cached.read_bytes()) == found


def test_the_catalogue_is_read_from_the_cache_for_a_week(workspace_root: Path) -> None:
    workspace = _workspace(workspace_root)
    fake = FakeGoogleFonts(metadata=CATALOGUE)
    with fake.client() as client, using_font_client(client):
        font_catalogue(workspace)
        cached = workspace_root / ".cache" / "fonts" / "catalogue.json"
        six_days = time.time() - 6 * 86400
        os.utime(cached, (six_days, six_days))
        font_catalogue(workspace)
        assert len(fake.requests) == 1

        eight_days = time.time() - 8 * 86400
        os.utime(cached, (eight_days, eight_days))
        fake.metadata = CATALOGUE[:1]
        assert [f["f"] for f in font_catalogue(workspace)] == ["Roboto"]
        assert len(fake.requests) == 2


def test_a_font_without_a_regular_weight_is_left_out(workspace_root: Path) -> None:
    """Layers draw weights 400 and 700, and Google sends neither for a light-only family."""
    workspace = _workspace(workspace_root)
    light, regular = metadata_family("Buda", 1, ["300"]), metadata_family("Lora", 2, ["400"])
    fake = FakeGoogleFonts(metadata=[light, regular])
    with fake.client() as client, using_font_client(client):
        assert [f["f"] for f in font_catalogue(workspace)] == ["Lora"]

    old = [{"f": "Buda", "c": "Display", "p": 1, "w": [300]}]
    (workspace_root / ".cache" / "fonts" / "catalogue.json").write_bytes(json.dumps(old).encode())
    assert font_catalogue(workspace) == []


def test_an_old_catalogue_is_kept_when_google_cannot_be_reached(workspace_root: Path) -> None:
    workspace = _workspace(workspace_root)
    cached = workspace_root / ".cache" / "fonts" / "catalogue.json"
    cached.parent.mkdir(parents=True)
    old = [{"f": "Roboto", "c": "Sans Serif", "p": 2, "w": [400]}]
    cached.write_bytes(json.dumps(old).encode())
    eight_days = time.time() - 8 * 86400
    os.utime(cached, (eight_days, eight_days))

    assert font_catalogue(workspace) == old


def test_no_catalogue_and_no_network_is_a_clear_refusal(workspace_root: Path) -> None:
    with pytest.raises(CatalogueUnavailableError, match=r"font catalogue.*no network in tests"):
        font_catalogue(_workspace(workspace_root))
