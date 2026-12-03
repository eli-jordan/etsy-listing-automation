"""The signed-in Etsy surface: listing writes and shop-section creation, and
for custom listings the draft, its inventory and its processing profile."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any, Protocol

from etsy_listings.core.clients.etsy.models import (
    Inventory,
    InventoryProduct,
    Listing,
    ListingImage,
    ListingProperty,
    ListingVideo,
    ProcessingProfile,
    ProductionPartner,
    ReturnPolicy,
    ShippingProfile,
    ShopSection,
    VariationImageLink,
)
from etsy_listings.core.clients.etsy.personalization import (
    EtsyPersonalizationClient,
    HttpEtsyPersonalizationClient,
    PersonalizationQuestion,
)
from etsy_listings.core.clients.etsy.shops import ShopMetadataReads
from etsy_listings.core.clients.etsy.transport import (
    HTTP_NOT_FOUND,
    EtsyApiError,
    Transport,
    results_of,
)
from etsy_listings.core.config.money import Money
from etsy_listings.core.errors import UserFacingError

HTTP_BAD_REQUEST = 400
HTTP_CONFLICT = 409

MAX_VIDEOS_TEXT = "The listing already has the maximum number of videos allowed."
"""Etsy's words for **two** different refusals (measured): a
`409` when two videos are already active, and a `400` when the listing has
spent its ten associations for the day -- on a listing holding none."""

VIDEO_SLOTS = 2
DAILY_VIDEO_ASSOCIATIONS = 10


class VideoSlotsFullError(EtsyApiError):
    def __init__(self, status_code: int = HTTP_CONFLICT, *, error: str = MAX_VIDEOS_TEXT) -> None:
        super().__init__(
            status_code,
            error=error,
            message=(
                f"Etsy refused the video ({status_code}): the listing already has "
                f"{VIDEO_SLOTS} active videos, the most it can hold."
            ),
        )


class VideoBudgetExhaustedError(EtsyApiError):
    def __init__(
        self, status_code: int = HTTP_BAD_REQUEST, *, error: str = MAX_VIDEOS_TEXT
    ) -> None:
        super().__init__(
            status_code,
            error=error,
            message=(
                f"Etsy refused the video ({status_code}): Etsy allows "
                f"{DAILY_VIDEO_ASSOCIATIONS} video uploads or re-attaches per listing in "
                f"24 hours, and this listing has used them. Etsy words this as "
                f'"{error}" whatever the listing holds. Re-run tomorrow.'
            ),
        )


def _video_refusal(exc: EtsyApiError) -> EtsyApiError:
    if exc.status_code == HTTP_CONFLICT:
        return VideoSlotsFullError(exc.status_code, error=exc.error)
    if exc.status_code == HTTP_BAD_REQUEST and "maximum number of videos" in exc.error:
        return VideoBudgetExhaustedError(exc.status_code, error=exc.error)
    return exc


VIDEO_CONTENT_TYPES = {".mp4": "video/mp4", ".mov": "video/quicktime"}
"""ADR-0045's two video types -- of Etsy's seven, the two a browser previews --
and the content type each is sent as."""

MULTI_VIDEO = {"is_multi_video": "true"}
"""On every upload and every attach. Without it Etsy's legacy mode makes
every other video on the listing `inactive` (measured)."""

BATCH_LIMIT = 100
"""Etsy's documented ceiling on `getListingsByListingIds`. Chunking is this
module's job rather than the caller's -- a workspace with 150 listings is not
a different question from one with five."""


@dataclass(frozen=True)
class ImageUpload:
    file_name: str
    contents: bytes
    rank: int
    alt_text: str = ""
    overwrite: bool = False
    listing_image_id: int | None = None


class EtsyListingClient(Protocol):
    def get_listing(
        self, listing_id: int, *, include_images: bool = False, include_videos: bool = False
    ) -> Listing | None: ...

    def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]: ...

    def update_listing(self, shop_id: int, listing_id: int, patch: dict[str, Any]) -> Listing: ...

    def upload_listing_image(
        self, shop_id: int, listing_id: int, upload: ImageUpload
    ) -> ListingImage: ...

    def upload_listing_video(
        self, shop_id: int, listing_id: int, *, file_name: str, contents: bytes
    ) -> ListingVideo: ...

    def attach_listing_video(
        self, shop_id: int, listing_id: int, video_id: int
    ) -> ListingVideo: ...

    def delete_listing_video(self, shop_id: int, listing_id: int, video_id: int) -> None: ...

    def get_listing_inventory(self, listing_id: int) -> Inventory: ...

    def update_variation_images(
        self, shop_id: int, listing_id: int, links: list[VariationImageLink]
    ) -> None: ...

    def get_listing_variation_images(
        self, shop_id: int, listing_id: int
    ) -> list[VariationImageLink]: ...

    def shipping_profiles(self, shop_id: int) -> list[ShippingProfile]: ...

    def production_partners(self, shop_id: int) -> list[ProductionPartner]: ...

    def shop_sections(self, shop_id: int) -> list[ShopSection]: ...

    def return_policies(self, shop_id: int) -> list[ReturnPolicy]: ...

    def create_shop_section(self, shop_id: int, title: str) -> ShopSection: ...


CUSTOM_PROCESSING_DAYS = (3, 7)
"""design.md, *Processing profile*: custom listings take 3 to 7 business days."""


@dataclass(frozen=True)
class DraftListing:
    """``createDraftListing``'s form, as spike 8 got it accepted. Shipping
    profile and processing profile are required for a physical listing,
    though Etsy's reference marks them optional."""

    title: str
    description: str
    price: Money
    """Major units in the shop's currency: Etsy reads an integer as whole units."""
    quantity: int
    taxonomy_id: int
    who_made: str
    when_made: str
    shipping_profile_id: int
    readiness_state_id: int
    production_partner_id: int | None = None
    """One partner: repeated form keys keep only the last (spike 8), and a
    custom listing has the one print provider. An unknown id is dropped
    without an error, so the caller checks the answer's partners."""
    return_policy_id: int | None = None
    is_supply: bool = False
    should_auto_renew: bool = False

    def form(self) -> dict[str, str]:
        form = {
            "title": self.title,
            "description": self.description,
            "price": f"{self.price.amount:.2f}",
            "quantity": str(self.quantity),
            "taxonomy_id": str(self.taxonomy_id),
            "who_made": self.who_made,
            "when_made": self.when_made,
            "is_supply": str(self.is_supply).lower(),
            "should_auto_renew": str(self.should_auto_renew).lower(),
            "shipping_profile_id": str(self.shipping_profile_id),
            "readiness_state_id": str(self.readiness_state_id),
        }
        if self.production_partner_id is not None:
            form["production_partner_ids"] = str(self.production_partner_id)
        if self.return_policy_id is not None:
            form["return_policy_id"] = str(self.return_policy_id)
        return form


