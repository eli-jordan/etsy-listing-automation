"""Contract layer for the signed-in Etsy surface the stages and editor use:
payload shape, shop-section creation, both `image_ids` encodings, and the two asymmetric reads
(`GET .../listings/{id}` works, `GET .../shops/{shop}/listings/{id}` 404s;
the images endpoint 404s for every id, valid or invented).

`etsy-listing.json` is transcribed from a real response recorded on
2026-09-10 (docs/research/printify-etsy-integration.md, "Phase 3 recon"), including
the parts that make the naive implementation wrong: the comma-separated
`image_ids` encoding versus the repeated-key one that destroys images.
"""

from __future__ import annotations

import httpx
import pytest

from etsy_listings.core.clients.etsy.listings import (
    HttpEtsyListingClient,
    ImageUpload,
    VideoBudgetExhaustedError,
    VideoSlotsFullError,
)
from etsy_listings.core.clients.etsy.models import VariationImageLink
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.errors import UserFacingError

from tests.support.http import Recorder, etsy_transport, recorded

LISTING_ID = 4572550919
SHOP_ID = 67961328
SHOP = f"/v3/application/shops/{SHOP_ID}"
LISTING_PAYLOAD = recorded("etsy-listing")


def _client(handler) -> HttpEtsyListingClient:
    return HttpEtsyListingClient(etsy_transport(handler))


def _results(*results: dict) -> dict:
    return {"count": len(results), "results": list(results)}


# ------------------------------------------------------- create_shop_section


def test_a_shop_section_is_created_with_etsys_form_body() -> None:
    seen = Recorder({"shop_section_id": 44, "title": "Trail Gear"})

    section = _client(seen).create_shop_section(SHOP_ID, "Trail Gear")

    assert (seen.method, seen.path) == ("POST", f"{SHOP}/sections")
    assert seen.content_type.startswith("application/x-www-form-urlencoded")
    assert seen.last.content == b"title=Trail+Gear"
    assert section.shop_section_id == 44
    assert section.title == "Trail Gear"


# --------------------------------------------------------------- get_listing


def test_a_listing_is_read_from_the_unscoped_path() -> None:
    """The shop-scoped path 404s on GET -- only the unscoped single-listing
    read works (docs/research/printify-etsy-integration.md)."""
    seen = Recorder(LISTING_PAYLOAD)

    listing = _client(seen).get_listing(LISTING_ID)

    assert seen.path == f"/v3/application/listings/{LISTING_ID}"
    assert listing is not None
    assert listing.title == "OUR COPY - written by the tool, must survive republish"


def test_a_listings_escaped_copy_is_decoded_once() -> None:
    """Measured on a live listing: Etsy answers ``Don&#39;t`` for the
    ``Don't`` this tool wrote. Left in, every apostrophe reads as drift against
    the last apply. A seller's literal ``&amp;`` arrives as ``&amp;amp;``, so
    decoding twice would corrupt it."""
    payload = {
        **LISTING_PAYLOAD,
        "title": "NaN Don&#39;t Count On It",
        "description": "NaN&#39;s reputation. R&amp;amp;D approved.",
        "tags": ["don&#39;t count"],
    }

    listing = _client(Recorder(payload)).get_listing(LISTING_ID)

    assert listing is not None
    assert listing.title == "NaN Don't Count On It"
    assert listing.description == "NaN's reputation. R&amp;D approved."
    assert listing.tags == ("don't count",)


# ------------------------------------------------------------ listing_states


def test_states_are_read_in_one_batch_request() -> None:
    """The listings UI asks about every listing at once. One request with a
    comma-separated `listing_ids`, not one per id -- which is the only reason
    the status badge can be resolved on every page load."""
    seen = Recorder(
        _results(
            {**LISTING_PAYLOAD, "listing_id": 111, "state": "active"},
            {**LISTING_PAYLOAD, "listing_id": 222, "state": "draft"},
        )
    )

    states = _client(seen).listing_states([111, 222])

    assert seen.calls == 1
    assert seen.path == "/v3/application/listings/batch"
    assert seen.params.get("listing_ids") == "111,222"
    assert states == {111: "active", 222: "draft"}


