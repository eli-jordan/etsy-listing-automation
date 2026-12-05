"""Contract layer for a shop's reviews: ``getReviewsByShop`` page by page, with only the app
key, against the fake that the follow-ups sync's tests use."""

from __future__ import annotations

import httpx

from etsy_listings.core.clients.etsy.fakes import FakeEtsyReviewClient
from etsy_listings.core.clients.etsy.reviews import HttpEtsyReviewClient, ShopReview

from tests.support.http import etsy_transport

SHOP_ID = 67961328
SINCE = 1796217700


def _review(transaction_id: int, created: int) -> dict:
    """A ``TransactionReview`` as Etsy's reference lists it, buyer fields absent."""
    return {
        "shop_id": SHOP_ID,
        "listing_id": 4400000001,
        "transaction_id": transaction_id,
        "rating": 5,
        "review": "Fits great, the print is crisp.",
        "language": "en",
        "create_timestamp": created,
        "created_timestamp": created,
        "update_timestamp": created,
        "updated_timestamp": created,
    }


def test_reviews_are_read_page_by_page_since_a_time() -> None:
    seen: list[dict[str, str]] = []
    rows = [_review(5100000000 + n, SINCE + n) for n in range(3)]

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/v3/application/shops/{SHOP_ID}/reviews"
        seen.append(dict(request.url.params))
        offset = int(request.url.params["offset"])
        return httpx.Response(200, json={"count": 3, "results": rows[offset : offset + 2]})

    client = HttpEtsyReviewClient(etsy_transport(handler, bearer=None), page_size=2)

    found = client.reviews_since(SHOP_ID, SINCE)

    assert [r.transaction_id for r in found] == [5100000000, 5100000001, 5100000002]
    assert found[0] == ShopReview(
        transaction_id=5100000000,
        listing_id=4400000001,
        rating=5,
        review="Fits great, the print is crisp.",
        created_timestamp=SINCE,
    )
    assert seen == [
        {"min_created": str(SINCE), "limit": "2", "offset": "0"},
        {"min_created": str(SINCE), "limit": "2", "offset": "2"},
    ]


def test_a_shop_with_no_reviews_reads_empty() -> None:
    client = HttpEtsyReviewClient(
        etsy_transport(lambda _: httpx.Response(200, json={"count": 0, "results": []}), bearer=None)
    )

    assert client.reviews_since(SHOP_ID, SINCE) == []


def test_the_fake_keeps_reviews_since_the_time_asked() -> None:
    fake = FakeEtsyReviewClient()
    fake.seed_review(SHOP_ID, ShopReview(transaction_id=1, rating=4, created_timestamp=SINCE - 1))
    fake.seed_review(SHOP_ID, ShopReview(transaction_id=2, rating=5, created_timestamp=SINCE))

    assert [r.transaction_id for r in fake.reviews_since(SHOP_ID, SINCE)] == [2]
