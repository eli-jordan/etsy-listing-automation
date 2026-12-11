"""Which proof of which sample a custom listing's mockup or overlay shows. Kept apart from
``media`` so the overlay model, which ``media`` imports, can name it without a cycle."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

SAMPLE_PART = r"^[A-Za-z0-9_-]+$"
"""A folder or file name under ``samples/``, never a path."""


class SampleChoice(BaseModel):
    """One proof of one of a custom listing's samples: ``samples/<id>/proofs/<proof>.png``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=SAMPLE_PART)
    proof: str = Field(pattern=SAMPLE_PART)
