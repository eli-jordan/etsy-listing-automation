"""A custom listing's samples on the Customisation tab (interactions, *Samples*; plan PR 19):
save a sample's answers, remove it, **Generate** over all of them, and **Agent session**, the
link to the listing's T3 thread.
The pictures are served as the listing's own files (``/api/files/listings/<listing>/samples/…``)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, UploadFile
from pydantic import Field

from etsy_listings.core.application.orders import samples
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.orders import samples as sample_records
from etsy_listings.core.orders.runs import (
    AgentThread,
    RunLogLine,
    RunRecord,
    RunState,
    listing_runs,
    listing_thread,
)
from etsy_listings.core.orders.samples import Sample
from etsy_listings.server.api.listings import Target, target
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/listings/{name}/samples", tags=["samples"])

_MISSING = {404: "No such listing or sample"}
_NOT_CUSTOM = {409: "The listing isn't a custom listing"}
_SAVE = refusals(
    _MISSING | _NOT_CUSTOM | {422: "A required answer is missing, or an answer isn't allowed"}
)


SamplesJob = Literal["samples"]


class SampleRun(ApiModel):
    """A ``samples`` design run as the Customisation tab shows it."""

    id: str
    """``samples-<listing>-<n>``, so a run id names its listing."""
    listing: str
    job: SamplesJob = "samples"
    notes: str = ""
    state: RunState
    queued_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    thread_id: str | None = None
    link: str | None = None
    versions: list[str] = Field(default_factory=list)
    """``<sample>/<proof>`` for each proof ``add-version`` saved."""
    log: list[RunLogLine] = Field(default_factory=list)
    summary: str | None = None
    spend: float | None = None
    error: str | None = None

    @classmethod
    def of(cls, record: RunRecord) -> SampleRun:
        return cls.model_validate(record.model_dump(include=set(cls.model_fields)))


class SamplesPage(ApiModel):
    samples: list[Sample]
    run: SampleRun | None
    """The latest samples run: while it is queued or running the panel shows Generating."""
    thread: AgentThread | None
    """The listing's one T3 thread for its samples, which **Agent session** links to once it
    exists."""
    max_spend: Decimal
    """**max $**'s starting value: the shop's ``custom_designs.budget.max_spend``."""


class PreferProofRequest(ApiModel):
    proof: str
    """One of the sample's proof ids, such as ``v2``."""


class StartSamplesRunRequest(ApiModel):
    max_spend: Decimal | None = Field(default=None, ge=0, decimal_places=2)
    """US dollars the run may spend, retries for failed checks included."""


def _page(target: Target) -> SamplesPage:
    workspace, name = target.workspace, target.name
    runs = [SampleRun.of(record) for record in listing_runs(workspace, name)]
    return SamplesPage(
        samples=sample_records.list_samples(workspace, name),
        run=runs[-1] if runs else None,
        thread=listing_thread(workspace, name),
        max_spend=workspace.capture_settings().custom_designs.budget.max_spend,
    )


def _answers(raw: str) -> dict[str, str]:
    try:
        parsed = json.loads(raw)
    except ValueError as exc:
        raise RefusedError("answers must be a JSON object of question id → text") from exc
    if not isinstance(parsed, dict) or not all(isinstance(v, str) for v in parsed.values()):
        raise RefusedError("answers must be a JSON object of question id → text")
    return {str(k): v for k, v in parsed.items()}


def _now() -> datetime:
    return datetime.now(UTC)


@router.get("", responses=refusals(_MISSING))
def list_samples(target: Annotated[Target, Depends(target)]) -> SamplesPage:
    return _page(target)


@router.post("", status_code=201, responses=_SAVE)
def add_sample(
    target: Annotated[Target, Depends(target)],
    label: Annotated[str, Form()],
    answers: Annotated[str, Form()] = "{}",
    photo: UploadFile | None = None,
) -> SamplesPage:
    """**Save sample** from Add sample: ``answers`` is a JSON object keyed by question id; the
    photo question's answer is ``photo``."""
    payload = None if photo is None else photo.file.read()
    samples.save_sample(
        target.workspace,
        target.name,
        sample=None,
        label=label,
        answers=_answers(answers),
        photo=payload,
        at=_now(),
    )
    return _page(target)


@router.put("/{sample}", responses=_SAVE)
def edit_sample(
    target: Annotated[Target, Depends(target)],
    sample: str,
    label: Annotated[str, Form()],
    answers: Annotated[str, Form()] = "{}",
    photo: UploadFile | None = None,
) -> SamplesPage:
    """**Save sample** from Edit inputs: without ``photo`` the sample keeps its own. The sample
    shows Not run until the next Generate."""
    payload = None if photo is None else photo.file.read()
    samples.save_sample(
        target.workspace,
        target.name,
        sample=sample,
        label=label,
        answers=_answers(answers),
        photo=payload,
        at=_now(),
    )
    return _page(target)


@router.delete("/{sample}", responses=refusals(_MISSING | _NOT_CUSTOM))
def remove_sample(target: Annotated[Target, Depends(target)], sample: str) -> SamplesPage:
    samples.remove_sample(target.workspace, target.name, sample)
    return _page(target)


@router.put("/{sample}/preferred", responses=refusals(_MISSING | _NOT_CUSTOM))
def prefer_proof(
    target: Annotated[Target, Depends(target)], sample: str, body: PreferProofRequest
) -> SamplesPage:
    """**Preferred** on a proof: the only one of the sample's proofs that mockups and the layer
    editor print. The listing's gallery images of the sample move to it, so the page reads the
    listing again."""
    samples.prefer_proof(target.workspace, target.name, sample, body.proof)
    return _page(target)


@router.post(
    "/runs",
    status_code=201,
    responses=refusals(
        _MISSING | {409: "Not a custom listing, no samples yet, or a samples run is in hand"}
    ),
)
def generate(
    target: Annotated[Target, Depends(target)], body: StartSamplesRunRequest
) -> SamplesPage:
    """**Generate**: one ``samples`` design run over every sample, which the ``design_runs`` job
    starts within a minute."""
    samples.request_run(target.workspace, target.name, max_spend=body.max_spend, at=_now())
    return _page(target)
