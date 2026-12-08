"""An order's buyer messages, filled from its listing's text for each kind (design.md,
*Buyer messages*): the extension's panel shows the text before *Insert*, and the timeline
keeps the drafts the deadlines job made. Nothing rewrites the text."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final

from etsy_listings.core.application.buyer_messages import (
    BuyerMessageError,
    Value,
    draft_buyer_message,
    reply_within_text,
)
from etsy_listings.core.config.custom_designs import (
    BuyerMessageKind,
    CustomDesignsSettings,
    quoted_extra_revision_price,
)
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import CustomPart
from etsy_listings.core.orders.samples import Sample, sample_number
from etsy_listings.core.workspace.workspace import Workspace

_TITLE_BREAK: Final = re.compile(r"\s*[,|–—-]\s+|\s+[|–—-]\s*")
"""Etsy titles run on after the product: "Custom Pet Portrait Shirt, Woodcut Dog Tee"."""


def draft(
    workspace: Workspace,
    order: CustomPart,
    kind: BuyerMessageKind,
    settings: CustomDesignsSettings,
    *,
    buyer_first_name: str | None,
) -> str | None:
    """The ``kind`` message for ``order`` from its listing's text, or ``None`` when that text
    can't be filled. The buyer's name is the order's own (plan P2), passed in."""
    listing = _listing(workspace, order.listing)
    try:
        return draft_buyer_message(
            workspace,
            kind,
            message_values(workspace, order, kind, settings, buyer_first_name=buyer_first_name),
            custom=listing.custom if listing else None,
        )
    except BuyerMessageError:
        return None


@dataclass(frozen=True)
class _Facts:
    buyer_first_name: str | None
    answers: Mapping[str, str]
    colour: str
    size: str
    revisions_left: int
    photo_problem: str | None


def message_values(
    workspace: Workspace,
    order: CustomPart,
    kind: BuyerMessageKind,
    settings: CustomDesignsSettings,
    *,
    buyer_first_name: str | None,
) -> dict[str, Value]:
    """design.md's placeholders for ``order``, and its listing's question fills from the
    buyer's answers. ``{revisions_left}`` counts what is left after the proof being sent: a
    revised proof uses one."""
    left = transitions.revisions(order, settings).free_left(sending=kind in _REVISED_PROOFS)
    facts = _Facts(
        buyer_first_name=buyer_first_name,
        answers=order.answers,
        colour=order.variant.colour,
        size=order.variant.size,
        revisions_left=left,
        photo_problem=order.photo_problem,
    )
    return _values(workspace, _listing(workspace, order.listing), facts, settings)


SAMPLE_BUYERS: Final = ("Sarah", "Dana", "Tom", "Maya", "Alex", "Priya")
"""First names a sample order's preview addresses, one per sample in turn."""

SAMPLE_PHOTO_PROBLEM: Final = "half of the face is in shadow"


def sample_values(
    workspace: Workspace,
    listing: Listing,
    sample: Sample,
    *,
    kind: BuyerMessageKind,
    settings: CustomDesignsSettings,
) -> dict[str, Value]:
    """The placeholders for ``sample`` as if a buyer had ordered it: its answers, with
    plausible values for the rest (the listing's first colour, a medium, the free revisions)."""
    free = settings.free_revisions
    facts = _Facts(
        buyer_first_name=SAMPLE_BUYERS[(sample_number(sample.id) - 1) % len(SAMPLE_BUYERS)],
        answers=sample.answers,
        colour=_colour_name(listing.colors[0]) if listing.colors else "Black",
        size="M" if "M" in listing.prices or not listing.prices else next(iter(listing.prices)),
        revisions_left=max(free - 1, 0) if kind in _REVISED_PROOFS else free,
        photo_problem=SAMPLE_PHOTO_PROBLEM,
    )
    return _values(workspace, listing, facts, settings)


def _values(
    workspace: Workspace, listing: Listing | None, facts: _Facts, settings: CustomDesignsSettings
) -> dict[str, Value]:
    questions = listing.custom.questions if listing and listing.custom else []
    answered: dict[str, Value] = {
        question.fills: facts.answers.get(question.id)
        for question in questions
        if question.type != "photo"
    }
    return answered | {
        "buyer_first_name": facts.buyer_first_name,
        "subject_name": _subject_name(facts.answers, listing),
        "product": _product(listing),
        "colour": facts.colour,
        "size": facts.size,
        "revisions_left": facts.revisions_left,
        "reply_within": reply_within_text(settings.reply_within_hours),
        "shop_name": workspace.defaults.etsy.shop_name,
        "photo_problem": facts.photo_problem,
        "extra_revision_price": quoted_extra_revision_price(settings.extra_revision_price),
    }


_REVISED_PROOFS: Final[frozenset[BuyerMessageKind]] = frozenset(
    {"revised-proof", "extra-revised-proof"}
)


def _listing(workspace: Workspace, name: str) -> Listing | None:
    try:
        return workspace.load_listing(name)
    except (OSError, ValueError):
        return None


def _colour_name(colour: str) -> str:
    return colour.replace("-", " ").replace("_", " ").title()


def _product(listing: Listing | None) -> str:
    title = listing.etsy.title.strip() if listing else ""
    return _TITLE_BREAK.split(title, maxsplit=1)[0] if title else "shirt"


def _subject_name(answers: Mapping[str, str], listing: Listing | None) -> str | None:
    """The answer to the question that fills a name (``{name}``, ``{pet_name}`` …), when the
    buyer gave one."""
    questions = listing.custom.questions if listing and listing.custom else []
    for question in questions:
        if question.type == "text" and question.fills.endswith("name"):
            return answers.get(question.id) or None
    return None
