"""A custom listing's samples as workspace records: ``listings/<name>/samples/<id>/`` holds
``sample.json`` and the proofs of the latest run that made any, under ``proofs/``."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Final

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.config.listing_validation import SampleFacts
from etsy_listings.core.config.media import SampleChoice
from etsy_listings.core.imaging.cutout import require_cut_out
from etsy_listings.core.orders.model import Version
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_model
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
    preferred: str | None = None
    """The proof the seller chose for this sample: the only one a mockup or the layer editor
    may print. Unset, or naming a proof made again since, it is the first of ``proofs``."""
    saved_at: datetime


def sample_number(identifier: str) -> int:
    tail = identifier.rpartition("-")[2] if "-" in identifier else identifier[1:]
    return int(tail) if tail.isdigit() else 0


def preferred_proof(sample: Sample) -> Version | None:
    """The one of ``sample``'s proofs mockups print: its ``preferred``, else its first."""
    chosen = (proof for proof in sample.proofs if proof.id == sample.preferred)
    return next(chosen, sample.proofs[0] if sample.proofs else None)


def list_samples(workspace: Workspace, listing: str) -> list[Sample]:
    """The listing's samples in the order they were added; an unreadable one is skipped."""
    paths = workspace.listing_samples_dir(listing).glob(f"s*/{layout.SAMPLE_FILE}")
    found = [sample for path in paths if (sample := read_model(path, Sample, None)) is not None]
    return sorted(found, key=lambda sample: sample_number(sample.id))


def proof_file(workspace: Workspace, listing: str, choice: SampleChoice) -> Path:
    """Where ``choice``'s proof is, whether or not it still exists."""
    return workspace.listing_samples_dir(listing) / choice.id / PROOFS_DIR / f"{choice.proof}.png"


class ProofGoneError(FileNotFoundError):
    def __init__(self, choice: SampleChoice) -> None:
        super().__init__(f"sample {choice.id} has no proof {choice.proof}")


class NotPreferredError(ValueError):
    def __init__(self, choice: SampleChoice, preferred: str | None) -> None:
        super().__init__(
            f"sample {choice.id}'s preferred proof is {preferred}, not {choice.proof}; "
            "choose the sample again"
        )


def printed_proof(workspace: Workspace, listing: str, choice: SampleChoice) -> Path:
    """The file a mockup prints for ``choice``: its proof, which must be its sample's
    preferred one. Raises :class:`ProofGoneError`, :class:`NotPreferredError`, or what
    :func:`require_cut_out` raises for a proof that still has its background."""
    source = proof_file(workspace, listing, choice)
    record = workspace.listing_samples_dir(listing) / choice.id / layout.SAMPLE_FILE
    sample = read_model(record, Sample, None)
    if not source.is_file() or sample is None:
        raise ProofGoneError(choice)
    preferred = preferred_proof(sample)
    if preferred is None or preferred.id != choice.proof:
        raise NotPreferredError(choice, None if preferred is None else preferred.id)
    return require_cut_out(source)


def sample_facts(workspace: Workspace, listing: str) -> dict[str, SampleFacts]:
    """What the gallery checks need of each sample: its label, the proofs it has and the
    preferred one."""
    return {
        sample.id: SampleFacts(
            sample.label,
            frozenset(proof.id for proof in sample.proofs),
            None if (preferred := preferred_proof(sample)) is None else preferred.id,
        )
        for sample in list_samples(workspace, listing)
    }
