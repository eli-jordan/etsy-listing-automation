"""The seller's custom orders (technical design, *UI*; interactions, *Custom orders page*
and *The order page*). Every status change here goes through ``transitions``; no route
sends on Etsy or touches Printify."""

from __future__ import annotations

import time
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Final, get_args

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict
from starlette.concurrency import run_in_threadpool

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB
from etsy_listings.core.application.orders import design_runs, fulfilment, proofs, seller_actions
from etsy_listings.core.application.orders.intake import intake_alert
from etsy_listings.core.application.style_references import style_reference_file
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.config.custom_listing import (
    PROOF_MODEL_COSTS,
    CustomListing,
    ProofMockup,
    QuestionType,
)
from etsy_listings.core.orders import (
    Event,
    Order,
    OrderMockup,
    OrderStore,
    Status,
    Variant,
    transitions,
)
from etsy_listings.core.orders.presentation import STAGES, Group, Presentation, Tone, present
from etsy_listings.core.orders.runs import (
    RunJob,
    RunLogLine,
    RunMissingError,
    RunRecord,
    RunState,
    order_runs,
    receipt_of,
)
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.media_files import serve_file
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import (
    PickVersionRequest,
    ReclassifyRequest,
    StartRunRequest,
)
from etsy_listings.server.api.sse import event_stream
from etsy_listings.server.api.thumbnails import thumbnail_response

router = APIRouter(prefix="/api/orders", tags=["orders"])

_MISSING: Final = {404: "No such custom order"}
_REFUSED: Final = {409: "The order's status forbids it"}
_STREAM_ENDS: Final[frozenset[Status]] = frozenset({"closed", "cancelled"})
_GROUP_ORDER: Final[dict[Group, int]] = {"needs_you": 0, "waiting": 1, "done": 2}


class OrderRow(BaseModel):
    """A row of the Custom orders page; the whole row opens the order."""

    receipt: int
    listing: str
    ordered_at: datetime
    buyer_first_name: str | None
    variant: Variant
    ship_by: datetime | None
    answers: dict[str, str]
    """For search by pet or name, and the row's photo."""
    status: Status
    label: str
    tone: Tone
    group: Group
    next: str
    """The Next column: the Next card's title."""
    photo: str | None
    """The row's picture under ``/images/``: the photo check's crop once there is one, else
    the buyer's first photo."""


class OrderList(BaseModel):
    orders: list[OrderRow]
    """Needs you, then Waiting, then Done; newest first in each."""
    needs_you: int
    """The nav badge."""
    synced_at: datetime | None
    """When the app last finished taking in receipts from Etsy."""
    extension_alert: str | None
    """The Chrome extension's last capture read nothing: Etsy's markup may have changed."""
    intake_alert: str | None = None
    """The last few order syncs with Etsy all failed, with the last one's error; the next sync
    that works clears it."""


class OrderRun(BaseModel):
    """A design run on the order page: its state, its T3 thread (*Open agent session*) and
    the lines it logged. Named apart from the backup's ``RunRecord`` in the contract."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    """``<receipt>-<n>``, so a run id names its order."""
    receipt: int
    job: RunJob
    notes: str = ""
    """What the seller typed when they asked for the run."""
    state: RunState = "queued"
    queued_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    thread_id: str | None = None
    link: str | None = None
    versions: list[str] = []
    log: list[RunLogLine] = []
    photo_problem: str | None = None
    messages: list[str] = []
    resumed_at: datetime | None = None

    @classmethod
    def of(cls, record: RunRecord) -> OrderRun:
        return cls.model_validate(record.model_dump(include=set(cls.model_fields)))


class OrderEvent(Event):
    """A timeline entry: one line of ``events.jsonl``. Named apart from the preparation
    job's ``Event`` in the contract."""


class OrderQuestion(BaseModel):
    """One of the listing's questions, naming the buyer's answer stored under its id."""

    id: str
    type: QuestionType
    label: str