def test_an_id_etsy_does_not_answer_for_is_absent_rather_than_guessed_at() -> None:
    """ "We could not find out" and "it is still a draft" are different facts,
    and only the caller knows which way to resolve the difference."""
    seen = Recorder(_results({**LISTING_PAYLOAD, "listing_id": 111, "state": "active"}))

    assert _client(seen).listing_states([111, 999]) == {111: "active"}


def test_more_ids_than_the_batch_limit_are_chunked() -> None:
    """Etsy caps `getListingsByListingIds` at 100. Chunking is the client's
    job -- a workspace with 150 listings is not a different question from one
    with five."""
    seen = Recorder(_results())

    _client(seen).listing_states(list(range(1, 151)))

    sent = [r.url.params["listing_ids"].split(",") for r in seen.requests]
    assert [len(ids) for ids in sent] == [100, 50]


def test_no_ids_asks_nothing() -> None:
    seen = Recorder()

    assert _client(seen).listing_states([]) == {}
    assert seen.calls == 0, "an empty id list must not reach the network"


def test_a_missing_listing_is_none_not_an_error() -> None:
    seen = Recorder(httpx.Response(404, json={"error": "Listing not found."}))

    assert _client(seen).get_listing(LISTING_ID) is None


def test_who_made_when_made_is_supply_and_partners_round_trip() -> None:
    listing = _client(Recorder(LISTING_PAYLOAD)).get_listing(LISTING_ID)

    assert listing is not None
    assert (listing.who_made, listing.when_made, listing.is_supply) == (
        "someone_else",
        "made_to_order",
        False,
    )
    assert [p.partner_name for p in listing.production_partners] == ["The Print Provider"]


IMAGE_URL = "https://i.etsystatic.com/12345678/r/il/abcdef/1/il_570xN.8503331196.jpg"


def test_includes_images_asks_for_the_images_param() -> None:
    images = [
        {
            "listing_image_id": 8503331196,
            "rank": 1,
            "alt_text": "Black, flat lay",
            "url_570xN": IMAGE_URL,
        },
        {"listing_image_id": 8503331086, "rank": 2, "alt_text": ""},
    ]
    seen = Recorder({**LISTING_PAYLOAD, "images": images})

    listing = _client(seen).get_listing(LISTING_ID, include_images=True)

    assert seen.params.get("includes") == "Images"
    assert listing is not None
    assert [(i.listing_image_id, i.rank) for i in listing.images] == [
        (8503331196, 1),
        (8503331086, 2),
    ]
    # ADR-0038: the deploy review's "On Etsy now" column reads this for a draft.
    assert listing.images[0].url_570xN == IMAGE_URL
    assert listing.images[1].url_570xN is None, "absent on this image, same as any other field"


def test_a_listing_with_no_images_requested_has_an_empty_tuple() -> None:
    listing = _client(Recorder(LISTING_PAYLOAD)).get_listing(LISTING_ID)

    assert listing is not None
    assert listing.images == ()


def test_images_is_null_not_omitted_when_not_requested() -> None:
    """Measured: the real API sends ``"images": null``, not an absent key, on
    a call without ``includes=Images``. A missing key falls back to the
    field's own default tuple; an explicit ``null`` does not, and every
    `etsy_listing` re-plan of an already-published listing calls `get_listing`
    this way (no `include_images`) -- so this shape broke every second run
    against a real listing until the model was taught to fold it."""
    listing = _client(Recorder({**LISTING_PAYLOAD, "images": None})).get_listing(LISTING_ID)

    assert listing is not None
    assert listing.images == ()


# -------------------------------------------------------------- update_listing