@dataclass(frozen=True)
class PropertyChoice:
    property_id: int
    property_name: str
    """Required on every value, standard properties included (spike 8)."""
    value: str
    value_id: int | None = None
    """A taxonomy value id; a custom property (garment colours) has none."""
    scale_id: int | None = None


@dataclass(frozen=True)
class ProductWrite:
    sku: str
    choices: tuple[PropertyChoice, ...]
    price: Money
    quantity: int
    readiness_state_id: int
    """Required on every offering (spike 8)."""
    is_enabled: bool = True


@dataclass(frozen=True)
class InventoryWrite:
    """A listing's whole inventory. Once one ``*_on_property`` lists every
    property, each other lists all or none (spike 8)."""

    products: tuple[ProductWrite, ...]
    price_on_property: tuple[int, ...]
    sku_on_property: tuple[int, ...]
    quantity_on_property: tuple[int, ...] = ()
    readiness_state_on_property: tuple[int, ...] = ()

    def body(self) -> dict[str, Any]:
        return {
            "products": [_product_body(product) for product in self.products],
            "price_on_property": list(self.price_on_property),
            "quantity_on_property": list(self.quantity_on_property),
            "sku_on_property": list(self.sku_on_property),
            "readiness_state_on_property": list(self.readiness_state_on_property),
        }


def _product_body(product: ProductWrite) -> dict[str, Any]:
    values = []
    for choice in product.choices:
        value: dict[str, Any] = {
            "property_id": choice.property_id,
            "property_name": choice.property_name,
            "values": [choice.value],
        }
        if choice.value_id is not None:
            value["value_ids"] = [choice.value_id]
        if choice.scale_id is not None:
            value["scale_id"] = choice.scale_id
        values.append(value)
    offering = {
        "price": float(product.price.amount),
        "quantity": product.quantity,
        "is_enabled": product.is_enabled,
        "readiness_state_id": product.readiness_state_id,
    }
    return {"sku": product.sku, "property_values": values, "offerings": [offering]}


