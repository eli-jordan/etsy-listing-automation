"""The order page and a custom order's actions (technical design, *UI*; interactions, *The
order page*). Every status change here goes through ``transitions``; no route sends on Etsy
or touches Printify. Each action answers with the order page (ADR-0074)."""

from __future__ import annotations

import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Final

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.orders import (
    design_runs,
    fulfilment,
    seller_actions,
)
from etsy_listings.core.application.receipts import readings
from etsy_listings.core.application.style_references import style_reference_file
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import MissingError
from etsy_listings.core.imaging.cutout import proof_design
from etsy_listings.core.orders import (
    Event,
    OrderMockup,
    OrderStore,
    new_event,
    transitions,
)
from etsy_listings.core.orders.events import Changed
from etsy_listings.core.orders.runs import (
    receipt_of,
)
from etsy_listings.core.workspace import layout
from etsy_listings.server.api import app_state
from etsy_listings.server.api.media_files import serve_file
from etsy_listings.server.api.order_page import OrderPage, custom_listing, order_page, stream_ended
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    MessageKindRequest,
    PickVersionRequest,
    ReadingRequest,
    ReclassifyRequest,
    RecordedReading,
    StartRunRequest,
)
from etsy_listings.server.api.sse import event_stream
from etsy_listings.server.api.thumbnails import thumbnail_response

router = APIRouter(prefix="/api/orders", tags=["orders"])

_MISSING: Final = {404: "No such custom order"}
_REFUSED: Final = {409: "The order's status forbids it"}


class OrderStreamEvent(Event):
    """An order event on its SSE stream: ``seq`` is its 1-based place in ``events.jsonl``,
    the frame's id, so ``Last-Event-ID`` replays what came after it."""

    seq: int

    @property
    def type(self) -> str:
        return self.kind


class OrderEventLog:
    """``events.jsonl`` as the blocking log ``sse.event_stream`` reads. Events are only
    appended and a torn last line is never counted, so a position names one event for good.
    Every order has a log (ADR-0070): a custom order's is done once it is closed or cancelled,
    a regular order's once it is cancelled; nothing it shows happens after.

    The receipt's conversation grows beside it: each time it does, a silent ``changed`` frame
    carrying the log's position tells the page to reload, and a reconnect reloads anyway."""

    POLL_SECONDS: Final = 0.2

    def __init__(self, store: OrderStore, receipt: int) -> None:
        self._store = store
        self._receipt = receipt
        self._conversations = ConversationStore(store.workspace)
        self._said = self._conversations.size(receipt)

    def _conversation_grew(self, after: int) -> list[OrderStreamEvent]:
        said = self._conversations.size(self._receipt)
        if said == self._said:
            return []
        self._said = said
        changed = new_event(Changed(what="conversation"), datetime.now(UTC))
        return [OrderStreamEvent(seq=after, **changed.model_dump())]

    def _done(self) -> bool:
        return stream_ended(self._store.require(self._receipt))

    def wait_for_events(
        self, after: int, /, *, timeout: float
    ) -> tuple[list[OrderStreamEvent], bool]:
        end = time.monotonic() + timeout
        while True:
            done = self._done()
            events = self._store.events(self._receipt)[after:]
            grew = [] if events else self._conversation_grew(after)
            if events or grew or done or time.monotonic() >= end:
                streamed = grew or [
                    OrderStreamEvent(seq=seq, **event.model_dump())
                    for seq, event in enumerate(events, start=after + 1)
                ]
                return streamed, done
            time.sleep(self.POLL_SECONDS)


@router.get("/{receipt}", responses=refusals({404: "No such order"}))
def get_order(request: Request, receipt: int) -> OrderPage:
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/current-version", responses=refusals(_MISSING | _REFUSED))
def pick_version(request: Request, receipt: int, body: PickVersionRequest) -> OrderPage:
    """The version strip: only at Pick a proof or Review revision (interactions, *Design and
    versions*); a version the order doesn't have is refused too."""
    store = OrderStore(app_state.workspace(request))
    transitions.version_picked(store, receipt, version=body.version, at=_now())
    return order_page(store.workspace, receipt)


@router.put(
    "/{receipt}/mockup",
    responses=refusals(
        _MISSING
        | {409: "The mockup is locked: approved or blocked", 422: "No such mockup template"}
    ),
)
def set_mockup(request: Request, receipt: int, body: OrderMockup) -> OrderPage:
    """The Mockup dialog: this order's own template and position."""
    store = OrderStore(app_state.workspace(request))
    seller_actions.set_mockup(store, receipt, body, at=_now())
    return order_page(store.workspace, receipt)


