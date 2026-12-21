"""Contract layer for the market search reads: paths, parameters, envelopes,
and the response shapes Etsy actually sends (features/market-seo-20260924/spec.md, *Search* and
*Stats*).

`etsy-market-listing.json` is trimmed from live responses (September 2026) rather than the
API reference alone, because three measured behaviours make the obvious
implementation wrong: titles and descriptions arrive HTML-escaped
(``Father&#39;s Day``), ``getReviewsByListing``'s ``count`` is the listing's
total however small ``limit`` is, and ``getListingsByListingIds`` answers the
whole batch with a ``404`` when a single id no longer exists.
"""

from __future__ import annotations

import httpx
import pytest

from etsy_listings.core.clients.etsy.market import HttpEtsyMarketClient
from etsy_listings.core.clients.etsy.transport import BASE_URL as ETSY_BASE_URL
from etsy_listings.core.clients.etsy.transport import EtsyApiError, Timing
from etsy_listings.core.clients.etsy.transport import Transport as EtsyTransport
from etsy_listings.core.config.secrets import EtsyAppKey

from tests.support.http import Recorder, etsy_transport, recorded

BATCH_ROW = recorded("etsy-market-listing")
"""A listing as the batch read sends it, with its shop and images."""
SEARCH_ROW = {k: v for k, v in BATCH_ROW.items() if k not in ("shop", "images")}
"""The same listing as a search sends it."""
THUMBNAIL = "https://i.etsystatic.com/il_170x135.3908130649.jpg"


def _client(handler) -> HttpEtsyMarketClient:
    return HttpEtsyMarketClient(etsy_transport(handler, bearer=None))


def _results(*rows: dict, count: int | None = None) -> dict:
    return {"count": len(rows) if count is None else count, "results": list(rows)}


# ------------------------------------------------------------ search_active


def test_a_search_asks_for_the_listings_a_us_buyer_would_see_in_relevance_order() -> None:
    seen = Recorder(_results(SEARCH_ROW))

    _client(seen).search_active("retro sunset hiking shirt")

    assert seen.path == "/v3/application/listings/active"
    assert dict(seen.params) == {
        "keywords": "retro sunset hiking shirt",
        "sort_on": "score",
        "limit": "25",
        "buyer_country": "US",
    }


def test_a_search_decodes_each_row_into_a_candidate_in_etsys_order() -> None:
    second = {**SEARCH_ROW, "listing_id": 222, "shop_id": 9}

    found = _client(Recorder(_results(SEARCH_ROW, second, count=4120))).search_active("shirt")

    assert [c.listing_id for c in found] == [1406100023, 222]
    first = found[0]
    assert first.shop_id == 20025200
    assert first.num_favorers == 6
    assert first.views == 462
    assert first.original_creation_timestamp == 1675076729
    assert first.url == "https://www.etsy.com/listing/1406100023/blue-ridge-mountains-sweatshirt"


def test_html_entities_in_titles_descriptions_and_tags_are_decoded() -> None:
    """Measured: Etsy escapes an apostrophe as ``&#39;`` in all three. Left
    in, ``father&#39;s day`` becomes a phrase no buyer has ever typed, and
    the model is shown it as buyer vocabulary."""
    [candidate] = _client(Recorder(_results(SEARCH_ROW))).search_active("hiking shirt")

    assert candidate.title == "Blue Ridge Mountains Sweatshirt, Father's Day Gift"
    assert candidate.description == "Celebrate Dad's trail days.\n\nPrinted to order."
    assert candidate.tags == ("hiking shirt", "retro sunset", "dad's gift")


OPTIONAL_FIELDS = (
    "title",
    "description",
    "tags",
    "num_favorers",
    "views",
    "original_creation_timestamp",
    "url",
)


@pytest.mark.parametrize("absence", ["missing", "null"])
def test_a_row_without_its_optional_fields_still_decodes(absence: str) -> None:
    """Etsy documents ``tags`` as defaulting to null, and a listing that was
    never viewed can carry no ``views``. One sparse row must not fail a whole
    search."""
    sparse: dict[str, object] = {"listing_id": 7, "shop_id": 8}
    if absence == "null":
        sparse |= dict.fromkeys(OPTIONAL_FIELDS)

    [candidate] = _client(Recorder(_results(sparse))).search_active("hiking shirt")

    assert candidate.title == ""
    assert candidate.description == ""
    assert candidate.tags == ()
    assert candidate.num_favorers == 0
    assert candidate.views == 0
    assert candidate.original_creation_timestamp is None
    assert candidate.url is None


