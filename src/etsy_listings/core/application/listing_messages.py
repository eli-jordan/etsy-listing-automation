"""A custom listing's Buyer messages tab: how many other listings use each buyer message file,
the listing's placeholders, and a preview filled from its samples (customizable designs
design.md, *Buyer messages*). The files themselves are ``message_files``' work.

Which source each message uses is the listing's ``custom.messages``, saved through the
listing document like the rest of the ``custom:`` block.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace

from etsy_listings.core.application.buyer_messages import (
    BUYER_MESSAGES,
    ORDER_PLACEHOLDERS,
    Filled,
    fill_segments,
    placeholders_for,
    question_placeholders,
)
from etsy_listings.core.application.message_files import MessageFamily
from etsy_listings.core.application.orders.messages import sample_values
from etsy_listings.core.config.custom_designs import (
    BUYER_MESSAGE_KINDS,
    DEFAULT_MESSAGE_REFS,
    BuyerMessageKind,
    CustomDesignsSettings,
)
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace


def listing_family(custom: CustomListing | None) -> MessageFamily[BuyerMessageKind]:
    """The buyer message files as this listing edits them: its questions' placeholders allowed
    beside every order's."""
    return replace(BUYER_MESSAGES, placeholders=placeholders_for(custom))


def file_usage(workspace: Workspace, *, excluding: str | None = None) -> Counter[str]:
    """For each ref, how many custom listings' messages use it."""
    usage: Counter[str] = Counter()
    for name in workspace.listing_names():
        if name == excluding:
            continue
        custom = _custom_block(workspace, name)
        if custom is not None:
            usage.update(used_refs(custom))
    return usage


def used_refs(custom: CustomListing) -> set[str]:
    refs: set[str] = set()
    for kind in BUYER_MESSAGE_KINDS:
        named = custom.messages.get(kind)
        if named is None:
            refs.add(DEFAULT_MESSAGE_REFS[kind])
        elif named.ref is not None:
            refs.add(named.ref)
    return refs


def _custom_block(workspace: Workspace, name: str) -> CustomListing | None:
    try:
        listing = workspace.load_listing(name)
    except (OSError, ValueError):
        return None
    if listing.kind != "custom":
        return None
    return listing.custom or CustomListing()


@dataclass(frozen=True)
class Placeholders:
    order: dict[str, str]
    questions: dict[str, str]


def listing_placeholders(custom: CustomListing | None) -> Placeholders:
    return Placeholders(dict(ORDER_PLACEHOLDERS), question_placeholders(custom))


@dataclass(frozen=True)
class SampleOrder:
    id: str
    label: str


def sample_orders(workspace: Workspace, listing: str) -> list[SampleOrder]:
    return [SampleOrder(s.id, s.label) for s in list_samples(workspace, listing)]


@dataclass(frozen=True)
class PreviewRequest:
    kind: BuyerMessageKind
    text: str
    sample: str | None
    """A sample's id; any other id previews with each placeholder's name."""


def preview(
    workspace: Workspace,
    listing_name: str,
    request: PreviewRequest,
    *,
    settings: CustomDesignsSettings,
) -> Filled:
    """The text filled as the sample order would read it, or with each placeholder's name when
    the listing has no such sample. Refused on a placeholder this listing doesn't have."""
    listing = workspace.load_listing(listing_name)
    known = placeholders_for(listing.custom)
    for sample in list_samples(workspace, listing_name):
        if sample.id == request.sample:
            values = sample_values(workspace, listing, sample, kind=request.kind, settings=settings)
            return fill_segments(request.text, values, known=known)
    return fill_segments(request.text, _named(listing), known=known)


def _named(listing: Listing) -> dict[str, str | int | None]:
    labels = listing_placeholders(listing.custom)
    return {key: f"[{label}]" for key, label in (labels.order | labels.questions).items()}
