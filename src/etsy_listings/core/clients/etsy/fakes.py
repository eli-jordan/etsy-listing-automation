"""In-memory Etsy, for the behaviour layer."""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal, NamedTuple, override

import httpx

from etsy_listings.core.clients.etsy.listings import (
    DAILY_VIDEO_ASSOCIATIONS,
    HTTP_CONFLICT,
    VIDEO_SLOTS,
    AttributeWrite,
    DraftListing,
    EtsyCustomListingClient,
    EtsyListingClient,
    ImageUpload,
    InventoryWrite,
    VideoBudgetExhaustedError,
    VideoSlotsFullError,
    check_read_back,
    video_content_type,
)
from etsy_listings.core.clients.etsy.market import BATCH_LIMIT, EtsyMarketClient
from etsy_listings.core.clients.etsy.models import (
    ALREADY_DECODED,
    EtsyMoney,
    Inventory,
    InventoryOffering,
    InventoryProduct,
    InventoryPropertyValue,
    Listing,
    ListingImage,
    ListingProperty,
    ListingVideo,
    MarketCandidate,
    MarketListing,
    ProcessingProfile,
    ProductionPartner,
    ReturnPolicy,
    ShippingProfile,
    Shop,
    ShopSection,
    VariationImageLink,
)
from etsy_listings.core.clients.etsy.personalization import (
    EtsyPersonalizationClient,
    PersonalizationOption,
    PersonalizationQuestion,
    PersonalizationRefusedError,
)
from etsy_listings.core.clients.etsy.receipts import (
    AccountName,
    EtsyReceiptClient,
    Receipt,
    ReceiptShipment,
    ShipmentRequest,
)
from etsy_listings.core.clients.etsy.reviews import EtsyReviewClient, ShopReview
from etsy_listings.core.clients.etsy.shops import EtsyShopClient, ShopMetadataClient
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.media import MAX_IMAGES


@dataclass(frozen=True)
class GallerySlot:
    kind: Literal["image", "video"]
    id: int


@dataclass
class _Attached:
    video_id: int
    state: str
    attached: int
    """A sequence number, not a time: "attached longest" is an order."""
    anchor: int


def _videos_after(
    count: int, featured: list[_Attached], others: list[_Attached], image_count: int
) -> list[_Attached]:
    first = featured if count == 1 else []
    return [*first, *(a for a in others if max(1, min(a.anchor, image_count)) == count)]


DAY_SECONDS = 24 * 60 * 60


class _FakeShopMetadata(ShopMetadataClient):
    _sections: list[ShopSection]
    _policies: list[ReturnPolicy]
    section_calls: int
    return_policy_calls: int

    @override
    def shop_sections(self, shop_id: int) -> list[ShopSection]:
        self.section_calls += 1
        return list(self._sections)

    @override
    def return_policies(self, shop_id: int) -> list[ReturnPolicy]:
        self.return_policy_calls += 1
        return list(self._policies)


class FakeEtsyShopClient(_FakeShopMetadata, EtsyShopClient):
    """Every read `setup` makes, answered from a dict; `find_shops` matches
    whole names, ignoring case."""

    def __init__(
        self,
        shops: list[Shop] | None = None,
        *,
        owned: Shop | None = None,
        sections: list[ShopSection] | None = None,
        policies: list[ReturnPolicy] | None = None,
    ) -> None:
        self._shops = list(shops or [])
        self._owned = owned
        self._sections = list(sections or [])
        self._policies = list(policies or [])
        self.searched: list[str] = []
        self.owner_lookups: list[int] = []
        self.section_calls = 0
        self.return_policy_calls = 0

    @override
    def find_shops(self, name: str) -> list[Shop]:
        self.searched.append(name)
        return [shop for shop in self._shops if shop.shop_name.lower() == name.lower()]

    @override
    def shop_by_owner(self, user_id: int) -> Shop | None:
        self.owner_lookups.append(user_id)
        return self._owned


CAPITAL_RUN = re.compile(r"\b[A-Z]{3}")
"""Etsy's capitals filter: more than one word starting with three capitals
("JPG, PNG or HEIC") refuses the instructions (spike 8)."""

