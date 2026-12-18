"""The one builder of the data an image's references read (technical design, *Layer context*).

:func:`layer_context` answers the core's ``Context`` (``src/ui/src/layers/core/types.ts``) for
one gallery entry. Every picture in it is the file's workspace-relative path, a picture value as a
layer stores it, whose file :func:`~etsy_listings.core.layers.pictures.picture_file` finds.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property
from pathlib import Path
from typing import Any

from etsy_listings.core.config.artwork import Resolved, Tone, resolve
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import CanvasMediaEntry, LayeredEntry, TemplateMediaEntry
from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.orders.samples import Sample, list_samples, preferred_proof, proof_file
from etsy_listings.core.render.config import ColourMatrixTemplate
from etsy_listings.core.workspace.file_version import image_size
from etsy_listings.core.workspace.listing_documents import Document, ListingDocuments
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.template_swatch import ColourHex
from etsy_listings.core.workspace.workspace import InvalidRefError, Workspace


def colour_name(colour: str) -> str:
    return colour.replace("-", " ").replace("_", " ").title()


@dataclass(frozen=True)
class SavedListing:
    workspace: Workspace
    name: str
    raw: Document
    """``listing.yaml`` as written, which ``{listing.raw.…}`` references read."""
    config: Listing

    def picture(self, path: Path) -> str:
        return path.relative_to(self.workspace.root).as_posix()

    def file(self, ref: str) -> Path | None:
        try:
            path = self.workspace.resolve_ref(
                ref, listing_dir=self.workspace.listing_dir(self.name)
            )
        except InvalidRefError:
            return None
        return path if path.is_file() else None

    @cached_property
    def tones(self) -> dict[str, Tone]:
        try:
            return dict(self.workspace.load_garment_profile(self.config.garment_profile).colors)
        except (ConfigLoadError, OSError, ValueError):
            return {}

    @cached_property
    def designs(self) -> dict[str, str]:
        return {
            key: self.picture(path)
            for key, ref in self.config.design.items()
            if ref is not None and (path := self.file(ref)) is not None
        }

    @cached_property
    def samples(self) -> tuple[Sample, ...]:
        if self.config.custom is None:
            return ()
        return tuple(list_samples(self.workspace, self.name))

    def sample(self, identifier: str) -> Sample | None:
        return next((sample for sample in self.samples if sample.id == identifier), None)

    @cached_property
    def sample_records(self) -> tuple[tuple[Sample, dict[str, Any]], ...]:
        return tuple((sample, _sample_base(self, sample)) for sample in self.samples)

    @cached_property
    def gallery_entries(self) -> tuple[TemplateMediaEntry, ...]:
        return tuple(e for e in self.config.media if isinstance(e, TemplateMediaEntry))

    @cached_property
    def fields_context(self) -> list[dict[str, Any]]:
        return [{"name": name, **f.model_dump()} for name, f in self.config.fields.items()]


@dataclass(frozen=True)
class _Reading:
    """One entry of one listing, being read."""

    saved: SavedListing
    entry: LayeredEntry


def find_entry(listing: str, config: Listing, entry_id: str) -> tuple[int, LayeredEntry]:
    """The mockup or canvas and its gallery position, counted from 1."""
    for position, entry in enumerate(config.media, start=1):
        if not isinstance(entry, str) and entry.id == entry_id:
            return position, entry
    raise EntryMissingError(listing, entry_id)


def layer_context(
    workspace: Workspace, listing: str, entry_id: str, *, colour_hex: ColourHex | None = None
) -> dict[str, Any]:
    """The core's ``Context``: ``listing``, ``image`` and ``fields``. Its ``image`` also has the
    scene photo's ``width`` and ``height``, the editor's canvas in pixels, where it can be read."""
    documents = ListingDocuments(workspace)
    raw = documents.read(listing)
    config = documents.validated(raw)
    _, entry = find_entry(listing, config, entry_id)
    context = entry_context(SavedListing(workspace, listing, raw, config), entry, colour_hex)
    size = scene_size(workspace, entry)
    if size is not None:
        context["image"].update(width=size[0], height=size[1])
    return context


def scene_size(workspace: Workspace, entry: LayeredEntry) -> tuple[int, int] | None:
    """The pixel size of the photo ``entry``'s scene is drawn on, or None if it can't be read. A
    canvas is its own size."""
    if isinstance(entry, CanvasMediaEntry):
        return entry.size
    try:
        config = template_state(workspace, entry.template).config
        if config is None:
            return None
        depicted = entry.colour if isinstance(config, ColourMatrixTemplate) else None
        return image_size(workspace.scene_photo(entry.template, depicted).path)
    except (OSError, ValueError):
        return None


def entry_context(
    saved: SavedListing, entry: LayeredEntry, colour_hex: ColourHex | None
) -> dict[str, Any]:
    reading = _Reading(saved, entry)
    return {
        "listing": _listing(reading),
        "image": _image(reading, colour_hex),
        "fields": saved.fields_context,
    }


def _listing(reading: _Reading) -> dict[str, Any]:
    config = reading.saved.config
    found: dict[str, Any] = {
        "name": reading.saved.name,
        "title": config.etsy.title,
        "lead": config.etsy.description.lead,
        "section": config.etsy.section,
        "designs": reading.saved.designs,
        "raw": reading.saved.raw,
    }
    design = _design(reading)
    if design is not None:
        found["design"] = design
    if config.custom is not None:
        found["questions"] = [
            {"id": q.id, "fills": q.fills, "label": q.label, "type": q.type}
            for q in config.custom.questions
        ]
        found["samples"] = [base for _sample, base in reading.saved.sample_records]
    return found


def _design(reading: _Reading) -> str | None:
    """What this mockup prints: the Python artwork resolver's pick for its colour, or on a custom
    listing its sample's preferred proof, when that is the proof it names (PR 2a: a supplied
    design wins over the core's own)."""
    entry = reading.entry
    if reading.saved.config.kind == "custom":
        return None if isinstance(entry, CanvasMediaEntry) else _printed_proof(reading.saved, entry)
    colour = None if isinstance(entry, CanvasMediaEntry) else entry.colour
    resolution = resolve(reading.saved.config.design, colour, reading.saved.tones)
    if not isinstance(resolution, Resolved):
        return None
    path = reading.saved.file(resolution.ref)
    return None if path is None else reading.saved.picture(path)


