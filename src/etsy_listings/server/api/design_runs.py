"""The design agent's endpoints, behind ``etsy-listings design …`` (technical design,
*What the agent can call*; ADR-0065, P7). The agent writes to an order only through
these, so the server stays the only writer. None changes status, sends a message or
touches Printify: a run's end moves the order, through the transition table."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Form, Request, UploadFile

from etsy_listings.core.application.orders import agent_api
from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    DesignCheck,
    PhotoCheckSaved,
    PrintFileSaved,
    RunContext,
)
from etsy_listings.core.application.orders.design_runs import TurnEnd
from etsy_listings.core.imaging.realesrgan import app_upscaler
from etsy_listings.core.orders.model import Version
from etsy_listings.core.orders.runs import RunLogLine, receipt_of
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    DesignOrderState,
    DesignPickRequest,
    DesignReclassifyRequest,
    DesignRunFinishRequest,
    DesignRunLogRequest,
    DesignRunQueued,
    DesignRunRequest,
    DesignSessionOpened,
    DesignSessionRequest,
)

router = APIRouter(prefix="/api/design-runs", tags=["design-runs"])

_MISSING = {404: "No such design run"}
_UNREADABLE = {422: "The file is not an image the app can read"}
_ENDED = {409: "The run has ended: it is neither running nor stopped to ask"}


@router.post(
    "/sessions",
    status_code=201,
    responses=refusals(
        {
            404: "No such order or listing",
            409: "The order is settled, or the listing isn't custom or has no samples",
        }
    ),
)
def open_session(request: Request, body: DesignSessionRequest) -> DesignSessionOpened:
    """``design session``: the owner's open seller session, or a new one."""
    record = agent_api.open_session(app_state.workspace(request), body.owner.strip())
    return DesignSessionOpened(run=record.id)


_SESSION_ACTION = {
    409: "The run isn't an open seller session, or the order's status forbids the action"
}


@router.post("/{run}/generate", status_code=201, responses=refusals(_MISSING | _SESSION_ACTION))
def queue_generate(request: Request, run: str, body: DesignRunRequest) -> DesignRunQueued:
    """``design generate``: a seller session queues a generate run, as *Generate anyway* does."""
    record = agent_api.request_generate(app_state.workspace(request), run, body.notes)
    return DesignRunQueued(run=record.id)


@router.post("/{run}/edit", status_code=201, responses=refusals(_MISSING | _SESSION_ACTION))
def queue_edit(request: Request, run: str, body: DesignRunRequest) -> DesignRunQueued:
    """``design edit``: a seller session queues an edit run on the current version; with no
    notes on an extra revision request, it is *Make it anyway*."""
    record = agent_api.request_edit(app_state.workspace(request), run, body.notes)
    return DesignRunQueued(run=record.id)


@router.post("/{run}/pick", responses=refusals(_MISSING | _SESSION_ACTION))
def pick(request: Request, run: str, body: DesignPickRequest) -> DesignOrderState:
    """``design pick``: a seller session picks the version the next proof sends."""
    order = agent_api.pick_version(app_state.workspace(request), run, body.version)
    return DesignOrderState(status=order.status, current_version=order.current_version)


@router.post(
    "/{run}/reclassify",
    responses=refusals({404: "No such design run, or no such buyer message"} | _SESSION_ACTION),
)
def reclassify(request: Request, run: str, body: DesignReclassifyRequest) -> DesignOrderState:
    """``design reclassify``: a seller session's *Not right?* on a misread buyer message."""
    order = agent_api.reclassify(
        app_state.workspace(request), run, body.message, body.classification
    )
    return DesignOrderState(status=order.status, current_version=order.current_version)


@router.get("/{run}/context", responses=refusals(_MISSING))
def run_context(request: Request, run: str) -> RunContext:
    """The run's order, answers, notes, brief, allowed models, budget and paths."""
    return agent_api.context(app_state.workspace(request), run)


@router.post("/{run}/check", responses=refusals(_MISSING | _UNREADABLE))
def check_design(request: Request, run: str, image: UploadFile) -> DesignCheck:
    """The app's mechanical checks, so the app and the agent agree on them."""
    return agent_api.check(app_state.workspace(request), run, image.file.read())


@router.post(
    "/{run}/versions",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "The run has ended, or has added the versions its budget allows",
            404: "No such design run, or no such sample",
            422: "The model isn't one the listing allows, the file isn't a design the app can "
            "upscale and cut out, or the sample is missing or not wanted",
        }
    ),
)
def add_version(  # noqa: PLR0913 -- the form's fields
    request: Request,
    run: str,
    *,
    image: UploadFile,
    model: Annotated[str, Form()],
    verdict: Annotated[str, Form()],
    warning: Annotated[str | None, Form()] = None,
    sample: Annotated[str | None, Form()] = None,
) -> Version:
    """Save a design, upscaled and cut out to print, as the order's next version, or as a proof
    of the ``sample`` a samples run names; a check it fails joins its warning."""
    said = AgentVersion(model=model, verdict=verdict, warning=warning)
    services = app_state.services(request)
    upscaler = app_upscaler(services.clients.cli_host)
    version = agent_api.add_version(
        services.workspace, run, image.file.read(), said, upscaler, sample=sample
    )
    if sample is None:
        services.scene_warmer.request_order(receipt_of(run))
    return version


@router.post("/{run}/log", status_code=201, responses=refusals(_MISSING | _ENDED))
def add_log_line(request: Request, run: str, body: DesignRunLogRequest) -> RunLogLine:
    return agent_api.log(app_state.workspace(request), run, body.text)


@router.post(
    "/{run}/print-file", status_code=201, responses=refusals(_MISSING | _ENDED | _UNREADABLE)
)
def supply_print_file(request: Request, run: str, image: UploadFile) -> PrintFileSaved:
    """Override: a hand-made print file instead of the approved version."""
    return agent_api.print_file(app_state.workspace(request), run, image.file.read())


@router.post(
    "/{run}/photo-crop",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "The run has ended, or is neither a photo check nor a seller session on an "
            "order that needs a photo",
            422: "Neither a crop nor a problem was sent, or the crop isn't an image",
        }
    ),
)
def save_photo_check(
    request: Request,
    run: str,
    image: UploadFile | None = None,
    problem: Annotated[str | None, Form()] = None,
) -> PhotoCheckSaved:
    """The photo check's crop, or the sentence the photo request will quote; a photo check's
    end applies them. From a seller session on an order that needs a photo, a crop accepts the
    photo and queues the generate run, and a problem rewrites the photo request."""
    data = None if image is None else image.file.read()
    return agent_api.photo_crop(app_state.workspace(request), run, data, problem)


@router.post(
    "/{run}/finish",
    status_code=204,
    responses=refusals(
        _MISSING
        | {
            409: "The run has ended already, or is a seller session",
            422: "No summary (or question)",
        }
    ),
)
def finish_turn(request: Request, run: str, body: DesignRunFinishRequest) -> None:
    """End the app's turn: the run's end, its timeline entry and the order's next step, or
    with ``asking``, a question that waits on the seller's answer in the thread."""
    said = TurnEnd(**body.model_dump())
    agent_api.finish(app_state.workspace(request), run, said)
