"""The fonts and stickers the image editor draws with (technical design, *Fonts*, *Stickers*,
*API*). Google Fonts is faked at the HTTP layer; the stickers are the bundled Fluent Emoji set."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.layers.fonts import using_font_client

from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family

TTF = PACIFICO.read_bytes()


@pytest.fixture
def google() -> Iterator[FakeGoogleFonts]:
    fake = FakeGoogleFonts(
        files={("Pacifico", 400): TTF},
        metadata=[
            metadata_family("Pacifico", 9, ["400"], category="Handwriting"),
            metadata_family("Montserrat", 1, ["400", "400i", "700"]),
        ],
    )
    with fake.client() as client, using_font_client(client):
        yield fake


class TestFonts:
    def test_the_catalogue_is_trimmed_and_cached(
        self, client: TestClient, google: FakeGoogleFonts, workspace_root: Path
    ) -> None:
        first = client.get("/api/fonts/catalogue")
        second = client.get("/api/fonts/catalogue")

        assert first.status_code == 200
        assert (
            first.json()
            == second.json()
            == [
                {"f": "Montserrat", "c": "Sans Serif", "p": 1, "w": [400, 700]},
                {"f": "Pacifico", "c": "Handwriting", "p": 9, "w": [400]},
            ]
        )
        assert len(google.requests) == 1
        assert (workspace_root / ".cache" / "fonts" / "catalogue.json").is_file()

    def test_no_catalogue_without_network_is_a_502(self, client: TestClient) -> None:
        response = client.get("/api/fonts/catalogue")

        assert response.status_code == 502
        assert "no network in tests" in response.json()["detail"]

    def test_a_font_file_is_fetched_once_and_served_as_ttf(
        self, client: TestClient, google: FakeGoogleFonts, workspace_root: Path
    ) -> None:
        first = client.get("/api/fonts/file", params={"family": "Pacifico", "weight": 400})
        second = client.get("/api/fonts/file", params={"family": "Pacifico", "weight": 400})

        assert first.status_code == second.status_code == 200
        assert first.content == second.content == TTF
        assert first.headers["content-type"] == "font/ttf"
        assert len(google.requests) == 2  # the CSS and the file, once
        assert (workspace_root / ".cache" / "fonts" / "Pacifico-400.ttf").read_bytes() == TTF

    def test_a_font_google_does_not_have_is_a_404(
        self, client: TestClient, google: FakeGoogleFonts
    ) -> None:
        response = client.get("/api/fonts/file", params={"family": "Nope Sans", "weight": 400})

        assert response.status_code == 404
        assert "Nope Sans (weight 400)" in response.json()["detail"]

    def test_a_font_without_network_is_a_502(self, client: TestClient) -> None:
        response = client.get("/api/fonts/file", params={"family": "Caveat", "weight": 700})

        assert response.status_code == 502

    def test_only_regular_and_bold_are_asked_for(self, client: TestClient) -> None:
        response = client.get("/api/fonts/file", params={"family": "Caveat", "weight": 300})

        assert response.status_code == 422


class TestStickers:
    def test_the_list_names_each_bundled_sticker_with_its_ref_and_url(
        self, client: TestClient
    ) -> None:
        response = client.get("/api/stickers")

        assert response.status_code == 200
        stickers = response.json()
        assert len(stickers) == 34
        assert {
            "src": "sticker:fluent/red_heart",
            "label": "red heart",
            "url": "/api/stickers/fluent/red_heart.svg",
        } in stickers

    def test_a_sticker_is_served_as_svg(self, client: TestClient) -> None:
        response = client.get("/api/stickers/fluent/red_heart.svg")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("image/svg+xml")
        assert response.content.lstrip().startswith(b"<svg")

    @pytest.mark.parametrize(
        "path", ["fluent/nope.svg", "nope/red_heart.svg", "fluent/LICENSE.svg", "fluent/..%2F.svg"]
    )
    def test_an_unknown_sticker_is_a_404(self, client: TestClient, path: str) -> None:
        assert client.get(f"/api/stickers/{path}").status_code == 404