def _printed_proof(saved: SavedListing, entry: TemplateMediaEntry) -> str | None:
    choice = entry.sample
    sample = None if choice is None else saved.sample(choice.id)
    preferred = None if sample is None else preferred_proof(sample)
    if choice is None or preferred is None or preferred.id != choice.proof:
        return None
    proof = proof_file(saved.workspace, saved.name, choice)
    return saved.picture(proof) if proof.is_file() else None


def _sample_base(saved: SavedListing, sample: Sample) -> dict[str, Any]:
    """A sample as the references read it. Its only proof is its preferred one: the layer
    editor offers no other."""
    folder = saved.workspace.listing_samples_dir(saved.name) / sample.id

    def answer(value: str) -> str:
        photo = folder / value
        return saved.picture(photo) if value and photo.is_file() else value

    preferred = preferred_proof(sample)
    proofs = (
        {}
        if preferred is None
        else {preferred.id: saved.picture(folder / "proofs" / f"{preferred.id}.png")}
    )
    found: dict[str, Any] = {
        "id": sample.id,
        "label": sample.label,
        "answers": {question: answer(value) for question, value in sample.answers.items()},
        "proofs": proofs,
    }
    if preferred is not None:
        found["proof"] = proofs[preferred.id]
    return found


def _image(reading: _Reading, colour_hex: ColourHex | None) -> dict[str, Any]:
    entry = reading.entry
    image: dict[str, Any] = {}
    if isinstance(entry, CanvasMediaEntry):
        return image  # shows no colour and prints no sample: its layers say everything
    if entry.colour is not None:
        image["colour"] = entry.colour
        image["colourName"] = colour_name(entry.colour)
        hex_colour = None if colour_hex is None else colour_hex(entry.template, entry.colour)
        if hex_colour is not None:
            image["colourHex"] = hex_colour
        tone = reading.saved.tones.get(entry.colour)
        if tone is not None:
            image["tone"] = tone
    if reading.saved.config.kind == "custom" and entry.sample is not None:
        image["sample"] = {"id": entry.sample.id, "proof": entry.sample.proof}
    return image