def test_update_patches_the_shop_scoped_path_with_only_what_changed() -> None:
    seen = Recorder(LISTING_PAYLOAD)

    _client(seen).update_listing(SHOP_ID, LISTING_ID, {"title": "New title"})

    assert (seen.method, seen.path) == ("PATCH", f"{SHOP}/listings/{LISTING_ID}")
    assert seen.body == {"title": "New title"}


def test_update_returns_the_patched_listing() -> None:
    listing = _client(Recorder(LISTING_PAYLOAD)).update_listing(SHOP_ID, LISTING_ID, {"title": "x"})

    assert listing.listing_id == LISTING_ID


def test_image_ids_are_sent_as_one_comma_separated_value_never_repeated_keys() -> None:
    """The sharp edge, measured: repeated `image_ids` keys answer `200` and
    destroy every image but one. Comma-separated is the only safe encoding."""
    seen = Recorder(LISTING_PAYLOAD)

    _client(seen).update_listing(SHOP_ID, LISTING_ID, {"image_ids": [111, 222, 333]})

    assert seen.body["image_ids"] == "111,222,333"


# --------------------------------------------------------- upload_listing_image


def test_upload_posts_multipart_with_rank_and_alt_text() -> None:
    seen = Recorder(
        httpx.Response(
            201, json={"listing_image_id": 8503578806, "rank": 1, "alt_text": "Black, flat lay"}
        )
    )

    image = _client(seen).upload_listing_image(
        SHOP_ID,
        LISTING_ID,
        ImageUpload(
            file_name="flat-lay-black.png",
            contents=b"\x89PNG-bytes",
            rank=1,
            alt_text="Black, flat lay",
        ),
    )

    assert (seen.method, seen.path) == ("POST", f"{SHOP}/listings/{LISTING_ID}/images")
    assert seen.content_type.startswith("multipart/form-data")
    assert image.listing_image_id == 8503578806


def test_overwrite_replaces_in_place_at_an_occupied_rank() -> None:
    """Measured: `overwrite: true` at rank 1 against three existing images
    leaves the count and the other ranks untouched, minting a new id at rank
    1 rather than colliding with what was there."""
    seen = Recorder(httpx.Response(201, json={"listing_image_id": 8503578806, "rank": 1}))

    _client(seen).upload_listing_image(
        SHOP_ID,
        LISTING_ID,
        ImageUpload(
            file_name="flat-lay-black.png",
            contents=b"\x89PNG-bytes",
            rank=1,
            overwrite=True,
            listing_image_id=8503331196,
        ),
    )

    form = dict(seen.params) | seen.body
    assert form["overwrite"] == "true"
    assert form["listing_image_id"] == "8503331196"


# -------------------------------------------------------------- get_listing_inventory


def test_inventory_reads_the_colour_property_and_its_values() -> None:
    payload = {
        "products": [
            {
                "product_id": 1,
                "sku": "auto-1",
                "property_values": [
                    {
                        "property_id": 513,
                        "property_name": "Comfort Colors® Colors",
                        "value_ids": [50135267836],
                        "values": ["Black"],
                    },
                    {
                        "property_id": 514,
                        "property_name": "Clothing sizes",
                        "value_ids": [100],
                        "values": ["S"],
                    },
                ],
                "offerings": [{"offering_id": 1, "quantity": 999, "is_enabled": True}],
            }
        ]
    }

    inventory = _client(Recorder(payload)).get_listing_inventory(LISTING_ID)

    colour = next(p for p in inventory.products[0].property_values if p.property_id == 513)
    assert (colour.value_ids, colour.values) == ((50135267836,), ("Black",))


# --------------------------------------------------------- variation images

LINK = {"property_id": 513, "value_id": 50135267836, "image_id": 8503331196}


def test_update_variation_images_posts_the_triples_to_the_shop_scoped_path() -> None:
    seen = Recorder(_results())

    _client(seen).update_variation_images(SHOP_ID, LISTING_ID, [VariationImageLink(**LINK)])

    assert (seen.method, seen.path) == (
        "POST",
        f"{SHOP}/listings/{LISTING_ID}/variation-images",
    )
    assert seen.body["variation_images"] == [LINK]


