"""The order page and a custom order's actions (technical design, *UI*; interactions, *The
order page*). Every status change here goes through ``transitions``; no route sends on Etsy
or touches Printify. Each action answers with the order page (ADR-0074)."""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Final

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import AwareDatetime, BaseModel
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.orders import (
    design_runs,
    fulfilment,
    seller_actions,
    ship_by,
)
from etsy_listings.core.application.receipts import outbox, readings, send_watch
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.clock import utc_now
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.orders import (
    Event,
    OrderMockup,
    OrderStore,
    new_event,
    transitions,
)
from etsy_listings.core.orders.events import Changed
from etsy_listings.core.workspace import layout
from etsy_listings.server.api import app_state
from etsy_listings.server.api.files import thumbnail_response
from etsy_listings.server.api.order_page import OrderPage, order_page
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

router = APIRouter(prefix="/api/orders", tags=["orders"])

_MISSING: Final = {404: "No such custom order"}
_REFUSED: Final = {409: "The order's status forbids it"}


class ShipByMove(BaseModel):
    to: AwareDatetime
    """The date picked on Etsy."""


class Approval(BaseModel):
    kind: PanelKind
    text: str
    """The words to send, as the seller left them."""
    ship_by_to: AwareDatetime | None = None
    """With ``ship-by-extended``: the new date the note goes with."""


class ShipByNote(BaseModel):
    note: str | None
    """The note to the buyer that goes with the new date; ``None`` when the message is off,
    which leaves Etsy's own."""


class OrderStreamEvent(Event):
    """An order event on its SSE stream: ``seq`` is its 1-based sequence number in
    ``order_events``, the frame's id, so ``Last-Event-ID`` replays what came after it."""

    seq: int

    @property
    def type(self) -> str:
        return self.kind


class OrderEventLog:
    """``order_events`` in ``state.db`` as the blocking log ``sse.event_stream`` reads (ADR-0078).
    Events are appended with monotonic 1-based ``seq`` inside ``BEGIN IMMEDIATE``, so a sequence
    number names one event for good. Every order has a log (ADR-0070), done once the order is
    cancelled: nothing it shows happens after. A delivered custom order's carries on with its
    follow-up.

    The receipt's conversation grows beside it: each time it does, a silent ``changed`` frame
    carrying the log's position tells the page to reload. ``heard`` is how many entries the
    page already shows; without it, only those from now on are told of."""

    POLL_SECONDS: Final = 0.2

    def __init__(self, store: OrderStore, receipt: int, heard: int | None = None) -> None:
        self._store = store
        self._receipt = receipt
        self._conversations = ConversationStore(store.workspace)
        self._said = self._conversations.size(receipt) if heard is None else heard

    def _conversation_grew(self, after: int) -> list[OrderStreamEvent]:
        said = self._conversations.size(self._receipt)
        if said == self._said:
            return []
        self._said = said
        changed = new_event(Changed(what="conversation"), datetime.now(UTC))
        return [OrderStreamEvent(seq=after, **changed.model_dump())]

    def _done(self) -> bool:
        return transitions.finished(self._store.require(self._receipt))

    def wait_for_events(
        self, after: int, /, *, timeout: float
    ) -> tuple[list[OrderStreamEvent], bool]:
        end = time.monotonic() + timeout
        while True:
            done = self._done()
            events = self._store.events_after(self._receipt, after)
            grew = [] if events else self._conversation_grew(after)
            if events or grew or done or time.monotonic() >= end:
                streamed = grew or [
                    OrderStreamEvent(seq=seq, **event.model_dump()) for seq, event in events
                ]
                return streamed, done
            time.sleep(self.POLL_SECONDS)


@router.get("/{receipt}", responses=refusals({404: "No such order"}))
def get_order(request: Request, receipt: int) -> OrderPage:
    return order_page(app_state.workspace(request), receipt)


@router.post("/{receipt}/send-watch", status_code=204, responses=refusals({404: "No such order"}))
def watch_send(request: Request, receipt: int) -> None:
    """A send the extension can't see (a phone's): it checks the order's conversation every
    minute for the next ten."""
    workspace = app_state.workspace(request)
    if receipt not in OrderStore(workspace).receipts():
        raise HTTPException(status_code=404, detail="No such order")
    send_watch.watch_send(workspace, receipt, now=utc_now())


_SENDING: Final = {404: "No such order", 409: "The extension is sending the order's message"}


@router.post(
    "/{receipt}/outbox",
    responses=refusals({**_SENDING, 422: "The order has no such message to send now"}),
)
def approve_message(request: Request, receipt: int, body: Approval) -> OrderPage:
    """**Send**: the extension sends these words on Etsy at its next poll."""
    workspace = app_state.workspace(request)
    outbox.approve(
        workspace, receipt, body.kind, body.text, ship_by_to=body.ship_by_to, now=utc_now()
    )
    return order_page(workspace, receipt)


@router.delete("/{receipt}/outbox", responses=refusals(_SENDING))
def cancel_message(request: Request, receipt: int) -> OrderPage:
    """**Cancel**: the approved message isn't sent, or a failed one is put aside."""
    workspace = app_state.workspace(request)
    outbox.cancel(workspace, receipt, now=utc_now())
    return order_page(workspace, receipt)