def test_the_creation_time_falls_back_to_the_listings_own_when_the_original_is_absent() -> None:
    row = {"listing_id": 7, "shop_id": 8, "creation_timestamp": 1700000000}

    [candidate] = _client(Recorder(_results(row))).search_active("hiking shirt")

    assert candidate.original_creation_timestamp == 1700000000


@pytest.mark.parametrize(
    "body",
    [
        pytest.param(_results(), id="test_a_search_with_no_results_is_an_empty_list"),
        pytest.param(
            {"error": None}, id="test_a_search_body_without_the_list_envelope_reads_as_no_results"
        ),
    ],
)
def test_a_search_with_nothing_to_list_is_an_empty_list(body: dict) -> None:
    assert _client(Recorder(body)).search_active("nothing like this exists") == []


def test_a_search_can_ask_for_fewer_rows() -> None:
    seen = Recorder(_results())

    _client(seen).search_active("hiking shirt", limit=5)

    assert [r.url.params["limit"] for r in seen.requests] == ["5"]


# ----------------------------------------------------------- listings_by_ids


def _batch_of(*ids: int) -> dict[str, object]:
    return _results(*({**BATCH_ROW, "listing_id": i} for i in ids))


def _answer_batch(request: httpx.Request) -> httpx.Response:
    """Every id the batch asks for, as Etsy answers when they all exist."""
    ids = [int(i) for i in request.url.params["listing_ids"].split(",")]
    return httpx.Response(200, json=_batch_of(*ids))


def _batch_ids(seen: Recorder) -> list[str]:
    return [r.url.params["listing_ids"] for r in seen.requests]


def test_the_batch_asks_for_every_id_with_its_shop_and_images() -> None:
    seen = Recorder(_batch_of(11, 12))

    _client(seen).listings_by_ids([11, 12])

    assert seen.path == "/v3/application/listings/batch"
    assert dict(seen.params) == {"listing_ids": "11,12", "includes": "Shop,Images"}


def test_the_batch_decodes_views_shop_stats_and_the_first_images_thumbnail() -> None:
    [listing] = _client(Recorder(_batch_of(1406100023))).listings_by_ids([1406100023])

    assert listing.listing_id == 1406100023
    assert listing.views == 462
    assert listing.title == "Blue Ridge Mountains Sweatshirt, Father's Day Gift"
    assert listing.shop is not None
    assert listing.shop.shop_name == "SoulangeDesigns"
    assert listing.shop.transaction_sold_count == 5243
    assert listing.shop.review_average == 4.92
    assert listing.shop.review_count == 1852
    assert listing.thumbnail_url == THUMBNAIL


def test_the_thumbnail_is_the_first_ranked_image_whatever_order_they_arrive_in() -> None:
    row = {**BATCH_ROW, "images": list(reversed(BATCH_ROW["images"]))}

    [listing] = _client(Recorder(_results(row))).listings_by_ids([1406100023])

    assert listing.thumbnail_url == THUMBNAIL
    assert listing.image_url == "https://i.etsystatic.com/il_570xN.3908130649.jpg"


def test_a_listing_with_no_images_and_a_shop_with_no_reviews_still_decodes() -> None:
    """A shop with no reviews in the past year sends ``review_average: null``
    -- which scoring must read as *lowest*, so it has to survive decoding as
    ``None`` rather than become a zero that looks like a real rating."""
    row = {
        "listing_id": 5,
        "shop_id": 6,
        "images": [],
        "shop": {"shop_id": 6, "shop_name": "NewShop", "review_average": None},
    }

    [listing] = _client(Recorder(_results(row))).listings_by_ids([5])

    assert listing.thumbnail_url is None
    assert listing.shop is not None
    assert listing.shop.review_average is None
    assert listing.shop.review_count == 0
    assert listing.shop.transaction_sold_count == 0