def test_an_empty_list_clears_the_links() -> None:
    """Measured: an empty array is a `200` that clears every link, not a
    no-op. Turning the feature off is a write."""
    seen = Recorder(_results())

    _client(seen).update_variation_images(SHOP_ID, LISTING_ID, [])

    assert seen.body["variation_images"] == []


def test_get_listing_variation_images_reads_the_value_string_back() -> None:
    """The read carries the value string alongside each id, so
    `value_id -> value -> slug` comes free with it -- the inventory read is
    needed only to build a link, never to compare one.

    The path is asserted here and not only in the write's test: this read is
    shop-scoped, unlike every other read in this client, and the version that
    left `shop_id` out 404'd for every listing while looking exactly like
    "no links yet".
    """
    seen = Recorder(_results({**LINK, "value": "Black"}))

    links = _client(seen).get_listing_variation_images(SHOP_ID, LISTING_ID)

    assert (seen.method, seen.path) == ("GET", f"{SHOP}/listings/{LISTING_ID}/variation-images")
    assert links[0].value == "Black"
    assert links[0].image_id == 8503331196


def test_a_listing_with_no_links_reads_as_an_empty_count() -> None:
    """Measured on the shop-scoped path: a listing that has never had
    `updateVariationImages` called on it answers `200` with `count: 0`, the
    same envelope as every other list read here. The unscoped path's blanket
    `404` was once mistaken for this state, which is why it is pinned."""
    assert _client(Recorder(_results())).get_listing_variation_images(SHOP_ID, LISTING_ID) == []


def test_a_missing_listing_raises_rather_than_reading_as_no_links() -> None:
    """The other half of the same fix: with the path correct, a `404` is the
    listing being gone, and flattening it to `[]` would report a deleted
    listing as one whose swatches simply are not set."""
    seen = Recorder(httpx.Response(404, json={"error": "Listing not found."}))

    with pytest.raises(EtsyApiError):
        _client(seen).get_listing_variation_images(SHOP_ID, LISTING_ID)


# --------------------------------------------------- shipping profiles & partners


def test_shipping_profiles_are_read_from_the_shop_scoped_path() -> None:
    seen = Recorder(
        _results(
            {
                "shipping_profile_id": 314944410819,
                "title": "Standard: Monster Digital, T-Shirt",
                "origin_country_iso": "US",
            }
        )
    )

    profiles = _client(seen).shipping_profiles(SHOP_ID)

    assert seen.path == f"{SHOP}/shipping-profiles"
    assert profiles[0].title == "Standard: Monster Digital, T-Shirt"


def test_production_partners_are_read_from_the_shop_scoped_path() -> None:
    seen = Recorder(_results(*LISTING_PAYLOAD["production_partners"]))

    partners = _client(seen).production_partners(SHOP_ID)

    assert seen.path == f"{SHOP}/production-partners"
    assert partners[0].partner_name == "The Print Provider"


def test_shop_sections_are_also_reachable_over_the_signed_in_connection() -> None:
    """Unscoped, and duplicated from `EtsyShopClient` on purpose: the run
    context that resolves a listing carries only `EtsyListingClient`
    (decision 2), not a second client just to reach two unscoped reads over
    the same transport."""
    seen = Recorder(_results({"shop_section_id": 44, "title": "Retro Tees"}))

    sections = _client(seen).shop_sections(SHOP_ID)

    assert seen.path == f"{SHOP}/sections"
    assert sections[0].title == "Retro Tees"


def test_return_policies_are_also_reachable_over_the_signed_in_connection() -> None:
    seen = Recorder(
        _results(
            {
                "return_policy_id": 1513785862328,
                "accepts_returns": True,
                "accepts_exchanges": True,
                "return_deadline": 30,
            }
        )
    )

    policies = _client(seen).return_policies(SHOP_ID)

    assert seen.path == f"{SHOP}/policies/return"
    assert policies[0].describe() == "returns and exchanges within 30 days"