@router.delete(
    "/{receipt}/mockup",
    responses=refusals(_MISSING | {409: "The mockup is locked: approved or blocked"}),
)
def reset_mockup(request: Request, receipt: int) -> OrderPage:
    """*Reset to listing*: the order uses the listing's proof mockup again."""
    store = OrderStore(app_state.workspace(request))
    seller_actions.set_mockup(store, receipt, None, at=_now())
    return order_page(store.workspace, receipt)


@router.post(
    "/{receipt}/messages/{message}/classification",
    responses=refusals(
        {
            404: "No such custom order, or no such message on it",
            409: "Not a buyer message",
        }
    ),
)
def reclassify_message(
    request: Request, receipt: int, message: str, body: ReclassifyRequest
) -> OrderPage:
    """*Not right?* on a buyer message: re-runs the transition, not the agent. Once the order
    has moved past the reply, only the reading is corrected and the order stays."""
    workspace = app_state.workspace(request)
    value = body.classification
    readings.read_as_seller(workspace, receipt, "custom", value, message=message, at=_now())
    return order_page(workspace, receipt)


@router.post(
    "/{receipt}/messages/{message}/kind",
    status_code=204,
    responses=refusals(
        {
            404: "No such order, or no seller message with that id",
            422: "A kind the message couldn't be",
        }
    ),
)
def set_message_kind(
    request: Request, receipt: int, message: str, body: MessageKindRequest
) -> None:
    """*What was this message?* or *Not right?* on a seller message, for any order: applied as
    any send. A re-tag makes a follow-up the message marked sent due again; a custom message's
    move stays and the timeline says so (ADR-0070)."""
    workspace = app_state.workspace(request)
    readings.read_as_seller(workspace, receipt, "sent", body.kind, message=message, at=_now())


@router.post(
    "/{receipt}/messages/{message}/reading",
    responses=refusals(
        {
            404: "No such order, or no reply being read with that message id",
            422: "Read already, or a value outside the reply's vocabulary",
        }
    ),
)
def record_reading(
    request: Request, receipt: int, message: str, body: ReadingRequest
) -> RecordedReading:
    """``etsy-listings design reading``: a T3 Code turn's reading of the reply it named, in the
    vocabulary the order's phase gave the reply (ADR-0070)."""
    vocabulary = readings.record_reading(
        app_state.workspace(request),
        receipt,
        message=message,
        value=body.value,
        note=body.note,
        at=_now(),
    )
    return RecordedReading(vocabulary=vocabulary, value=body.value)


@router.post(
    "/{receipt}/runs",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "The order's status forbids a design run, or has nothing to edit",
            422: "A model the listing doesn't allow",
        }
    ),
)
def start_run(request: Request, receipt: int, body: StartRunRequest) -> OrderPage:
    """Queue an edit or generate run with the seller's notes and budget; the ``design_runs``
    job starts it within a minute."""
    workspace = app_state.workspace(request)
    design_runs.request_run(
        workspace,
        receipt,
        job=body.job,
        at=_now(),
        notes=body.notes,
        budget=body.budget,
        models=body.models,
    )
    return order_page(workspace, receipt)


@router.post(
    "/{receipt}/extra-revision",
    status_code=201,
    responses=refusals(_MISSING | {409: "No extra revision request is waiting"}),
)
def make_extra_revision(request: Request, receipt: int) -> OrderPage:
    """**Make it anyway** on an extra revision request: queues the edit on the change notes the
    buyer's request was classified with, as an automatic revision would."""
    store = OrderStore(app_state.workspace(request))
    seller_actions.make_extra_revision(store, receipt, at=_now())
    return order_page(store.workspace, receipt)


_PRINT_FILE_BLOCKED = {409: "The order isn't blocked on its print file"}


@router.post(
    "/{receipt}/print-file",
    responses=refusals(_MISSING | _PRINT_FILE_BLOCKED | {422: "Not an image the app can read"}),
)
async def supply_print_file(request: Request, receipt: int, image: UploadFile) -> OrderPage:
    """**Supply a print file** on an approved order blocked on its print file: the PNG is
    checked like the app's own, and the Printify order follows when it passes."""
    workspace = app_state.workspace(request)
    data = await image.read()
    await run_in_threadpool(fulfilment.supply_print_file, workspace, receipt, data, at=_now())
    return await run_in_threadpool(order_page, workspace, receipt)


