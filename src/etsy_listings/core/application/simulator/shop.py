"""What a fake buyer can buy: the workspace's deployed listings, with the sizes and colours
their last deploy put on Etsy, and a custom listing's questions."""

from __future__ import annotations

from dataclasses import dataclass

from etsy_listings.core.config.custom_listing import QuestionType
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_inventory import AppliedEtsyInventory
from etsy_listings.core.engine.stages.etsy_personalization import recorded_questions
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class Question:
    id: str
    type: QuestionType
    label: str
    required: bool
    options: tuple[str, ...]
    max_length: int | None
    etsy_id: int | None
    """The id Etsy gave the question at the last deploy; None if no deploy recorded one."""


@dataclass(frozen=True)
class Variant:
    colour: str
    """Printify's name, as Etsy shows it on the receipt."""
    size: str


@dataclass(frozen=True)
class ShopListing:
    name: str
    title: str
    etsy_listing_id: int
    variants: tuple[Variant, ...]
    questions: tuple[Question, ...]
    custom: bool = True
    """A custom listing, designed per order; else a stock design Printify makes as listed."""


class NoSuchListingError(MissingError):
    def __init__(self, name: str) -> None:
        super().__init__(f"{name!r} is not a deployed listing in the simulator's workspace")


def shop_listings(workspace: Workspace) -> list[ShopListing]:
    """Every listing with an Etsy listing id, by name: custom and stock alike."""
    found = (_shop_listing(workspace, name) for name in workspace.listing_names())
    return [listing for listing in found if listing is not None]


def custom_listings(workspace: Workspace) -> list[ShopListing]:
    """Every ``kind: custom`` listing with an Etsy listing id, by name."""
    return [listing for listing in shop_listings(workspace) if listing.custom]


def shop_listing(workspace: Workspace, name: str) -> ShopListing:
    listing = next((found for found in shop_listings(workspace) if found.name == name), None)
    if listing is None:
        raise NoSuchListingError(name)
    return listing


def _shop_listing(workspace: Workspace, name: str) -> ShopListing | None:
    try:
        loaded = workspace.load_listing(name)
    except (OSError, ValueError):
        return None
    etsy_id, _ = remote_ids(workspace, name)
    if etsy_id is None:
        return None
    if loaded.custom is None:
        return ShopListing(
            name=name,
            title=loaded.etsy.title or name,
            etsy_listing_id=etsy_id,
            variants=_variants(workspace, name) or _listed_variants(workspace, loaded),
            questions=(),
            custom=False,
        )
    etsy_ids: dict[str, int] = {}
    for etsy_question, recorded in sorted(recorded_questions(workspace, name).items()):
        etsy_ids[recorded.question] = etsy_question
    questions = tuple(
        Question(
            id=q.id,
            type=q.type,
            label=q.label,
            required=q.required,
            options=tuple(q.options),
            max_length=q.text_limit,
            etsy_id=etsy_ids.get(q.id),
        )
        for q in loaded.custom.questions
    )
    return ShopListing(
        name=name,
        title=loaded.etsy.title or name,
        etsy_listing_id=etsy_id,
        variants=_variants(workspace, name),
        questions=questions,
    )


def _variants(workspace: Workspace, name: str) -> tuple[Variant, ...]:
    lock = Lockfile.read(workspace.lock_file(name))
    applied = lock.parse_applied_for("etsy_inventory", AppliedEtsyInventory) if lock else None
    if applied is None:
        return ()
    return tuple(Variant(colour=offer.colour, size=offer.size) for offer in applied.offers)


def _listed_variants(workspace: Workspace, loaded: Listing) -> tuple[Variant, ...]:
    """A stock listing Printify publishes has no Etsy inventory of the app's: its colours and
    its garment's sizes, as Printify names them."""
    try:
        sizes = workspace.load_garment_profile(loaded.garment_profile).sizes
    except (OSError, ValueError):
        return ()
    colours = [c.replace("-", " ").title() for c in loaded.colors]
    return tuple(Variant(colour=c, size=size) for c in colours for size in sizes)
