"""Each layer asset id as the URL ``/api/files`` serves it from (technical design, *Layer
context*: pictures are asset ids with a URL for the browser)."""

from __future__ import annotations

import pytest

from etsy_listings.server.api.layers import asset_url


@pytest.mark.parametrize(
    ("asset", "url"),
    [
        ("designs/take-a-hike.png", "/api/files/designs/shop/take-a-hike"),
        (
            "listings/foo/samples/s1/photo 1.jpg",
            "/api/files/listings/foo/samples%2Fs1%2Fphoto%201.jpg",
        ),
        ("common-media/charts/care.png", "/api/files/common-media/shop/charts%2Fcare.png"),
    ],
)
def test_a_listing_file_a_shared_picture_or_a_design_has_a_url(asset: str, url: str) -> None:
    assert asset_url(asset) == url


@pytest.mark.parametrize("asset", ["somewhere/else.png", "designs/sub/x.png", "designs/x.jpg"])
def test_a_file_no_route_serves_has_none(asset: str) -> None:
    assert asset_url(asset) is None
