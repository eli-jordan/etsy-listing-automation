"""The image a listing's AI run looks at, for readiness and the run alike.

A stock listing's is its selected design. A custom listing ("Designed per order") has no
``design:`` file, so its run looks at the newest sample proof, otherwise the style reference,
and tells every task it is a custom listing (``CustomListingNote``).
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Final

from etsy_listings.core.ai.listing_inputs import stock_design_image
from etsy_listings.core.ai.models import CustomListingNote, ListingDesign
from etsy_listings.core.application.orders.samples import PROOFS_DIR, list_samples
from etsy_listings.core.application.style_references import style_reference_file
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.workspace.workspace import Workspace

NO_DESIGN: Final = "the listing has no selected design"
NO_SAMPLE_OR_REFERENCE: Final = (
    "the listing has no sample proof or style reference; generate a sample or add a style "
    "reference on the Customisation tab"
)


def listing_design(workspace: Workspace, name: str, listing: Listing) -> ListingDesign | None:
    """What the run shows the AI, or ``None`` when there is nothing to show it."""
    if listing.kind != "custom":
        image = stock_design_image(workspace, name, listing.design)
        return None if image is None else ListingDesign(image=image)
    custom = listing.custom or CustomListing()
    image = newest_sample_proof(workspace, name) or style_reference_file(workspace, name, custom)
    if image is None:
        return None
    return ListingDesign(image=image, custom=custom_note(custom))


def no_design_reason(listing: Listing) -> str:
    return NO_SAMPLE_OR_REFERENCE if listing.kind == "custom" else NO_DESIGN


def newest_sample_proof(workspace: Workspace, name: str) -> Path | None:
    """The newest proof file across the listing's samples, the first on a tie, as the
    Variants stage shows it (``perOrder.ts``'s ``newestProof``)."""
    newest: tuple[datetime, Path] | None = None
    for made_at, path in _proof_files(workspace, name):
        if newest is None or made_at > newest[0]:
            newest = (made_at, path)
    return None if newest is None else newest[1]


def _proof_files(workspace: Workspace, name: str) -> Iterator[tuple[datetime, Path]]:
    """Every sample proof whose file is there, in sample order."""
    for sample in list_samples(workspace, name):
        folder = workspace.listing_samples_dir(name) / sample.id / PROOFS_DIR
        for proof in sample.proofs:
            path = folder / f"{proof.id}.png"
            if path.is_file():
                yield proof.made_at, path


def custom_note(custom: CustomListing) -> CustomListingNote:
    return CustomListingNote(
        style_brief=custom.brief.strip(),
        buyer_questions=tuple(q.label.strip() for q in custom.questions if q.label.strip()),
    )