@router.post(
    "/{receipt}/print-file-run",
    status_code=201,
    responses=refusals(_MISSING | _PRINT_FILE_BLOCKED),
)
def request_print_file_run(request: Request, receipt: int) -> OrderPage:
    """**Fix with an agent**: a job, sent into the order's T3 thread, that only makes a print
    file from the approved design; the file it supplies is checked at once."""
    workspace = app_state.workspace(request)
    design_runs.request_print_file(workspace, receipt, at=_now())
    return order_page(workspace, receipt)


@router.post(
    "/{receipt}/print-anyway",
    responses=refusals(
        _MISSING
        | {409: "The order isn't blocked on its print file, or no file failed its checks to print"}
    ),
)
def print_anyway(request: Request, receipt: int) -> OrderPage:
    """**Print anyway**: the print file that failed its checks goes to Printify as it is; the
    timeline records the override."""
    workspace = app_state.workspace(request)
    fulfilment.print_anyway(workspace, receipt, at=_now())
    return order_page(workspace, receipt)


@router.post("/{receipt}/retry", responses=refusals(_MISSING | {409: "The order isn't blocked"}))
def retry_order(request: Request, receipt: int) -> OrderPage:
    """**Retry now** on a blocked order: back to its step, its run queued again for the
    ``design_runs`` job, which starts it within a minute."""
    workspace = app_state.workspace(request)
    design_runs.retry(workspace, receipt, at=_now())
    return order_page(workspace, receipt)


@router.post(
    "/{receipt}/runs/{run}/finish",
    responses=refusals(
        {
            404: "No such custom order, or no such design run on it",
            409: "The run hasn't stopped to ask, hasn't resumed, or saved nothing to finish on",
        }
    ),
)
def finish_run(request: Request, receipt: int, run: str) -> OrderPage:
    """Finish a run that stopped to ask and carried on in its T3 thread, on what it saved."""
    workspace = app_state.workspace(request)
    if receipt_of(run) != receipt:
        raise MissingError(f"no design run {run!r}")
    design_runs.finish_resumed(workspace, run, at=_now())
    return order_page(workspace, receipt)


@router.get("/{receipt}/events", responses=refusals(_MISSING))
def stream_events(request: Request, receipt: int) -> StreamingResponse:
    """``text/event-stream`` of the order's events past ``Last-Event-ID``, then each new one
    as it is appended (status changes, agent runs, messages), until the order is closed or
    cancelled (technical design, *UI › Live updates*). A regular order's log holds its facts,
    so its page hears them too (ADR-0070)."""
    store = OrderStore(app_state.workspace(request))
    store.require(receipt)
    return event_stream(request, OrderEventLog(store, receipt), lambda event: event.seq)


_IMAGES = refusals(
    {400: "Not a picture in the order's photo/ or versions/ folder", 404: "No such picture"}
)


@router.get("/{receipt}/images/{path:path}/file", responses=_IMAGES)
def order_image(request: Request, receipt: int, path: str) -> FileResponse:
    """The buyer's photo and crop (``photo/…``, as the order's answers name them) and the
    versions (``versions/<id>.png``)."""
    return serve_file(_order_image(request, receipt, path))


@router.get("/{receipt}/proof-design/{version}", responses=_IMAGES)
def proof_design_image(request: Request, receipt: int, version: str) -> FileResponse:
    """A version as a proof sends it: its key colour cut out to transparency."""
    workspace = app_state.workspace(request)
    design = _order_image(request, receipt, f"{layout.ORDER_VERSIONS_DIR}/{version}.png")
    return serve_file(proof_design(design, workspace.mockup_cutouts_dir()))


@router.get("/{receipt}/images/{path:path}/thumbnail", responses=_IMAGES)
def order_image_thumbnail(request: Request, receipt: int, path: str) -> Response:
    return thumbnail_response(_order_image(request, receipt, path))


@router.get(
    "/{receipt}/style-reference",
    responses=refusals({404: "No such custom order, or its listing has no style reference"}),
)
def style_reference(request: Request, receipt: int) -> FileResponse:
    """The listing's style reference, which the Design editor shows beside the buyer's photo."""
    workspace = app_state.workspace(request)
    listing = OrderStore(workspace).require_custom(receipt).listing
    found = style_reference_file(workspace, listing, custom_listing(workspace, listing))
    if found is None:
        raise HTTPException(status_code=404, detail=f"order {receipt}'s listing has no reference")
    return serve_file(found)


def _order_image(request: Request, receipt: int, path: str) -> Path:
    image = app_state.workspace(request).order_image(receipt, path)
    if not image.is_file():
        raise HTTPException(status_code=404, detail=f"order {receipt} has no picture {path!r}")
    return image


def _now() -> datetime:
    return datetime.now(UTC)