# ------------------------------------------------------------------ videos
#
# `etsy-video.json` and every error text below are transcribed from the video recon of
# 2026-09-25 (features/etsy-listing-20260910/spec.md decision 9), against `duke-java-developer`'s
# draft and the throwaway "ZZ video probe" draft.

VIDEO_PAYLOAD = recorded("etsy-video")
VIDEO_CREATED = httpx.Response(201, json=VIDEO_PAYLOAD)
VIDEOS = f"{SHOP}/listings/{LISTING_ID}/videos"

MAX_VIDEOS = "The listing already has the maximum number of videos allowed."


def test_images_and_videos_are_composed_into_one_includes_param() -> None:
    """Two `includes` keys would leave Etsy to pick one; the client joins
    them into the single comma-separated value the recon read with."""
    videos = [VIDEO_PAYLOAD, {**VIDEO_PAYLOAD, "video_id": 1, "video_state": "inactive"}]
    seen = Recorder({**LISTING_PAYLOAD, "images": [], "videos": videos})

    listing = _client(seen).get_listing(LISTING_ID, include_images=True, include_videos=True)

    assert seen.params.get_list("includes") == ["Images,Videos"]
    assert listing is not None
    assert [(v.video_id, v.video_state) for v in listing.videos] == [
        (844256454, "active"),
        (1, "inactive"),
    ], "an inactive video stays in the list, and so in the model (decision 9)"
    video = listing.videos[0]
    assert (video.width, video.height) == (1440, 1440)
    assert video.thumbnail_url == VIDEO_PAYLOAD["thumbnail_url"]
    assert video.video_url == VIDEO_PAYLOAD["video_url"]


def test_videos_alone_asks_for_videos_alone() -> None:
    seen = Recorder({**LISTING_PAYLOAD, "videos": [VIDEO_PAYLOAD]})

    _client(seen).get_listing(LISTING_ID, include_videos=True)

    assert seen.params.get_list("includes") == ["Videos"]


def test_videos_is_null_when_not_requested_and_reads_as_empty() -> None:
    """The same `null`-not-omitted shape `images` has, for the same reason."""
    listing = _client(Recorder({**LISTING_PAYLOAD, "videos": None})).get_listing(LISTING_ID)

    assert listing is not None
    assert listing.videos == ()


def test_a_video_upload_is_multipart_with_the_multi_video_flag() -> None:
    """Without `is_multi_video=true` Etsy's legacy mode makes every other
    video on the listing `inactive` (measured) -- so no upload may omit it."""
    seen = Recorder(VIDEO_CREATED)

    video = _client(seen).upload_listing_video(
        SHOP_ID, LISTING_ID, file_name="size-guide.mp4", contents=b"\x00\x00\x00\x18ftypmp42"
    )

    assert (seen.method, seen.path) == ("POST", VIDEOS)
    assert seen.params.get_list("is_multi_video") == ["true"]
    assert seen.body == {"name": "size-guide.mp4"}
    assert seen.files == {"video": ("size-guide.mp4", "video/mp4", b"\x00\x00\x00\x18ftypmp42")}
    assert (video.video_id, video.video_state) == (844256454, "active")


def test_a_mov_upload_is_sent_as_quicktime() -> None:
    seen = Recorder(VIDEO_CREATED)

    _client(seen).upload_listing_video(
        SHOP_ID, LISTING_ID, file_name="Close Up.MOV", contents=b"moov"
    )

    assert seen.files["video"][1] == "video/quicktime"


def test_a_file_that_is_neither_mp4_nor_mov_is_refused_before_sending() -> None:
    """ADR-0045 allows only the two a browser previews; anything else reaching
    the client is a caller's bug, and sending it would spend an association."""
    seen = Recorder(VIDEO_CREATED)

    with pytest.raises(ValueError, match="webm"):
        _client(seen).upload_listing_video(
            SHOP_ID, LISTING_ID, file_name="clip.webm", contents=b"x"
        )
    assert seen.calls == 0


