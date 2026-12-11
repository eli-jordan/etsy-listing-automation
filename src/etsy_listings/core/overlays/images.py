"""Which file an overlay shows: the one resolver the render stage, the scene preview and
validation share (technical design, *Resolving an overlay's image*)."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.overlays import Overlay, OverlayImage
from etsy_listings.core.config.sample_choice import SampleChoice
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.orders.samples import list_samples, proof_file
from etsy_listings.core.workspace.workspace import InvalidRefError, Workspace

_REMEDY = "Choose another image or remove the Polaroid."


def _gone(problem: str) -> Blocked:
    return Blocked(f"the Polaroid's {problem}. {_REMEDY}")


def _sample_photo(
    workspace: Workspace, listing: str, listing_cfg: Listing, sample_id: str
) -> Path | Blocked:
    """The photo the sample's answers name now, so a replaced photo is followed."""
    sample = next((s for s in list_samples(workspace, listing) if s.id == sample_id), None)
    if sample is None:
        return _gone(f"photo came from sample {sample_id}, which was removed")
    questions = listing_cfg.custom.questions if listing_cfg.custom is not None else []
    answer = next((sample.answers.get(q.id) for q in questions if q.type == "photo"), None)
    path = workspace.listing_samples_dir(listing) / sample_id / answer if answer else None
    if path is None or not path.is_file():
        return _gone(f"photo came from sample {sample_id}, which has no photo")
    return path


def _sample_proof(workspace: Workspace, listing: str, choice: SampleChoice) -> Path | Blocked:
    path = proof_file(workspace, listing, choice)
    if path.is_file():
        return path
    if not (workspace.listing_samples_dir(listing) / choice.id).is_dir():
        return _gone(f"proof came from sample {choice.id}, which was removed")
    return _gone(f"proof came from sample {choice.id}, which no longer has proof {choice.proof}")


def _file(workspace: Workspace, listing: str, ref: str) -> Path | Blocked:
    try:
        path = workspace.resolve_ref(ref, listing_dir=workspace.listing_dir(listing))
    except InvalidRefError as exc:
        return _gone(f"image, {ref}, is not a file in the workspace: {exc.detail}")
    return path if path.is_file() else _gone(f"image, {ref}, is missing")


def resolve_overlay_image(
    workspace: Workspace, listing: str, listing_cfg: Listing, image: OverlayImage
) -> Path | Blocked:
    """The file ``image`` names, or why there is none in the spec's words (*When an image
    can't be made*). A proof is the plain proof, not the cut-out a mockup prints. Returns no
    hash: validation runs on every listing read and must not read the file."""
    if image.sample_photo is not None:
        return _sample_photo(workspace, listing, listing_cfg, image.sample_photo)
    if image.sample_proof is not None:
        return _sample_proof(workspace, listing, image.sample_proof)
    assert image.ref is not None  # OverlayImage holds exactly one source
    return _file(workspace, listing, image.ref)


def resolve_overlay_images(
    workspace: Workspace, listing: str, listing_cfg: Listing, overlays: Sequence[Overlay]
) -> list[Path] | Blocked:
    """Each overlay's file in paint order, or the first that can't be drawn."""
    files = []
    for overlay in overlays:
        found = resolve_overlay_image(workspace, listing, listing_cfg, overlay.image)
        if isinstance(found, Blocked):
            return found
        files.append(found)
    return files