LABELED_UPLOAD_MIN_FILES = 2
UPLOADS = frozenset({"labeled_upload", "unlabeled_upload"})
"""Etsy refuses either with no ``max_allowed_files``: spike 8 for a labeled upload, the
first real custom deploy (2026-12-03) for an unlabeled one."""


def _personalization_problems(
    questions: Sequence[PersonalizationQuestion],
) -> list[tuple[str, str, str]]:
    """The refusals spike 8 measured, as Etsy words them."""
    problems: list[tuple[str, str, str]] = []
    for index, question in enumerate(questions):
        at = f"/questions/{index}"
        if len(CAPITAL_RUN.findall(question.instructions)) > 1:
            message = "more than 1 start with 3 sequential capital letters"
            problems.append((f"{at}/instructions", "all_caps", message))
        if question.question_type in UPLOADS and question.max_allowed_files is None:
            problems.append((f"{at}/validations", "array_too_short", "cannot be less than 2 items"))
        if question.question_type == "labeled_upload":
            problems.extend(_labeled_upload_problems(at, question))
    return problems


def _labeled_upload_problems(
    at: str, question: PersonalizationQuestion
) -> list[tuple[str, str, str]]:
    problems: list[tuple[str, str, str]] = []
    files = question.max_allowed_files
    if files is not None and files < LABELED_UPLOAD_MIN_FILES:
        message = "MAX_FILES validation value should be greater or equal to 2"
        problems.append(
            (f"{at}/validations", "personalization_upload_validation_bad_data", message)
        )
    if not question.options:
        problems.append((f"{at}/options", "null", "cannot be null"))
    elif files is not None and len(question.options) < files:
        problems.append((f"{at}/options", "array_too_short", f"cannot be less than {files} items"))
    return problems


def _inventory_refusal(inventory: InventoryWrite) -> str | None:
    """The inventory refusals spike 8 measured, as Etsy words them."""
    if (refusal := _linked_refusal(inventory)) is not None:
        return refusal
    if not inventory.price_on_property and len({p.price for p in inventory.products}) > 1:
        return "price must be consistent across all products"
    if not inventory.sku_on_property and len({p.sku for p in inventory.products}) > 1:
        return "sku must be consistent across all products"
    return None


def _linked_refusal(inventory: InventoryWrite) -> str | None:
    """Once one ``*_on_property`` lists every property, each other lists all or none."""
    linked = {
        "price_on_property": set(inventory.price_on_property),
        "quantity_on_property": set(inventory.quantity_on_property),
        "sku_on_property": set(inventory.sku_on_property),
        "readiness_state_on_property": set(inventory.readiness_state_on_property),
    }
    properties = {c.property_id for p in inventory.products for c in p.choices}
    if not properties or properties not in linked.values():
        return None
    count = len(properties)
    for name, ids in linked.items():
        if ids and ids != properties:
            return (
                f"{name}: unsupported number of property IDs. Supports only zero or all "
                f"{count} variation properties, as at least one *_on_property field is "
                f"linked to all {count} properties."
            )
    return None


