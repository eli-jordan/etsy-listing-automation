"""A custom listing's samples as workspace records: ``listings/<name>/samples/<id>/`` holds
``sample.json`` and the proofs of the latest run that made any, under ``proofs/``."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Final

from pydantic import BaseModel, ConfigDict, ValidationError

from etsy_listings.core.config.listing_validation import SampleFacts
from etsy_listings.core.config.media import SampleChoice
from etsy_listings.core.imaging.cutout import printable
from etsy_listings.core.orders.model import Version
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying
from etsy_listings.core.workspace.workspace import Workspace

PROOFS_DIR: Final = "proofs"


class Sample(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    label: str
    answers: dict[str, str] = {}
    """Question id → answer; a photo answer is its file's name in the sample's folder."""
    proofs: list[Version] = []
    """The latest run's proofs, ``proofs/<id>.png``; empty until a run makes them (Not run)."""
    run: str | None = None
    """The run that made ``proofs``."""
    saved_at: datetime


def sample_number(identifier: str) -> int:
    tail = identifier.rpartition("-")[2] if "-" in identifier else identifier[1:]
    return int(tail) if tail.isdigit() else 0


def list_samples(workspace: Workspace, listing: str) -> list[Sample]:
    """The listing's samples in the order they were added; an unreadable one is skipped."""
    found: list[Sample] = []
    for path in workspace.listing_samples_dir(listing).glob(f"s*/{layout.SAMPLE_FILE}"):
        try:
            found.append(Sample.model_validate_json(read_bytes_retrying(path)))
        except (OSError, ValidationError):
            continue
    return sorted(found, key=lambda sample: sample_number(sample.id))


def proof_file(workspace: Workspace, listing: str, choice: SampleChoice) -> Path:
    """Where ``choice``'s proof is, whether or not it still exists."""
    return workspace.listing_samples_dir(listing) / choice.id / PROOFS_DIR / f"{choice.proof}.png"


class ProofGoneError(FileNotFoundError):
    def __init__(self, choice: SampleChoice) -> None:
        super().__init__(f"sample {choice.id} has no proof {choice.proof}")


def printed_proof(workspace: Workspace, listing: str, choice: SampleChoice) -> Path:
    """The file a mockup prints for ``choice``: its proof cut off the key colour. Raises
    :class:`ProofGoneError`, or what :func:`printable` raises for a proof it cannot cut out."""
    source = proof_file(workspace, listing, choice)
    if not source.is_file():
        raise ProofGoneError(choice)
    return printable(source, workspace.mockup_cutouts_dir())


def sample_facts(workspace: Workspace, listing: str) -> dict[str, SampleFacts]:
    """What the gallery checks need of each sample: its label and the proofs it has."""
    return {
        sample.id: SampleFacts(sample.label, frozenset(proof.id for proof in sample.proofs))
        for sample in list_samples(workspace, listing)
    }