class InventoryNotReadBackError(UserFacingError, RuntimeError):
    """Etsy accepted an inventory write but reads back something else."""


Offer = tuple[tuple[tuple[int, str], ...], Money | None, int | None, int | None, bool | None]


def _written_offer(product: ProductWrite) -> Offer:
    values = tuple(sorted((c.property_id, c.value) for c in product.choices))
    return (values, product.price, product.quantity, product.readiness_state_id, product.is_enabled)


def _read_offer(product: InventoryProduct) -> Offer | None:
    """Compared by value, not value id: Etsy answers with listing-level ids
    rather than the taxonomy's (spike 8)."""
    offerings = [o for o in product.offerings if not o.is_deleted]
    if len(offerings) != 1:
        return None
    [offering] = offerings
    values = tuple(sorted((v.property_id, ",".join(v.values)) for v in product.property_values))
    price = offering.price.to_money() if offering.price is not None else None
    return (values, price, offering.quantity, offering.readiness_state_id, offering.is_enabled)


def check_read_back(listing_id: int, written: InventoryWrite, read: Inventory) -> None:
    expected = {product.sku: _written_offer(product) for product in written.products}
    actual = {p.sku or "": _read_offer(p) for p in read.products if not p.is_deleted}
    wrong = sorted(
        sku for sku in expected.keys() | actual.keys() if expected.get(sku) != actual.get(sku)
    )
    if wrong:
        raise InventoryNotReadBackError(
            f"Etsy accepted the inventory of listing {listing_id} but reads back "
            f"{len(wrong)} product(s) differently: {', '.join(wrong)}"
        )


@dataclass(frozen=True)
class AttributeWrite:
    property_id: int
    value_ids: tuple[int, ...]
    values: tuple[str, ...]


class EtsyCustomListingClient(Protocol):
    """The writes that build a custom listing, which no Printify product
    creates (ADR-0064)."""

    def create_draft_listing(self, shop_id: int, draft: DraftListing) -> Listing: ...

    def write_inventory(self, listing_id: int, inventory: InventoryWrite) -> Inventory: ...

    def get_listing_properties(
        self, shop_id: int, listing_id: int
    ) -> tuple[ListingProperty, ...]: ...

    def update_listing_property(
        self, shop_id: int, listing_id: int, attribute: AttributeWrite
    ) -> ListingProperty: ...

    def processing_profiles(self, shop_id: int) -> list[ProcessingProfile]: ...

    def create_processing_profile(
        self, shop_id: int, *, min_days: int, max_days: int
    ) -> ProcessingProfile: ...

    def delete_listing(self, listing_id: int) -> None:
        """Retire and delete call Etsy directly for a custom listing: there is
        no Printify product whose deletion cascades (ADR-0064)."""
        ...


class EtsyDeployClient(
    EtsyListingClient, EtsyCustomListingClient, EtsyPersonalizationClient, Protocol
):
    """Everything the deploy engine writes to Etsy, for both listing kinds."""


def find_processing_profile(
    profiles: Sequence[ProcessingProfile],
    min_days: int = CUSTOM_PROCESSING_DAYS[0],
    max_days: int = CUSTOM_PROCESSING_DAYS[1],
) -> ProcessingProfile | None:
    for profile in profiles:
        if (profile.readiness_state, profile.min_processing_days, profile.max_processing_days) == (
            "made_to_order",
            min_days,
            max_days,
        ):
            return profile
    return None


def ensure_processing_profile(
    client: EtsyCustomListingClient,
    shop_id: int,
    *,
    min_days: int = CUSTOM_PROCESSING_DAYS[0],
    max_days: int = CUSTOM_PROCESSING_DAYS[1],
) -> ProcessingProfile:
    """The shop's made-to-order profile for ``min_days`` to ``max_days``,
    created when it lacks one. Etsy answers 409 to a duplicate (its reference),
    so a profile another run created meanwhile is found on a second look."""
    found = find_processing_profile(client.processing_profiles(shop_id), min_days, max_days)
    if found is not None:
        return found
    try:
        return client.create_processing_profile(shop_id, min_days=min_days, max_days=max_days)
    except EtsyApiError as exc:
        if exc.status_code != HTTP_CONFLICT:
            raise
        found = find_processing_profile(client.processing_profiles(shop_id), min_days, max_days)
        if found is None:
            raise
        return found


