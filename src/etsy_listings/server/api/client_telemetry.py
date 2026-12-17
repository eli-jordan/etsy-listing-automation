"""Takes the browser's own timings: page views, the resources they loaded, the waits inside them
and slow interactions."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from etsy_listings.core.telemetry import Device, Event, Recorder, active
from etsy_listings.server.api import app_state
from etsy_listings.server.api.request_timing import (
    REPORT_PATH,
    UnclaimedRequests,
    device_of,
    session_of,
)

router = APIRouter(tags=["telemetry"])


def _view_id(value: str) -> str:
    if session_of(value) is None:
        raise ValueError("expected <session>.<view>")
    return value


ShortText = Annotated[str, StringConstraints(max_length=200)]
ViewId = Annotated[str, AfterValidator(_view_id)]


class ClientEvent(BaseModel):
    kind: Literal["view", "usable", "resource", "interaction", "wait"]
    name: ShortText
    view: ViewId
    started_at: float
    """Milliseconds since 1970 by the browser's clock."""
    duration_ms: float
    trace: ShortText | None = None
    """The trace id from the response's Server-Timing header."""
    address: Annotated[str, StringConstraints(max_length=2000)] | None = None
    """What a picture without a trace id asked this server for. Used to find its request, and
    never recorded."""
    attributes: dict[ShortText, float | bool | ShortText | None] = Field(
        default_factory=dict, max_length=20
    )


class ClientReport(BaseModel):
    events: list[ClientEvent] = Field(max_length=500)


@router.post(REPORT_PATH, status_code=204)
async def report(request: Request, body: ClientReport) -> None:
    """Records a browser's timings. Does nothing while the server records none."""
    recorder = active()
    if recorder is None:
        return
    device = device_of(request.headers)
    unclaimed = app_state.services(request).unclaimed_requests
    for event in body.events:
        if event.address is None or _find_request(event, event.address, unclaimed, device):
            recorder.put(_event(event, recorder, device))


def _find_request(
    event: ClientEvent, address: str, unclaimed: UnclaimedRequests, device: Device
) -> bool:
    """Fills in what the browser hid. False for a picture that never reached this server: the
    browser had it in memory, so it loaded nothing."""
    found = unclaimed.claim(address, device, event.started_at / 1000, event.duration_ms / 1000)
    if found is None:
        return False
    event.trace = found.trace_id
    event.attributes |= {
        "server_ms": found.attributes.get("first_byte_ms"),
        "bytes": found.attributes.get("bytes"),
    }
    return True


def _event(event: ClientEvent, recorder: Recorder, device: Device) -> Event:
    event_id = recorder.next_id()
    return Event(
        kind=event.kind,
        name=event.name,
        started_at=event.started_at / 1000,
        duration_ms=event.duration_ms,
        id=event_id,
        trace_id=event.trace or event_id,
        session_id=session_of(event.view),
        view_id=event.view,
        device=device,
        attributes=event.attributes,
    )