@router.post("/{receipt}/current-version", responses=refusals(_MISSING | _REFUSED))
def pick_version(request: Request, receipt: int, body: PickVersionRequest) -> OrderPage:
    """The version strip: only at Pick a proof or Review revision (interactions, *Design and
    versions*); a version the order doesn't have is refused too."""
    store = OrderStore(app_state.workspace(request))
    transitions.version_picked(store, receipt, version=body.version, at=utc_now())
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
    seller_actions.set_mockup(store, receipt, body, at=utc_now())
    return order_page(store.workspace, receipt)


@router.delete(
    "/{receipt}/mockup",
    responses=refusals(_MISSING | {409: "The mockup is locked: approved or blocked"}),
)
def reset_mockup(request: Request, receipt: int) -> OrderPage:
    """*Reset to listing*: the order uses the listing's proof mockup again."""
    store = OrderStore(app_state.workspace(request))
    seller_actions.set_mockup(store, receipt, None, at=utc_now())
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
    readings.read_as_seller(workspace, receipt, "custom", value, message=message, at=utc_now())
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
    readings.read_as_seller(workspace, receipt, "sent", body.kind, message=message, at=utc_now())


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
        at=utc_now(),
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
        at=utc_now(),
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
    seller_actions.make_extra_revision(store, receipt, at=utc_now())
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
    await run_in_threadpool(fulfilment.supply_print_file, workspace, receipt, data, at=utc_now())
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
    design_runs.request_print_file(workspace, receipt, at=utc_now())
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
    fulfilment.print_anyway(workspace, receipt, at=utc_now())
    return order_page(workspace, receipt)


@router.post("/{receipt}/retry", responses=refusals(_MISSING | {409: "The order isn't blocked"}))
def retry_order(request: Request, receipt: int) -> OrderPage:
    """**Retry now** on a blocked order: back to its step, its run queued again for the
    ``design_runs`` job, which starts it within a minute."""
    workspace = app_state.workspace(request)
    design_runs.retry(workspace, receipt, at=utc_now())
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
    design_runs.finish_resumed(workspace, receipt, run, at=utc_now())
    return order_page(workspace, receipt)


@router.get("/{receipt}/events", responses=refusals(_MISSING))
def stream_events(request: Request, receipt: int, heard: int | None = None) -> StreamingResponse:
    """``text/event-stream`` of the order's events past ``Last-Event-ID``, then each new one
    as it is appended (status changes, agent runs, messages), until the order is cancelled.
    ``heard`` is the page's ``conversation_entries``: a message since then is told of at once
    (technical design, *UI › Live updates*). A regular order's log holds its facts,
    so its page hears them too (ADR-0070)."""
    store = OrderStore(app_state.workspace(request))
    store.require(receipt)
    return event_stream(request, OrderEventLog(store, receipt, heard), lambda event: event.seq)


_IMAGES = refusals(
    {400: "Not a picture in the order's photo/ or versions/ folder", 404: "No such picture"}
)


PROOF_DESIGN_MAX: Final = 2000
"""Longest edge of the design a proof sends, in px."""


@router.get("/{receipt}/proof-design/{version}", responses=_IMAGES)
def proof_design_image(request: Request, receipt: int, version: str) -> Response:
    """A version as a proof sends it: a smaller copy, not the print file itself."""
    workspace = app_state.workspace(request)
    design = workspace.order_image(receipt, f"{layout.ORDER_VERSIONS_DIR}/{version}.png")
    if not design.is_file():
        raise HTTPException(status_code=404, detail=f"order {receipt} has no version {version!r}")
    return thumbnail_response(
        design,
        PROOF_DESIGN_MAX,
        if_none_match=request.headers.get("if-none-match"),
        cache_dir=workspace.cache("thumbnails"),
    )


@router.post(
    "/{receipt}/ship-by",
    responses=refusals({404: "No such order", 422: "Etsy wouldn't take that date"}),
)
def record_ship_by(request: Request, receipt: int, body: ShipByMove) -> OrderPage:
    """**I changed it on Etsy**: the seller moved the ship-by date without the extension."""
    workspace = app_state.workspace(request)
    ship_by.record_extension(workspace, receipt, body.to, at=utc_now())
    outbox.withdraw(workspace, receipt, outbox.SHIP_BY, now=utc_now())
    return order_page(workspace, receipt)


@router.get("/{receipt}/ship-by/note", responses=refusals({404: "No such order"}))
def ship_by_note(request: Request, receipt: int, to: AwareDatetime) -> ShipByNote:
    """The note for Etsy's *Update ship by date* dialog, filled for ``to``: a phone, which has
    no extension to fill it in, copies it to paste there."""
    workspace = app_state.workspace(request)
    return ShipByNote(note=ship_by.buyer_note(workspace, receipt, to, at=utc_now()))


@router.post("/{receipt}/ship-by/dismiss", responses=refusals({404: "No such order"}))
def dismiss_ship_by(request: Request, receipt: int) -> OrderPage:
    """No more late warnings about the order's present ship-by date."""
    workspace = app_state.workspace(request)
    ship_by.dismiss_risk(workspace, receipt)
    return order_page(workspace, receipt)