def test_a_listing_without_its_shop_or_images_keys_still_decodes() -> None:
    row = {"listing_id": 5, "shop_id": 6, "shop": None, "images": None}

    [listing] = _client(Recorder(_results(row))).listings_by_ids([5])

    assert listing.shop is None
    assert listing.thumbnail_url is None


def test_more_than_a_hundred_ids_are_asked_for_in_chunks_of_a_hundred() -> None:
    seen = Recorder(_answer_batch)

    listings = _client(seen).listings_by_ids(list(range(1, 251)))

    chunks = [[int(i) for i in ids.split(",")] for ids in _batch_ids(seen)]
    assert [len(chunk) for chunk in chunks] == [100, 100, 50]
    assert chunks[0][0] == 1
    assert chunks[2][-1] == 250
    assert [listing.listing_id for listing in listings] == list(range(1, 251))


def test_no_ids_makes_no_request() -> None:
    seen = Recorder()

    assert _client(seen).listings_by_ids([]) == []
    assert seen.calls == 0, "an empty batch must not reach Etsy"


def test_a_listing_gone_since_the_search_is_dropped_rather_than_failing_the_batch() -> None:
    """Measured: one id Etsy no longer has turns the *whole* batch into a
    ``404`` naming the missing ids. A listing deactivated between the search
    and this call is ordinary, so the batch is asked again without it, and the
    listing is simply absent from the answer."""
    missing = {"error": "Not all requested listings exist. Missing listing_ids: 13."}
    seen = Recorder(httpx.Response(404, json=missing), _answer_batch)

    listings = _client(seen).listings_by_ids([11, 13, 12])

    assert _batch_ids(seen) == ["11,13,12", "11,12"]
    assert [listing.listing_id for listing in listings] == [11, 12]


def test_a_batch_whose_every_id_is_gone_is_empty() -> None:
    seen = Recorder(
        httpx.Response(
            404, json={"error": "Not all requested listings exist. Missing listing_ids: 1,2."}
        )
    )

    assert _client(seen).listings_by_ids([1, 2]) == []


def test_a_404_that_names_no_missing_ids_is_raised() -> None:
    """Only the one shape we measured is read as "some ids are gone". Any
    other 404 is a failure we do not understand, and guessing would hide it."""
    seen = Recorder(httpx.Response(404, json={"error": "Resource not found"}))

    with pytest.raises(EtsyApiError) as raised:
        _client(seen).listings_by_ids([1, 2])

    assert raised.value.status_code == 404


# -------------------------------------------------------------- review_count


def test_a_review_count_asks_for_one_review_and_reads_the_total() -> None:
    """Measured: ``count`` is the listing's total however small ``limit`` is,
    so one review's worth of payload buys the whole number."""
    seen = Recorder(_results({"listing_id": 4544769975, "rating": 5}, count=4))

    assert _client(seen).review_count(4544769975) == 4
    assert seen.path == "/v3/application/listings/4544769975/reviews"
    assert dict(seen.params) == {"limit": "1"}


def test_a_listing_with_no_reviews_counts_zero() -> None:
    assert _client(Recorder(_results())).review_count(1) == 0


def test_a_listing_gone_since_the_batch_counts_zero_reviews() -> None:
    """Measured: ``Could not find a Listing``. The same ordinary race as the
    batch's -- a listing deactivated mid-research -- and failing the whole run
    for it would block the proposal over one row it can score without."""
    gone = {"error": "Could not find a Listing with listing_id = 1"}

    assert _client(Recorder(httpx.Response(404, json=gone))).review_count(1) == 0


def test_a_review_response_without_a_count_is_refused() -> None:
    """Zero would be a guess dressed as data: it scores the listing as
    having no sales evidence at all."""
    with pytest.raises(EtsyApiError):
        _client(Recorder({"results": []})).review_count(1)


# --------------------------------------------------- retry classification
#
# features/market-seo-20260924/spec.md, *Failures*: only transient failures are retried -- 429
# (waiting at least as long as Retry-After asks), 5xx, timeouts and network
# errors -- with the Etsy transport's existing policy. Any other 4xx fails
# at once, since retrying cannot fix it.