class EditorModel(BaseModel):
    id: str
    cost: Decimal | None
    """US dollars per generation; ``None`` for a model the app has no price for."""


class DesignEditorFacts(BaseModel):
    """What the Design editor offers beside the order (interactions, *Design editor*)."""

    models: list[EditorModel]
    """The listing's models, the only ones a run may use, in the listing's order."""
    free_revisions: int
    max_generations: int
    """The shop's budget for one run, the editor's starting most."""
    style_reference: bool
    """Whether ``/style-reference`` serves the listing's reference image."""


class BuyerReading(BaseModel):
    """How a buyer message reads now: the seller's last *Not right?*, else the classify run's
    reading."""

    classification: transitions.Classification
    action: str | None
    """What the reading did to the order; ``None`` once the seller re-ran it."""


class OrderPage(BaseModel):
    """The order page: the snapshot with its versions, how its status reads, the timeline
    (oldest first) and the order's design runs (oldest first)."""

    order: Order
    questions: list[OrderQuestion]
    """The listing's questions now; empty once the listing is gone."""
    listing_mockup: ProofMockup | None
    """The listing's proof mockup, which the order uses unless it has its own."""
    colour_slug: str
    """The ordered colour as mockup templates name their photos."""
    presentation: Presentation
    stages: list[str]
    timeline: list[OrderEvent]
    readings: dict[str, BuyerReading]
    """Buyer message event id → how it reads now, for each message that has a reading."""
    change_request: str
    """The buyer's latest change request, which the Design editor's notes start from."""
    runs: list[OrderRun]
    editor: DesignEditorFacts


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
    The log is done once the order is closed or cancelled; nothing it shows happens after."""

    POLL_SECONDS: Final = 0.2

    def __init__(self, store: OrderStore, receipt: int) -> None:
        self._store = store
        self._receipt = receipt

    def wait_for_events(
        self, after: int, /, *, timeout: float
    ) -> tuple[list[OrderStreamEvent], bool]:
        end = time.monotonic() + timeout
        while True:
            done = self._store.require(self._receipt).status in _STREAM_ENDS
            events = self._store.events(self._receipt)[after:]
            if events or done or time.monotonic() >= end:
                streamed = [
                    OrderStreamEvent(seq=seq, **event.model_dump())
                    for seq, event in enumerate(events, start=after + 1)
                ]
                return streamed, done
            time.sleep(self.POLL_SECONDS)


@router.get("")
def list_orders(request: Request) -> OrderList:
    workspace = app_state.workspace(request)
    settings = workspace.capture_settings().custom_designs
    rows: list[OrderRow] = []
    currency = workspace.defaults.etsy.currency
    for order in OrderStore(workspace).all():
        shown = present(order, settings, shop_currency=currency)
        rows.append(
            OrderRow(
                receipt=order.receipt,
                listing=order.listing,
                ordered_at=order.ordered_at,
                buyer_first_name=order.buyer_first_name,
                variant=order.variant,
                ship_by=order.ship_by,
                answers=order.answers,
                status=order.status,
                label=shown.label,
                tone=shown.tone,
                group=shown.group,
                next=shown.next.title,
                photo=_row_photo(workspace, order),
            )
        )
    rows.sort(key=lambda row: row.ordered_at, reverse=True)
    rows.sort(key=lambda row: _GROUP_ORDER[row.group])
    return OrderList(
        orders=rows,
        needs_you=sum(row.group == "needs_you" for row in rows),
        synced_at=app_state.scheduler(request).last_completed(RECEIPTS_JOB),
        extension_alert=capture_alert(workspace),
        intake_alert=intake_alert(workspace),
    )


@router.post(
    "/sync",
    responses=refusals(
        {
            502: "Taking in receipts failed; the server log says why",
            503: "This server doesn't take in custom orders",
        }
    ),
)
def sync_orders(request: Request) -> OrderList:
    """**Sync orders**: take in new receipts and cancellations from Etsy now, after any
    hourly run already going, then list the orders."""
    scheduler = app_state.scheduler(request)
    if RECEIPTS_JOB not in scheduler.job_names:
        raise HTTPException(status_code=503, detail="This server doesn't sync custom orders.")
    if not scheduler.run_now(RECEIPTS_JOB):
        raise HTTPException(
            status_code=502, detail="The sync with Etsy didn't finish; the server log says why."
        )
    return list_orders(request)


def _row_photo(workspace: Workspace, order: Order) -> str | None:
    """None once retention deleted the photo folder, so the list asks for no deleted file."""
    if order.buyer_data_deleted_at is not None:
        return None
    crop = f"{layout.ORDER_PHOTO_DIR}/{layout.ORDER_CROP_FILE}"
    if (workspace.order_dir(order.receipt) / crop).is_file():
        return crop
    photos = (a for a in order.answers.values() if a.startswith(f"{layout.ORDER_PHOTO_DIR}/"))
    return next(photos, None)


@router.get("/{receipt}", responses=refusals(_MISSING))
def get_order(request: Request, receipt: int) -> OrderPage:
    return _page(OrderStore(app_state.workspace(request)), receipt)


@router.post("/{receipt}/current-version", responses=refusals(_MISSING | _REFUSED))
def pick_version(request: Request, receipt: int, body: PickVersionRequest) -> OrderPage:
    """The version strip: only at Pick a proof or Review revision (interactions, *Design and
    versions*); a version the order doesn't have is refused too."""
    store = OrderStore(app_state.workspace(request))
    transitions.version_picked(store, receipt, version=body.version, at=_now())
    return _page(store, receipt)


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
    return _page(store, receipt)


