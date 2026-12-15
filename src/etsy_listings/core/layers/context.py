"""The one builder of the data an image's references read (technical design, *Layer context*).

:func:`layer_context` answers the core's ``Context`` (``src/ui/src/layers/core/types.ts``) for
one gallery entry. Every picture in it is an **asset id**, the file's workspace-relative path,
and :attr:`LayerContext.assets` maps each to its file: the server turns them into URLs for the
editor, the render stage hands them to the Node renderer as paths.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from etsy_listings.core.config.artwork import Resolved, Tone, resolve
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.layers.files import EntryMissingError
from etsy_listings.core.orders.samples import Sample, list_samples, proof_file
from etsy_listings.core.workspace.listing_documents import Document, ListingDocuments
from etsy_listings.core.workspace.workspace import InvalidRefError, Workspace

ColourHex = Callable[[str, str], str | None]
"""``(template, colour)`` → the garment's shade on that template's photo, or ``None``."""


@dataclass(frozen=True)
class LayerContext:
    context: dict[str, Any]
    """The core's ``Context``: ``listing``, ``image`` and ``fields``."""
    assets: dict[str, Path] = field(default_factory=dict)
    """Asset id → file, for every picture ``context`` names."""
    proofs: frozenset[str] = frozenset()
    """The assets that are a sample's proof: designs on a key colour, which layers draw with
    that background removed (:func:`~etsy_listings.core.imaging.cutout.proof_design`)."""


def colour_name(colour: str) -> str:
    return colour.replace("-", " ").replace("_", " ").title()


class _Assets:
    def __init__(self, workspace: Workspace) -> None:
        self._root = workspace.root
        self.found: dict[str, Path] = {}
        self.proofs: set[str] = set()

    def add(self, path: Path) -> str:
        asset = path.relative_to(self._root).as_posix()
        self.found[asset] = path
        return asset

    def add_proof(self, path: Path) -> str:
        asset = self.add(path)
        self.proofs.add(asset)
        return asset


@dataclass(frozen=True)
class _Reading:
    """One entry of one listing, being read."""

    workspace: Workspace
    listing: str
    raw: Document
    config: Listing
    entry: TemplateMediaEntry
    assets: _Assets

    def file(self, ref: str) -> Path | None:
        try:
            path = self.workspace.resolve_ref(
                ref, listing_dir=self.workspace.listing_dir(self.listing)
            )
        except InvalidRefError:
            return None
        return path if path.is_file() else None

    def tones(self) -> dict[str, Tone]:
        try:
            return dict(self.workspace.load_garment_profile(self.config.garment_profile).colors)
        except (ConfigLoadError, OSError, ValueError):
            return {}


def layer_context(
    workspace: Workspace, listing: str, entry_id: str, *, colour_hex: ColourHex | None = None
) -> LayerContext:
    documents = ListingDocuments(workspace)
    raw = documents.read(listing)
    config = documents.validated(raw)
    entry = next(
        (e for e in config.media if isinstance(e, TemplateMediaEntry) and e.id == entry_id), None
    )
    if entry is None:
        raise EntryMissingError(listing, entry_id)
    reading = _Reading(workspace, listing, raw, config, entry, _Assets(workspace))
    return LayerContext(
        context={
            "listing": _listing(reading),
            "image": _image(reading, colour_hex),
            "fields": [{"name": name, **f.model_dump()} for name, f in config.fields.items()],
        },
        assets=reading.assets.found,
        proofs=frozenset(reading.assets.proofs),
    )


def _listing(reading: _Reading) -> dict[str, Any]:
    config = reading.config
    found: dict[str, Any] = {
        "name": reading.listing,
        "title": config.etsy.title,
        "lead": config.etsy.description.lead,
        "section": config.etsy.section,
        "designs": {
            key: reading.assets.add(path)
            for key, ref in config.design.items()
            if ref is not None and (path := reading.file(ref)) is not None
        },
        "raw": reading.raw,
    }
    design = _design(reading)
    if design is not None:
        found["design"] = design
    if config.custom is not None:
        found["questions"] = [
            {"id": q.id, "fills": q.fills, "label": q.label, "type": q.type}
            for q in config.custom.questions
        ]
        found["samples"] = [
            _sample(reading, sample) for sample in list_samples(reading.workspace, reading.listing)
        ]
    return found


def _design(reading: _Reading) -> str | None:
    """What this mockup prints: the Python artwork resolver's pick for its colour, or on a custom
    listing the proof its sample prints (PR 2a: a supplied design wins over the core's own)."""
    entry = reading.entry
    if reading.config.kind == "custom":
        if entry.sample is None:
            return None
        proof = proof_file(reading.workspace, reading.listing, entry.sample)
        return reading.assets.add_proof(proof) if proof.is_file() else None
    resolution = resolve(reading.config.design, entry.colour, reading.tones())
    if not isinstance(resolution, Resolved):
        return None
    path = reading.file(resolution.ref)
    return None if path is None else reading.assets.add(path)


def _sample(reading: _Reading, sample: Sample) -> dict[str, Any]:
    folder = reading.workspace.listing_samples_dir(reading.listing) / sample.id

    def answer(value: str) -> str:
        photo = folder / value
        return reading.assets.add(photo) if value and photo.is_file() else value

    return {
        "id": sample.id,
        "label": sample.label,
        "answers": {question: answer(value) for question, value in sample.answers.items()},
        "proofs": {
            proof.id: reading.assets.add_proof(folder / "proofs" / f"{proof.id}.png")
            for proof in sample.proofs
        },
    }


def _image(reading: _Reading, colour_hex: ColourHex | None) -> dict[str, Any]:
    entry = reading.entry
    image: dict[str, Any] = {}
    if entry.colour is not None:
        image["colour"] = entry.colour
        image["colourName"] = colour_name(entry.colour)
        hex_colour = None if colour_hex is None else colour_hex(entry.template, entry.colour)
        if hex_colour is not None:
            image["colourHex"] = hex_colour
        tone = reading.tones().get(entry.colour)
        if tone is not None:
            image["tone"] = tone
    if reading.config.kind == "custom" and entry.sample is not None:
        image["sample"] = {"id": entry.sample.id, "proof": entry.sample.proof}
    return image