def _retrying(seen: Recorder, slept: list[float]) -> HttpEtsyMarketClient:
    """The client on the transport's own retry policy, recording each wait in ``slept``."""
    return HttpEtsyMarketClient(
        EtsyTransport(
            EtsyAppKey("k", "s"),
            client=httpx.Client(transport=httpx.MockTransport(seen), base_url=ETSY_BASE_URL),
            timing=Timing(sleep=slept.append, random=lambda: 0.5),
        )
    )


EMPTY = httpx.Response(200, json=_results())


def test_a_429_waits_as_long_as_retry_after_asks_then_succeeds() -> None:
    slow_down = httpx.Response(429, headers={"Retry-After": "3"}, json={"error": "slow down"})
    seen, slept = Recorder(slow_down, EMPTY), []

    assert _retrying(seen, slept).search_active("hiking shirt") == []
    assert seen.calls == 2
    assert slept == [3.0]


@pytest.mark.parametrize("status", [500, 502, 503, 504])
def test_a_server_error_is_retried_with_backoff(status: int) -> None:
    seen, slept = Recorder(httpx.Response(status, text="<html>busy</html>"), EMPTY), []

    assert _retrying(seen, slept).listings_by_ids([1]) == []
    assert seen.calls == 2
    assert slept == [0.5]


def test_a_network_error_is_retried() -> None:
    seen = Recorder(httpx.ConnectError("connection reset"), EMPTY)

    assert _retrying(seen, []).review_count(1) == 0
    assert seen.calls == 2


@pytest.mark.parametrize("status", [400, 409, 422])
def test_any_other_client_error_fails_at_once(status: int) -> None:
    seen = Recorder(httpx.Response(status, json={"error": "keywords is invalid"}))

    with pytest.raises(EtsyApiError) as raised:
        _retrying(seen, []).search_active("hiking shirt")

    assert seen.calls == 1
    assert raised.value.status_code == status
    assert "keywords is invalid" in str(raised.value)


def test_a_persistent_server_error_gives_up_after_four_attempts_with_its_reason() -> None:
    seen, slept = Recorder(httpx.Response(503, json={"error": "upstream unavailable"})), []

    with pytest.raises(EtsyApiError) as raised:
        _retrying(seen, slept).search_active("hiking shirt")

    assert seen.calls == 4
    assert slept == [0.5, 1.0, 2.0]
    assert raised.value.error == "upstream unavailable"


def test_a_persistent_network_error_is_raised_after_four_attempts() -> None:
    seen = Recorder(httpx.ReadTimeout("timed out"))

    with pytest.raises(httpx.ReadTimeout):
        _retrying(seen, []).review_count(1)

    assert seen.calls == 4


def test_a_failing_batch_is_raised_not_read_as_missing_listings() -> None:
    seen = Recorder(httpx.Response(500, json={"error": "internal"}))

    with pytest.raises(EtsyApiError) as raised:
        _retrying(seen, []).listings_by_ids([1, 2])

    assert raised.value.status_code == 500


def test_a_failing_review_count_is_raised_not_read_as_zero() -> None:
    """Only a vanished listing counts zero. A refusal is a failure the run
    reports, since zero would score the listing as having no sales."""
    seen = Recorder(httpx.Response(400, json={"error": "limit is invalid"}))

    with pytest.raises(EtsyApiError):
        _retrying(seen, []).review_count(1)


def test_the_shop_s_active_listings_are_read_page_by_page() -> None:
    """``findAllActiveListingsByShop`` for the Pinterest signals (technical design, *Signals*):
    the shop's own listings with their views, favourites and first creation time."""
    seen: list[dict[str, str]] = []
    rows = [{**SEARCH_ROW, "listing_id": 4400000000 + n} for n in range(3)]

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v3/application/shops/67961328/listings/active"
        seen.append(dict(request.url.params))
        offset = int(request.url.params["offset"])
        return httpx.Response(200, json=_results(*rows[offset : offset + 2], count=3))

    client = HttpEtsyMarketClient(etsy_transport(handler, bearer=None), page_size=2)

    found = client.shop_active_listings(67961328)

    assert [c.listing_id for c in found] == [4400000000, 4400000001, 4400000002]
    assert found[0].views == SEARCH_ROW["views"]
    assert found[0].num_favorers == SEARCH_ROW["num_favorers"]
    assert seen == [{"limit": "2", "offset": "0"}, {"limit": "2", "offset": "2"}]
