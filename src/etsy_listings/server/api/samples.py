"""A custom listing's samples on the Customisation tab (interactions, *Samples*; plan PR 19):
save a sample's answers, remove it, and **Generate** or **Agent session** over all of them.
The pictures are served as the listing's own files (``/media-files/samples/…``)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, Request, UploadFile
from pydantic import Field

from etsy_listings.core.application.orders import design_runs, samples
from etsy_listings.core.application.orders.samples import SampleRefusedError
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders import samples as sample_records
from etsy_listings.core.orders.runs import RunLogLine, RunRecord, RunState, listing_runs
from etsy_listings.core.orders.samples import Sample
from etsy_listings.server.api import app_state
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
    session: SampleRun | None
    """The latest run with a T3 thread, which **Agent session** opens."""
    max_spend: Decimal
    """**max $**'s starting value: the shop's ``custom_designs.budget.max_spend``."""


class StartSamplesRunRequest(ApiModel):
    max_spend: Decimal | None = Field(default=None, ge=0, decimal_places=2)
    """US dollars the run may spend, retries for failed checks included."""


def _page(target: Target) -> SamplesPage:
    workspace, name = target.workspace, target.name
    runs = [SampleRun.of(record) for record in listing_runs(workspace, name)]
    linked = [run for run in runs if run.link]
    return SamplesPage(
        samples=sample_records.list_samples(workspace, name),
        run=runs[-1] if runs else None,
        session=linked[-1] if linked else None,
        max_spend=workspace.capture_settings().custom_designs.budget.max_spend,
    )


def _answers(raw: str) -> dict[str, str]:
    try:
        parsed = json.loads(raw)
    except ValueError as exc:
        raise SampleRefusedError("answers must be a JSON object of question id → text") from exc
    if not isinstance(parsed, dict) or not all(isinstance(v, str) for v in parsed.values()):
        raise SampleRefusedError("answers must be a JSON object of question id → text")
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


@router.post(
    "/sessions",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "Not a custom listing, no samples yet, no T3 project, or T3 Code didn't start "
            "the session"
        }
    ),
)
def open_session(target: Annotated[Target, Depends(target)], request: Request) -> SamplesPage:
    """**Agent session** before any run has a thread: the design skill on the samples in a T3
    Code thread the seller works in."""
    t3 = T3Client(app_state.clients(request).cli_host)
    design_runs.open_samples_session(target.workspace, target.name, t3, at=_now())
    return _page(target)