class HttpEtsyListingClient(ShopMetadataReads):
    def __init__(self, transport: Transport) -> None:
        self._transport = transport
        self._personalization = HttpEtsyPersonalizationClient(transport)

    def get_personalization(self, listing_id: int) -> tuple[PersonalizationQuestion, ...]:
        return self._personalization.get_personalization(listing_id)

    def update_personalization(
        self, shop_id: int, listing_id: int, questions: Sequence[PersonalizationQuestion]
    ) -> tuple[PersonalizationQuestion, ...]:
        return self._personalization.update_personalization(shop_id, listing_id, questions)

    def delete_listing(self, listing_id: int) -> None:
        """Needs ``listings_d``. A listing already gone is not an error."""
        try:
            self._transport.delete(f"/v3/application/listings/{listing_id}")
        except EtsyApiError as exc:
            if exc.status_code != HTTP_NOT_FOUND:
                raise

    def get_listing(
        self, listing_id: int, *, include_images: bool = False, include_videos: bool = False
    ) -> Listing | None:
        includes = [
            name
            for name, wanted in (("Images", include_images), ("Videos", include_videos))
            if wanted
        ]
        params = {"includes": ",".join(includes)} if includes else None
        try:
            response = self._transport.get(f"/v3/application/listings/{listing_id}", params=params)
        except EtsyApiError as exc:
            if exc.status_code == HTTP_NOT_FOUND:
                return None
            raise
        return Listing.model_validate(response.json())

    def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
        """Each of ``listing_ids``' Etsy-side ``state``, one batch request per
        :data:`BATCH_LIMIT` ids; an id Etsy does not answer for is absent."""
        states: dict[int, str] = {}
        ids = list(listing_ids)
        for start in range(0, len(ids), BATCH_LIMIT):
            chunk = ids[start : start + BATCH_LIMIT]
            response = self._transport.get(
                "/v3/application/listings/batch",
                params={"listing_ids": ",".join(str(i) for i in chunk)},
            )
            for row in results_of(response.json()):
                listing = Listing.model_validate(row)
                if listing.state is not None:
                    states[listing.listing_id] = listing.state
        return states

    def get_listing_inventory(self, listing_id: int) -> Inventory:
        response = self._transport.get(f"/v3/application/listings/{listing_id}/inventory")
        return Inventory.model_validate(response.json())

    def get_listing_variation_images(
        self, shop_id: int, listing_id: int
    ) -> list[VariationImageLink]:
        """Shop-scoped, unlike every other read here: the unscoped path 404s
        for every listing (measured), so a 404 here means the listing is gone."""
        response = self._transport.get(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/variation-images"
        )
        return [VariationImageLink.model_validate(row) for row in results_of(response.json())]

    def shipping_profiles(self, shop_id: int) -> list[ShippingProfile]:
        response = self._transport.get(f"/v3/application/shops/{shop_id}/shipping-profiles")
        return [ShippingProfile.model_validate(row) for row in results_of(response.json())]

    def production_partners(self, shop_id: int) -> list[ProductionPartner]:
        response = self._transport.get(f"/v3/application/shops/{shop_id}/production-partners")
        return [ProductionPartner.model_validate(row) for row in results_of(response.json())]

    def create_draft_listing(self, shop_id: int, draft: DraftListing) -> Listing:
        response = self._transport.post(
            f"/v3/application/shops/{shop_id}/listings", data=draft.form()
        )
        return Listing.model_validate(response.json())

    def write_inventory(self, listing_id: int, inventory: InventoryWrite) -> Inventory:
        """Replace the inventory, then read it back and compare: Etsy accepts
        some writes it reads differently (ADR-0064 lifts ADR-0029's ban on this
        call for custom listings, which have no Printify product to own it)."""
        path = f"/v3/application/listings/{listing_id}/inventory"
        self._transport.request("PUT", path, json=inventory.body())
        read = self.get_listing_inventory(listing_id)
        check_read_back(listing_id, inventory, read)
        return read

    def get_listing_properties(self, shop_id: int, listing_id: int) -> tuple[ListingProperty, ...]:
        response = self._transport.get(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/properties"
        )
        return tuple(ListingProperty.model_validate(row) for row in results_of(response.json()))

    def update_listing_property(
        self, shop_id: int, listing_id: int, attribute: AttributeWrite
    ) -> ListingProperty:
        """JSON, so a value holding a comma stays one value."""
        response = self._transport.request(
            "PUT",
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/properties/"
            f"{attribute.property_id}",
            json={"value_ids": list(attribute.value_ids), "values": list(attribute.values)},
        )
        return ListingProperty.model_validate(response.json())

    def processing_profiles(self, shop_id: int) -> list[ProcessingProfile]:
        response = self._transport.get(
            f"/v3/application/shops/{shop_id}/readiness-state-definitions"
        )
        return [ProcessingProfile.model_validate(row) for row in results_of(response.json())]

    def create_processing_profile(
        self, shop_id: int, *, min_days: int, max_days: int
    ) -> ProcessingProfile:
        response = self._transport.post(
            f"/v3/application/shops/{shop_id}/readiness-state-definitions",
            data={
                "readiness_state": "made_to_order",
                "min_processing_time": str(min_days),
                "max_processing_time": str(max_days),
                "processing_time_unit": "days",
            },
        )
        return ProcessingProfile.model_validate(response.json())

    def create_shop_section(self, shop_id: int, title: str) -> ShopSection:
        response = self._transport.post(
            f"/v3/application/shops/{shop_id}/sections", data={"title": title}
        )
        return ShopSection.model_validate(response.json())

    def update_listing(self, shop_id: int, listing_id: int, patch: dict[str, Any]) -> Listing:
        body = dict(patch)
        if isinstance(body.get("image_ids"), (list, tuple)):
            # One joined string, never repeated keys (ADR-0031).
            body["image_ids"] = ",".join(str(image_id) for image_id in body["image_ids"])
        response = self._transport.patch(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}", json=body
        )
        return Listing.model_validate(response.json())

    def upload_listing_image(
        self, shop_id: int, listing_id: int, upload: ImageUpload
    ) -> ListingImage:
        """Upload at ``upload.rank`` with its alt text; Etsy has no
        image-update endpoint, so alt text is only set here."""
        file_name, contents, rank = upload.file_name, upload.contents, upload.rank
        alt_text, overwrite = upload.alt_text, upload.overwrite
        listing_image_id = upload.listing_image_id
        data: dict[str, str] = {"rank": str(rank), "alt_text": alt_text}
        if overwrite:
            data["overwrite"] = "true"
        if listing_image_id is not None:
            data["listing_image_id"] = str(listing_image_id)
        response = self._transport.post(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/images",
            data=data,
            files={"image": (file_name, contents)},
        )
        return ListingImage.model_validate(response.json())

    def upload_listing_video(
        self, shop_id: int, listing_id: int, *, file_name: str, contents: bytes
    ) -> ListingVideo:
        content_type = video_content_type(file_name)
        return self._post_video(
            shop_id,
            listing_id,
            data={"name": file_name},
            files={"video": (file_name, contents, content_type)},
        )

    def attach_listing_video(self, shop_id: int, listing_id: int, video_id: int) -> ListingVideo:
        return self._post_video(shop_id, listing_id, data={"video_id": str(video_id)})

    def _post_video(self, shop_id: int, listing_id: int, **kwargs: Any) -> ListingVideo:
        try:
            response = self._transport.post(
                f"/v3/application/shops/{shop_id}/listings/{listing_id}/videos",
                params=MULTI_VIDEO,
                **kwargs,
            )
        except EtsyApiError as exc:
            refusal = _video_refusal(exc)
            if refusal is exc:
                raise
            raise refusal from exc
        return ListingVideo.model_validate(response.json())

    def delete_listing_video(self, shop_id: int, listing_id: int, video_id: int) -> None:
        self._transport.delete(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/videos/{video_id}"
        )

    def update_variation_images(
        self, shop_id: int, listing_id: int, links: list[VariationImageLink]
    ) -> None:
        body = {
            "variation_images": [
                {
                    "property_id": link.property_id,
                    "value_id": link.value_id,
                    "image_id": link.image_id,
                }
                for link in links
            ]
        }
        self._transport.post(
            f"/v3/application/shops/{shop_id}/listings/{listing_id}/variation-images", json=body
        )


def video_content_type(file_name: str) -> str:
    """The content type a video upload is sent as, or a :class:`ValueError`
    before a byte is sent (a bad upload spends a daily association)."""
    suffix = PurePosixPath(file_name).suffix.lower()
    content_type = VIDEO_CONTENT_TYPES.get(suffix)
    if content_type is None:
        raise ValueError(f"{file_name}: a listing video is .mp4 or .mov, not {suffix!r}")
    return content_type