@router.delete(
    "/{receipt}/mockup",
    responses=refusals(_MISSING | {409: "The mockup is locked: approved or blocked"}),
)
def reset_mockup(request: Request, receipt: int) -> OrderPage:
    """*Reset to listing*: the order uses the listing's proof mockup again."""
    store = OrderStore(app_state.workspace(request))
    seller_actions.set_mockup(store, receipt, None, at=_now())
    return _page(store, receipt)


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
    store = OrderStore(app_state.workspace(request))
    seller_actions.reclassify(store, receipt, message, body.classification, at=_now())
    return _page(store, receipt)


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
    return _page(OrderStore(workspace), receipt)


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
    return _page(store, receipt)


@router.post(
    "/{receipt}/sessions",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "The order's status forbids design work, there is no T3 project, or T3 Code "
            "didn't start the session",
            422: "A model the listing doesn't allow",
        }
    ),
)
def open_session(request: Request, receipt: int, body: StartRunRequest) -> OrderPage:
    """*Work on this with an agent*: open the design skill in a T3 Code thread the seller
    works in, without waiting on it; the order page's runs and timeline carry its link."""
    workspace = app_state.workspace(request)
    design_runs.open_session(
        workspace,
        receipt,
        T3Client(app_state.clients(request).cli_host),
        job=body.job,
        at=_now(),
        notes=body.notes,
        budget=body.budget,
        models=body.models,
    )
    return _page(OrderStore(workspace), receipt)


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
    return await run_in_threadpool(_page, OrderStore(workspace), receipt)


@router.post(
    "/{receipt}/print-file-session",
    status_code=201,
    responses=refusals(
        _MISSING
        | {
            409: "The order isn't blocked on its print file, there is no T3 project, or T3 "
            "Code didn't start the session"
        }
    ),
)
def open_print_file_session(request: Request, receipt: int) -> OrderPage:
    """**Fix with an agent**: a T3 Code session that only makes a print file from the approved
    design; the file it supplies is checked at once."""
    workspace = app_state.workspace(request)
    design_runs.open_session(
        workspace,
        receipt,
        T3Client(app_state.clients(request).cli_host),
        job="print-file",
        at=_now(),
    )
    return _page(OrderStore(workspace), receipt)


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
    return _page(OrderStore(workspace), receipt)