def test_a_video_is_re_attached_by_id_with_the_multi_video_flag_and_no_file() -> None:
    """Etsy keeps a deleted video's file, so moving one costs no bytes: the
    same POST with `video_id` instead of a file (decision 9)."""
    seen = Recorder(VIDEO_CREATED)

    video = _client(seen).attach_listing_video(SHOP_ID, LISTING_ID, 844256454)

    assert (seen.method, seen.path) == ("POST", VIDEOS)
    assert seen.params.get_list("is_multi_video") == ["true"]
    assert seen.content_type.startswith("application/x-www-form-urlencoded")
    assert seen.last.content == b"video_id=844256454"
    assert video.video_state == "active"


def test_a_video_is_deleted_from_the_shop_scoped_path() -> None:
    seen = Recorder(httpx.Response(204))

    result = _client(seen).delete_listing_video(SHOP_ID, LISTING_ID, 844256464)

    assert (seen.method, seen.path) == ("DELETE", f"{VIDEOS}/844256464")
    assert result is None


def _refusing(status: int, error: str) -> Recorder:
    return Recorder(httpx.Response(status, json={"error": error}))


def _upload(client: HttpEtsyListingClient) -> None:
    client.upload_listing_video(SHOP_ID, LISTING_ID, file_name="a.mp4", contents=b"x")


def _attach(client: HttpEtsyListingClient) -> None:
    client.attach_listing_video(SHOP_ID, LISTING_ID, 844256454)


@pytest.mark.parametrize("send", [_upload, _attach], ids=["upload", "attach"])
def test_the_daily_budget_400_is_reworded_into_what_it_is(send) -> None:
    """Measured on a listing holding **no** videos: the eleventh association
    within 24 h, upload or re-attach alike, answers `400` with the same text
    a full listing gets. Shown verbatim it would send the seller looking for
    videos that are not there."""
    seen = _refusing(400, MAX_VIDEOS)

    with pytest.raises(VideoBudgetExhaustedError) as caught:
        send(_client(seen))

    assert isinstance(caught.value, UserFacingError), "one listing reported, not a batch ended"
    assert isinstance(caught.value, EtsyApiError)
    assert caught.value.status_code == 400
    message = str(caught.value)
    assert "10" in message
    assert "24 hours" in message
    assert "per listing" in message
    assert seen.calls == 1


@pytest.mark.parametrize("send", [_upload, _attach], ids=["upload", "attach"])
def test_a_full_listing_409_is_its_own_error(send) -> None:
    """Measured: a third upload with `is_multi_video=true` against two active
    videos answers `409`, after the bytes had been sent."""
    with pytest.raises(VideoSlotsFullError) as caught:
        send(_client(_refusing(409, MAX_VIDEOS)))

    assert not isinstance(caught.value, VideoBudgetExhaustedError)
    assert caught.value.status_code == 409
    assert "2" in str(caught.value)


def test_any_other_400_stays_etsys_own_words() -> None:
    with pytest.raises(EtsyApiError) as caught:
        _attach(_client(_refusing(400, "Invalid video_id.")))

    assert not isinstance(caught.value, (VideoBudgetExhaustedError, VideoSlotsFullError))
    assert caught.value.error == "Invalid video_id."


def test_a_non_video_upload_500_is_sent_once_and_not_retried() -> None:
    """A PNG renamed `.mp4` is a bare `500 Server Error` (measured). A 5xx on
    a POST may have landed, so the 429-only retry rule holds here too: a
    resend would be a second association spent."""
    seen = _refusing(500, "Server Error")

    with pytest.raises(EtsyApiError) as caught:
        _upload(_client(seen))

    assert caught.value.status_code == 500
    assert seen.calls == 1


def test_an_upload_refused_with_429_is_retried() -> None:
    seen = Recorder(httpx.Response(429, json={"error": "Too many requests"}), VIDEO_CREATED)

    _upload(_client(seen))

    assert seen.calls == 2
