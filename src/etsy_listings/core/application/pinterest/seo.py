"""A listing's Pinterest SEO variants (technical design, *The agent skills*, *Data model*; spec,
*Wording*): the ``pinterest-seo`` skill writes 3–5 titles and descriptions per listing and the
app keeps them in ``pinterest_seo``; a pin's variant is used once the pin is uploaded."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Final

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.application.pinterest.weeks import (
    DESCRIPTION_MAX,
    TITLE_MAX,
    FieldError,
)
from etsy_listings.core.pinterest.model import SeoVariant
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.listing_documents import ListingMissingError
from etsy_listings.core.workspace.workspace import Workspace

FEWEST: Final = 3
MOST: Final = 5
"""The spec's 3–5 variants per listing."""


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class NewVariant(_Model):
    title: str
    """Up to 100 characters, leading with the phrase pinners search."""
    description: str
    """Up to 500 characters."""
    keywords: tuple[str, ...] = ()
    """The phrases it targets: the bulk CSV's Keywords column."""


class SeoVariants(_Model):
    """What ``seo set`` sends: the listing's new variants, replacing every stored one."""

    variants: tuple[NewVariant, ...]


class SeoAnswer(_Model):
    ok: bool
    listing: str
    variants: tuple[SeoVariant, ...] = ()
    """Every stored variant, used ones included, in the order the skill gave them."""
    errors: tuple[FieldError, ...] = ()


def show(workspace: Workspace, listing: str) -> SeoAnswer:
    _existing(workspace, listing)
    return SeoAnswer(ok=True, listing=listing, variants=PinterestStore(workspace).seo(listing))


def replace(workspace: Workspace, listing: str, new: SeoVariants, *, now: datetime) -> SeoAnswer:
    """The listing's variants replaced by ``new``, each with a fresh id so a pin still naming an
    old one never takes a new one's words; nothing changes when any is refused."""
    _existing(workspace, listing)
    store = PinterestStore(workspace)
    errors = _refusals(new)
    if errors:
        return SeoAnswer(ok=False, listing=listing, variants=store.seo(listing), errors=errors)
    variants = tuple(
        SeoVariant(
            id=uuid.uuid4().hex[:8],
            title=v.title.strip(),
            description=v.description.strip(),
            keywords=tuple(k.strip() for k in v.keywords if k.strip()),
            created_at=now,
        )
        for v in new.variants
    )
    store.put_seo(listing, variants)
    return SeoAnswer(ok=True, listing=listing, variants=variants)


def _existing(workspace: Workspace, listing: str) -> None:
    if listing not in workspace.listing_names():
        raise ListingMissingError(listing)


def _refusals(new: SeoVariants) -> tuple[FieldError, ...]:
    """Every refusal at once, per field, as ``pin add`` answers; ``variants[1]`` is the first."""
    errors: list[FieldError] = []
    if not FEWEST <= len(new.variants) <= MOST:
        message = f"give {FEWEST} to {MOST} variants, not {len(new.variants)}"
        errors.append(FieldError(field="variants", message=message))
    for n, variant in enumerate(new.variants, start=1):
        for name, value, longest in (
            ("title", variant.title, TITLE_MAX),
            ("description", variant.description, DESCRIPTION_MAX),
        ):
            length = len(value.strip())
            if not 1 <= length <= longest:
                message = f"give a {name} of 1 to {longest} characters, not {length}"
                errors.append(FieldError(field=f"variants[{n}].{name}", message=message))
    return tuple(errors)