class FakeEtsyListingClient(
    _FakeShopMetadata, EtsyListingClient, EtsyPersonalizationClient, EtsyCustomListingClient
):
    """Where Etsy's behaviour was never measured, the fake refuses with a
    :class:`ValueError` naming the gap rather than guessing, so a stage that
    comes to depend on unmeasured behaviour finds out in a test.
    """

    def __init__(
        self,
        *,
        shipping_profiles: list[ShippingProfile] | None = None,
        production_partners: list[ProductionPartner] | None = None,
        sections: list[ShopSection] | None = None,
        policies: list[ReturnPolicy] | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._clock = clock
        self.currency = "NOK"
        """The shop's: Etsy reads every price in it, whatever was meant."""
        self._processing_profiles: list[ProcessingProfile] = []
        self._next_listing_id = 4630158800
        self._value_ids: dict[tuple[int, str], int] = {}
        self.created_drafts: list[DraftListing] = []
        self.deleted_listings: list[int] = []
        self._listings: dict[int, Listing] = {}
        self._images: dict[int, list[ListingImage]] = {}
        self._known_images: dict[int, dict[int, ListingImage]] = {}
        """Every image a listing has ever had, attached or not."""
        self._inventory: dict[int, Inventory] = {}
        self._properties: dict[int, dict[int, ListingProperty]] = {}
        self.property_writes: list[tuple[int, AttributeWrite]] = []
        self._variation_images: dict[int, list[VariationImageLink]] = {}
        self._personalization: dict[int, tuple[PersonalizationQuestion, ...]] = {}
        self._next_question_id = 1463201270000
        self._shipping_profiles = list(shipping_profiles or [])
        self._production_partners = list(production_partners or [])
        self._sections = list(sections or [])
        self._policies = list(policies or [])
        self._next_image_id = 0
        self._shop_videos: dict[int, ListingVideo] = {}
        """Every video the shop has, in upload order. Etsy keeps a deleted
        video's file, which is what makes re-attaching by id possible."""
        self._videos: dict[int, list[_Attached]] = {}
        self._associations: dict[int, list[float]] = {}
        self._next_video_id = 844256000
        self._next_attach = 0
        self.video_uploads: list[bytes] = []
        """Every video upload's bytes -- what proves a move re-attached by id
        rather than re-sending the file."""
        self.video_attaches: list[int] = []
        self.updated: list[dict[str, Any]] = []
        self.uploads: list[bytes] = []
        """Every upload's bytes, in call order -- what a test checks to prove
        a re-run did *not* resend an image whose content did not change."""
        self.shipping_profile_calls = 0
        self.production_partner_calls = 0
        self.section_calls = 0
        self.created_sections: list[ShopSection] = []
        self.return_policy_calls = 0

    def seed_listing(self, listing_id: int, *, shop_id: int | None = None, **fields: Any) -> None:
        self._listings[listing_id] = Listing(listing_id=listing_id, shop_id=shop_id, **fields)
        self._images.setdefault(listing_id, [])

    def seed_video(self, listing_id: int, *, video_state: str = "active") -> ListingVideo:
        """A video already on the listing, placed as an attach would be but
        spending no budget; ``inactive`` models one a legacy-mode upload
        switched off."""
        video = self._new_video()
        attached = self._attach(listing_id, video.video_id)
        self._videos[listing_id][-1].state = video_state
        return attached.model_copy(update={"video_state": video_state})

    def seed_processing_profile(self, profile: ProcessingProfile) -> None:
        self._processing_profiles.append(profile)

    def seed_inventory(self, listing_id: int, inventory: Inventory) -> None:
        self._inventory[listing_id] = inventory

    @override
    def get_listing(
        self, listing_id: int, *, include_images: bool = False, include_videos: bool = False
    ) -> Listing | None:
        listing = self._listings.get(listing_id)
        if listing is None:
            return None
        images = tuple(self._images.get(listing_id, [])) if include_images else ()
        videos = self._listed_videos(listing_id) if include_videos else ()
        return listing.model_copy(update={"images": images, "videos": videos})

    def _listed_videos(self, listing_id: int) -> tuple[ListingVideo, ...]:
        upload_order = list(self._shop_videos)
        on_listing = sorted(
            self._videos.get(listing_id, []),
            key=lambda a: upload_order.index(a.video_id),
            reverse=True,
        )
        return tuple(
            self._shop_videos[a.video_id].model_copy(update={"video_state": a.state})
            for a in on_listing
        )

    def gallery(self, listing_id: int) -> tuple[GallerySlot, ...]:
        """The gallery as Shop Manager shows it, which the real API cannot read.
        A listing with no images shows no video: that case was not measured."""
        images = self._images.get(listing_id, [])
        active = sorted(
            (a for a in self._videos.get(listing_id, []) if a.state == "active"),
            key=lambda a: a.attached,
        )
        featured, others = active[:1], active[1:]
        slots: list[GallerySlot] = []
        for count, image in enumerate(images, start=1):
            slots.append(GallerySlot("image", image.listing_image_id))
            shown = _videos_after(count, featured, others, len(images))
            slots.extend(GallerySlot("video", a.video_id) for a in shown)
        return tuple(slots)

    @override
    def listing_states(self, listing_ids: Sequence[int]) -> dict[int, str]:
        """Seeded ids that carry a state; like the real batch read, others are absent."""
        states: dict[int, str] = {}
        for listing_id in listing_ids:
            listing = self._listings.get(listing_id)
            if listing is not None and listing.state is not None:
                states[listing_id] = listing.state
        return states

    @override
    def get_listing_inventory(self, listing_id: int) -> Inventory:
        return self._inventory.get(listing_id, Inventory())

    @override
    def get_listing_variation_images(
        self, shop_id: int, listing_id: int
    ) -> list[VariationImageLink]:
        return list(self._variation_images.get(listing_id, []))

    @override
    def shipping_profiles(self, shop_id: int) -> list[ShippingProfile]:
        self.shipping_profile_calls += 1
        return list(self._shipping_profiles)

    @override
    def production_partners(self, shop_id: int) -> list[ProductionPartner]:
        self.production_partner_calls += 1
        return list(self._production_partners)

    @override
    def create_shop_section(self, shop_id: int, title: str) -> ShopSection:
        next_id = max((section.shop_section_id for section in self._sections), default=0) + 1
        section = ShopSection(shop_section_id=next_id, title=title)
        self._sections.append(section)
        self.created_sections.append(section)
        return section

    @override
    def update_listing(self, shop_id: int, listing_id: int, patch: dict[str, Any]) -> Listing:
        self.updated.append(dict(patch))
        image_ids = patch.get("image_ids")
        if image_ids is not None:
            self._set_image_ids(listing_id, list(image_ids))
        fields = {
            key: value
            for key, value in patch.items()
            if key != "image_ids" and key in Listing.model_fields
        }
        self._listings[listing_id] = self._listings[listing_id].model_copy(update=fields)
        return self._listings[listing_id].model_copy(update={"images": ()})

    def _set_image_ids(self, listing_id: int, image_ids: list[int]) -> None:
        known = self._known_images.setdefault(listing_id, {})
        if not image_ids and self._images.get(listing_id):
            raise ValueError(f"Etsy will not empty listing {listing_id} of its images")
        if any(image_id not in known for image_id in image_ids):
            raise EtsyApiError(
                400, error="There was a problem with /images : That ListingImage does not exist."
            )
        kept = set(image_ids)
        self._variation_images[listing_id] = [
            link for link in self._variation_images.get(listing_id, []) if link.image_id in kept
        ]
        self._images[listing_id] = [known[image_id] for image_id in image_ids]

    @override
    def upload_listing_image(
        self, shop_id: int, listing_id: int, upload: ImageUpload
    ) -> ListingImage:
        contents, rank = upload.contents, upload.rank
        alt_text, overwrite = upload.alt_text, upload.overwrite
        listing_image_id = upload.listing_image_id
        replacing = overwrite and listing_image_id is not None
        if not replacing and len(self._images.get(listing_id, [])) >= MAX_IMAGES:
            raise EtsyApiError(
                400,
                error=(
                    f"Listings are only allowed {MAX_IMAGES} images. "
                    "Please delete a ListingImage before trying to upload another."
                ),
            )
        self.uploads.append(contents)
        self._next_image_id += 1
        image = ListingImage(
            listing_image_id=self._next_image_id,
            rank=rank,
            alt_text=alt_text,
            url_570xN=f"https://fake-etsy.test/{self._next_image_id}_570xN.jpg",
        )
        self._known_images.setdefault(listing_id, {})[image.listing_image_id] = image
        images = self._images.setdefault(listing_id, [])
        if overwrite and listing_image_id is not None:
            for index, existing in enumerate(images):
                if existing.listing_image_id == listing_image_id:
                    images[index] = image
                    return image
        images.append(image)
        return image

    @override
    def upload_listing_video(
        self, shop_id: int, listing_id: int, *, file_name: str, contents: bytes
    ) -> ListingVideo:
        video_content_type(file_name)
        self._admit_video(listing_id)
        self.video_uploads.append(contents)
        return self._attach(listing_id, self._new_video().video_id)

    def _new_video(self) -> ListingVideo:
        self._next_video_id += 1
        video = ListingVideo(
            video_id=self._next_video_id,
            video_state="active",
            width=1440,
            height=1440,
            video_url=f"https://fake-etsy.test/videos/{self._next_video_id}/vid_v1.mp4",
            thumbnail_url=(
                f"https://fake-etsy.test/videos/{self._next_video_id}/listing_thumbnail_v1.jpg"
            ),
        )
        self._shop_videos[video.video_id] = video
        return video

    @override
    def attach_listing_video(self, shop_id: int, listing_id: int, video_id: int) -> ListingVideo:
        if video_id not in self._shop_videos:
            raise ValueError(f"unmeasured: attaching video {video_id}, which this shop never had")
        attached = self._videos.get(listing_id, [])
        if any(a.video_id == video_id and a.state == "active" for a in attached):
            raise ValueError(f"unmeasured: attaching video {video_id}, already active here")
        self._admit_video(listing_id)
        self.video_attaches.append(video_id)
        self._videos[listing_id] = [a for a in attached if a.video_id != video_id]
        return self._attach(listing_id, video_id)

    @override
    def delete_listing_video(self, shop_id: int, listing_id: int, video_id: int) -> None:
        attached = self._videos.get(listing_id, [])
        if not any(a.video_id == video_id for a in attached):
            raise ValueError(f"unmeasured: deleting video {video_id}, which is not on the listing")
        self._videos[listing_id] = [a for a in attached if a.video_id != video_id]

    def _admit_video(self, listing_id: int) -> None:
        """A full listing, then the day's budget; Etsy's own order is unmeasured."""
        attached = self._videos.get(listing_id, [])
        if sum(a.state == "active" for a in attached) >= VIDEO_SLOTS:
            raise VideoSlotsFullError
        now = self._clock()
        recent = [t for t in self._associations.get(listing_id, []) if now - t < DAY_SECONDS]
        if len(recent) >= DAILY_VIDEO_ASSOCIATIONS:
            raise VideoBudgetExhaustedError
        self._associations[listing_id] = [*recent, now]

    def _attach(self, listing_id: int, video_id: int) -> ListingVideo:
        self._next_attach += 1
        self._videos.setdefault(listing_id, []).append(
            _Attached(
                video_id=video_id,
                state="active",
                attached=self._next_attach,
                anchor=len(self._images.get(listing_id, [])),
            )
        )
        return self._shop_videos[video_id].model_copy(update={"video_state": "active"})

    @override
    def update_variation_images(
        self, shop_id: int, listing_id: int, links: list[VariationImageLink]
    ) -> None:
        self._variation_images[listing_id] = list(links)

    @override
    def create_draft_listing(self, shop_id: int, draft: DraftListing) -> Listing:
        """An unknown production partner is dropped without an error, as Etsy
        does (spike 8)."""
        profile = self._profile(draft.readiness_state_id)
        self._next_listing_id += 1
        partners = tuple(
            p
            for p in self._production_partners
            if p.production_partner_id == draft.production_partner_id
        )
        self.seed_listing(
            self._next_listing_id,
            shop_id=shop_id,
            state="draft",
            title=draft.title,
            description=draft.description,
            who_made=draft.who_made,
            when_made=draft.when_made,
            is_supply=draft.is_supply,
            should_auto_renew=draft.should_auto_renew,
            shipping_profile_id=draft.shipping_profile_id,
            return_policy_id=draft.return_policy_id,
            readiness_state_id=draft.readiness_state_id,
            processing_min=profile.min_processing_days,
            processing_max=profile.max_processing_days,
            production_partners=partners,
        )
        self.created_drafts.append(draft)
        return self._listings[self._next_listing_id]

    @override
    def delete_listing(self, listing_id: int) -> None:
        self.deleted_listings.append(listing_id)
        self._listings.pop(listing_id, None)

    def _profile(self, readiness_state_id: int) -> ProcessingProfile:
        for profile in self._processing_profiles:
            if profile.readiness_state_id == readiness_state_id:
                return profile
        raise ValueError(f"unmeasured: processing profile {readiness_state_id} the shop lacks")

    @override
    def processing_profiles(self, shop_id: int) -> list[ProcessingProfile]:
        return list(self._processing_profiles)

    @override
    def create_processing_profile(
        self, shop_id: int, *, min_days: int, max_days: int
    ) -> ProcessingProfile:
        """A duplicate is a 409, as Etsy's reference documents (not measured)."""
        days = (min_days, max_days)
        if any(
            (p.min_processing_days, p.max_processing_days) == days
            for p in self._processing_profiles
            if p.readiness_state == "made_to_order"
        ):
            raise EtsyApiError(HTTP_CONFLICT, error="A matching definition already exists")
        profile = ProcessingProfile(
            readiness_state_id=max(
                (p.readiness_state_id for p in self._processing_profiles), default=0
            )
            + 1,
            readiness_state="made_to_order",
            min_processing_days=min_days,
            max_processing_days=max_days,
        )
        self._processing_profiles.append(profile)
        return profile

    @override
    def write_inventory(self, listing_id: int, inventory: InventoryWrite) -> Inventory:
        """Replaced whole and read back. Values get listing-level ids, not the
        taxonomy's, and prices are read in the shop's currency (spike 8)."""
        if listing_id not in self._listings:
            raise ValueError(f"unmeasured: inventory for listing {listing_id}, which is not seeded")
        if (refusal := _inventory_refusal(inventory)) is not None:
            raise EtsyApiError(400, error=refusal)
        self._inventory[listing_id] = Inventory(
            products=tuple(
                InventoryProduct(
                    sku=product.sku,
                    property_values=tuple(
                        InventoryPropertyValue(
                            property_id=choice.property_id,
                            property_name=choice.property_name,
                            value_ids=(self._value_id(choice.property_id, choice.value),),
                            values=(choice.value,),
                        )
                        for choice in product.choices
                    ),
                    offerings=(
                        InventoryOffering(
                            quantity=product.quantity,
                            is_enabled=product.is_enabled,
                            price=EtsyMoney(
                                amount=product.price.minor_units,
                                divisor=100,
                                currency_code=self.currency,
                            ),
                            readiness_state_id=product.readiness_state_id,
                        ),
                    ),
                )
                for product in inventory.products
            ),
            price_on_property=inventory.price_on_property,
            quantity_on_property=inventory.quantity_on_property,
            sku_on_property=inventory.sku_on_property,
        )
        read = self.get_listing_inventory(listing_id)
        check_read_back(listing_id, inventory, read)
        return read

    @override
    def get_listing_properties(self, shop_id: int, listing_id: int) -> tuple[ListingProperty, ...]:
        return tuple(self._properties.get(listing_id, {}).values())

    @override
    def update_listing_property(
        self, shop_id: int, listing_id: int, attribute: AttributeWrite
    ) -> ListingProperty:
        """Etsy's documented refusals: a value per value id, and no parentheses."""
        if listing_id not in self._listings:
            raise ValueError(f"unmeasured: a property on listing {listing_id}, which is not seeded")
        if not attribute.value_ids or len(attribute.value_ids) != len(attribute.values):
            raise EtsyApiError(400, error="value_ids and values must be the same length")
        if any(c in value for value in attribute.values for c in "()"):
            raise EtsyApiError(400, error="values may not contain parentheses")
        written = ListingProperty(
            property_id=attribute.property_id,
            value_ids=attribute.value_ids,
            values=attribute.values,
        )
        self._properties.setdefault(listing_id, {})[attribute.property_id] = written
        self.property_writes.append((listing_id, attribute))
        return written

    def _value_id(self, property_id: int, value: str) -> int:
        return self._value_ids.setdefault((property_id, value), 61857884540 + len(self._value_ids))

    @override
    def get_personalization(self, listing_id: int) -> tuple[PersonalizationQuestion, ...]:
        return self._personalization.get(listing_id, ())

    @override
    def update_personalization(
        self, shop_id: int, listing_id: int, questions: Sequence[PersonalizationQuestion]
    ) -> tuple[PersonalizationQuestion, ...]:
        """Replace every question, each with new question and option ids, as
        Etsy does on every write."""
        if listing_id not in self._listings:
            raise ValueError(f"unmeasured: personalizing listing {listing_id}, which is not seeded")
        if problems := _personalization_problems(questions):
            raise PersonalizationRefusedError.from_problems(400, problems)
        written = tuple(
            question.model_copy(
                update={
                    "question_id": self._new_question_id(),
                    "options": tuple(
                        PersonalizationOption(option_id=self._new_question_id(), label=o.label)
                        for o in question.options
                    ),
                }
            )
            for question in questions
        )
        self._personalization[listing_id] = written
        return written

    def _new_question_id(self) -> int:
        self._next_question_id += 2
        return self._next_question_id


RECEIPT_NOT_FOUND = "Could not find a Shop Receipt"


def shipped_receipt(
    receipt: Receipt, shipment: ShipmentRequest, *, at: int, shipping_id: int | None = None
) -> Receipt:
    """``receipt`` once tracking is posted, as Etsy answered spike 2's order: Completed and
    shipped, with the shipment recorded."""
    shipped = ReceiptShipment(
        receipt_shipping_id=shipping_id,
        carrier_name=shipment.carrier_name,
        tracking_code=shipment.tracking_code,
        shipment_notification_timestamp=at,
    )
    return receipt.model_copy(
        update={
            "status": "Completed",
            "is_shipped": True,
            "updated_timestamp": at,
            "shipments": (*receipt.shipments, shipped),
        }
    )


class FakeEtsyReceiptClient(EtsyReceiptClient):
    """A shop's receipts, seeded by a test. Posting tracking does what it did
    to spike 2's order: the receipt is Completed and shipped, with the
    shipment recorded; a receipt outside the shop is a 404."""

    def __init__(self, *, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._receipts: dict[tuple[int, int], Receipt] = {}
        self._next_shipment_id = 1538062933000
        self.shipments_sent: list[tuple[int, ShipmentRequest]] = []
        self._names: dict[int, AccountName] = {}
        self.users_asked: list[int] = []
        self.refuse_users = False
        """Answer a buyer's name with the 403 a token without ``email_r`` gets."""

    def seed_receipt(self, shop_id: int, receipt: Receipt) -> None:
        self._receipts[(shop_id, receipt.receipt_id)] = receipt

    def seed_user(self, user_id: int, *, first_name: str, last_name: str = "") -> None:
        full = f"{first_name} {last_name}".strip()
        self._names[user_id] = AccountName(first=first_name, full=full)

    def receipt(self, shop_id: int, receipt_id: int) -> Receipt:
        return self._receipts[(shop_id, receipt_id)]

    @override
    def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]:
        """Newest first, as Etsy lists them; ``since`` is inclusive."""
        changed = [
            receipt
            for (shop, _), receipt in self._receipts.items()
            if shop == shop_id and (receipt.updated_timestamp or 0) >= since
        ]
        return sorted(changed, key=lambda r: r.created_timestamp or 0, reverse=True)

    @override
    def get_receipt(self, shop_id: int, receipt_id: int) -> Receipt:
        receipt = self._receipts.get((shop_id, receipt_id))
        if receipt is None:
            raise EtsyApiError(404, error=RECEIPT_NOT_FOUND)
        return receipt

    @override
    def buyer_name(self, user_id: int) -> AccountName:
        if self.refuse_users:
            raise EtsyApiError(403, error="Missing required scope: email_r")
        self.users_asked.append(user_id)
        return self._names.get(user_id, AccountName(first=None, full=None))

    @override
    def create_receipt_shipment(
        self, shop_id: int, receipt_id: int, shipment: ShipmentRequest
    ) -> Receipt:
        self._next_shipment_id += 1
        receipt = shipped_receipt(
            self.get_receipt(shop_id, receipt_id),
            shipment,
            at=int(self._clock()),
            shipping_id=self._next_shipment_id,
        )
        self._receipts[(shop_id, receipt_id)] = receipt
        self.shipments_sent.append((receipt_id, shipment))
        return receipt


class FakeEtsyReviewClient(EtsyReviewClient):
    """A shop's reviews, seeded by a test."""

    def __init__(self) -> None:
        self.reviews: dict[int, list[ShopReview]] = {}
        self.calls: list[tuple[int, int]] = []

    def seed_review(self, shop_id: int, review: ShopReview) -> None:
        self.reviews.setdefault(shop_id, []).append(review)

    @override
    def reviews_since(self, shop_id: int, since: int) -> list[ShopReview]:
        self.calls.append((shop_id, since))
        return [r for r in self.reviews.get(shop_id, []) if (r.created_timestamp or 0) >= since]


MarketMethod = Literal["search_active", "listings_by_ids", "review_count", "shop_active_listings"]


class MarketCall(NamedTuple):
    method: MarketMethod
    argument: object


def market_listing(listing_id: int, **fields: Any) -> MarketListing:
    defaults: dict[str, Any] = {
        "shop_id": 1000 + listing_id,
        "title": f"Listing {listing_id}",
        "url": f"https://www.etsy.test/listing/{listing_id}",
        "original_creation_timestamp": 1_700_000_000,
    }
    return MarketListing(listing_id=listing_id, **(defaults | fields))


def rate_limited() -> EtsyApiError:
    """What the real client raises once a 429 has outlasted the retries."""
    return EtsyApiError(429, error="You have exceeded your quota")


def server_error(status: int = 503) -> EtsyApiError:
    """What the real client raises once a 5xx has outlasted the retries."""
    return EtsyApiError(status, error="upstream unavailable")


def network_error() -> httpx.TransportError:
    """What the real client lets through once a dropped connection has
    outlasted the retries: the transport error itself."""
    return httpx.ConnectError("connection reset by peer")


@dataclass
class _Failure:
    method: MarketMethod
    error: Exception
    times: int
    argument: object | None


class FakeEtsyMarketClient(EtsyMarketClient):
    """The Etsy market, answered from what a test seeded. Every call, failed
    ones included, lands in :attr:`calls`; injected failures are what the
    real client raises after its retries. Thread-safe."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._listings: dict[int, MarketListing] = {}
        self._reviews: dict[int, int] = {}
        self._searches: dict[str, list[int]] = {}
        self._failures: list[_Failure] = []
        self.calls: list[MarketCall] = []

    def seed_listing(self, listing: MarketListing, *, reviews: int = 0) -> None:
        with self._lock:
            self._listings[listing.listing_id] = listing
            self._reviews[listing.listing_id] = reviews

    def seed_search(self, query: str, listing_ids: Sequence[int]) -> None:
        """What ``query`` finds, best first; seed each id with :meth:`seed_listing`."""
        with self._lock:
            self._searches[query] = list(listing_ids)

    def fail(
        self,
        method: MarketMethod,
        error: Exception,
        *,
        times: int = 1,
        argument: object | None = None,
    ) -> None:
        """Make the next ``times`` calls to ``method`` raise ``error`` --
        only those asking about ``argument``, when one is given."""
        with self._lock:
            self._failures.append(_Failure(method, error, times, argument))

    def count(self, method: MarketMethod) -> int:
        with self._lock:
            return sum(1 for call in self.calls if call.method == method)

    @override
    def search_active(self, query: str, *, limit: int = 25) -> list[MarketCandidate]:
        self._record("search_active", query)
        with self._lock:
            ids = self._searches.get(query, [])[:limit]
            return [
                MarketCandidate.model_validate(
                    self._listings[i].model_dump(include=set(MarketCandidate.model_fields)),
                    context=ALREADY_DECODED,
                )
                for i in ids
            ]

    @override
    def listings_by_ids(self, ids: Sequence[int]) -> list[MarketListing]:
        wanted = list(ids)
        found: list[MarketListing] = []
        for start in range(0, len(wanted), BATCH_LIMIT):
            chunk = tuple(wanted[start : start + BATCH_LIMIT])
            self._record("listings_by_ids", chunk)
            with self._lock:
                found.extend(self._listings[i] for i in chunk if i in self._listings)
        return found

    @override
    def review_count(self, listing_id: int) -> int:
        self._record("review_count", listing_id)
        with self._lock:
            return self._reviews.get(listing_id, 0)

    @override
    def shop_active_listings(self, shop_id: int) -> list[MarketCandidate]:
        """Every seeded listing of ``shop_id``."""
        self._record("shop_active_listings", shop_id)
        with self._lock:
            return [
                MarketCandidate.model_validate(
                    listing.model_dump(include=set(MarketCandidate.model_fields)),
                    context=ALREADY_DECODED,
                )
                for listing in self._listings.values()
                if listing.shop_id == shop_id
            ]

    def _record(self, method: MarketMethod, argument: object) -> None:
        with self._lock:
            self.calls.append(MarketCall(method, argument))
            for failure in self._failures:
                if failure.method != method or failure.times <= 0:
                    continue
                if failure.argument is not None and failure.argument != argument:
                    continue
                failure.times -= 1
                raise failure.error