@router.post("/{receipt}/retry", responses=refusals(_MISSING | {409: "The order isn't blocked"}))
def retry_order(request: Request, receipt: int) -> OrderPage:
    """**Retry now** on a blocked order: back to its step, its run queued again for the
    ``design_runs`` job, which starts it within a minute."""
    workspace = app_state.workspace(request)
    design_runs.retry(workspace, receipt, at=_now())
    return _page(OrderStore(workspace), receipt)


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
        raise RunMissingError(run)
    design_runs.finish_resumed(workspace, run, at=_now())
    return _page(OrderStore(workspace), receipt)


@router.get("/{receipt}/events", responses=refusals(_MISSING))
def stream_events(request: Request, receipt: int) -> StreamingResponse:
    """``text/event-stream`` of the order's events past ``Last-Event-ID``, then each new one
    as it is appended (status changes, agent runs, messages), until the order is closed or
    cancelled (technical design, *UI › Live updates*)."""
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
    listing = OrderStore(workspace).require(receipt).listing
    found = style_reference_file(workspace, listing, _custom_listing(workspace, listing))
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


def _custom_listing(workspace: Workspace, name: str) -> CustomListing | None:
    try:
        return workspace.load_listing(name).custom
    except (OSError, ValueError):
        return None


def _page(store: OrderStore, receipt: int) -> OrderPage:
    order = store.require(receipt)
    workspace = store.workspace
    settings = workspace.capture_settings().custom_designs
    custom = _custom_listing(workspace, order.listing)
    events = store.events(receipt)
    readings = _readings(events)
    return OrderPage(
        order=order,
        questions=[
            OrderQuestion(id=q.id, type=q.type, label=q.label)
            for q in (custom.questions if custom else [])
        ],
        listing_mockup=custom.proof_mockup if custom else None,
        colour_slug=proofs.colour_slug(workspace, order.variant.colour),
        presentation=present(order, settings, shop_currency=workspace.defaults.etsy.currency),
        stages=list(STAGES),
        timeline=[OrderEvent.model_validate(e.model_dump()) for e in events],
        readings=readings,
        change_request=_change_request(events, readings),
        runs=[OrderRun.of(r) for r in order_runs(store.workspace, receipt)],
        editor=_editor(workspace, order, custom, settings),
    )


_CLASSIFICATIONS: Final = frozenset(get_args(transitions.Classification))


def _readings(events: list[Event]) -> dict[str, BuyerReading]:
    readings: dict[str, BuyerReading] = {}
    for message in (e for e in events if e.kind == "buyer_message"):
        reading = seller_actions.latest_reading(message, events)
        classification = reading.get("classification")
        if classification not in _CLASSIFICATIONS:
            continue
        action = reading.get("action")
        shown = (
            action if isinstance(action, str) and action and "reclassified" not in reading else None
        )
        readings[message.id] = BuyerReading.model_validate(
            {"classification": classification, "action": shown}
        )
    return readings


def _change_request(events: list[Event], readings: dict[str, BuyerReading]) -> str:
    asked = [e for e in events if e.id in readings and readings[e.id].classification == "changes"]
    text = asked[-1].payload.get("text") if asked else None
    return text if isinstance(text, str) else ""


def _editor(
    workspace: Workspace,
    order: Order,
    custom: CustomListing | None,
    settings: CustomDesignsSettings,
) -> DesignEditorFacts:
    models = dict.fromkeys(proof.model for proof in custom.proofs) if custom else {}
    return DesignEditorFacts(
        models=[EditorModel(id=m, cost=PROOF_MODEL_COSTS.get(m)) for m in models],
        free_revisions=settings.free_revisions,
        max_generations=settings.budget.max_generations,
        style_reference=style_reference_file(workspace, order.listing, custom) is not None,
    )
