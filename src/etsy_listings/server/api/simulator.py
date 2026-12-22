"""The buyer simulator's endpoints and pages (``etsy-listings simulator``). Every endpoint
answers 404 on a server that isn't a simulator. The pages sit at Etsy's own paths
(``/messages``, ``/your/orders/sold``), so the extension reads them with the routes and
selectors it uses on Etsy."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from starlette.responses import FileResponse, Response

from etsy_listings.core.application.custom_design_jobs import RECEIPTS_JOB
from etsy_listings.core.application.follow_up_jobs import FOLLOW_UPS_JOB
from etsy_listings.core.application.receipts import shown as receipts
from etsy_listings.core.application.receipts.receipt import Phase
from etsy_listings.core.application.simulator import conversations, purchases, shop
from etsy_listings.core.application.simulator.clients import (
    UPLOADS_PATH,
    StoredPrintifyOrderClient,
    StoredReceiptClient,
)
from etsy_listings.core.application.simulator.order_controls import Controls, add_stock_order
from etsy_listings.core.application.simulator.state import SimMessage, SimulatorState
from etsy_listings.core.application.simulator.workspace_copy import read_record
from etsy_listings.core.orders.transitions import Deadline
from etsy_listings.core.telemetry import active
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import from_object

DEADLINES_JOB = "deadlines"
PAGE_PATHS = (
    "/messages",
    "/messages/{rest:path}",
    "/your/orders/sold",
    "/simulator",
    "/simulator/purchase",
)
"""Etsy's paths the extension acts on, and the simulator's own purchase page."""


@dataclass(frozen=True)
class SimulatorMode:
    base_url: str
    """What the tester opens, such as ``http://localhost:8100``."""
    page: Path
    """The built simulator page, ``simulator.html`` beside the SPA's ``index.html``."""
    seed_pin_week: bool = False
    """Seed a ready pin week at start-up when the coming week has none (plan, P5)."""
    pin_agent: bool = False
    """Pin weeks run on the real T3 agent, in the simulator workspace's T3 project, rather than
    recording their turns: for trying real builds and AI scenes against the simulator."""


def _mode(request: Request) -> SimulatorMode:
    mode = app_state.services(request).simulator
    if mode is None:
        raise HTTPException(status_code=404, detail="This server isn't a buyer simulator.")
    return mode


Mode = Annotated[SimulatorMode, Depends(_mode)]
router = APIRouter(prefix="/api/simulator", tags=["simulator"])
config_router = APIRouter(tags=["app"])
ETSY_URL = "https://www.etsy.com"
_NOT_SIMULATOR = {404: "Not a simulator, or no such conversation"}


class AppConfig(BaseModel):
    etsy_url: str
    """Where the app's Etsy links point: Etsy, or a simulator's own pages."""
    simulator: bool
    telemetry: bool
    """Whether the server records timings, so the browser should send its own."""


@config_router.get("/api/app-config")
def app_config(request: Request) -> AppConfig:
    """What the web UI needs to know about the server it runs on. A simulator's Etsy links
    point at the address the page was opened on, so a phone on the network follows them."""
    simulator = app_state.services(request).simulator is not None
    return AppConfig(
        etsy_url=str(request.base_url).rstrip("/") if simulator else ETSY_URL,
        simulator=simulator,
        telemetry=active() is not None,
    )


class OrderState(BaseModel):
    status: str
    reminder: datetime | None
    print_anyway: datetime | None


class ConversationSummary(BaseModel):
    receipt: int
    buyer: str
    place: str
    unread: bool
    last_message: str | None
    last_sender: Literal["buyer", "seller"] | None
    last_at: datetime
    order: OrderState | None
    phase: Phase | None
    """Which record the app shows the order by; ``None`` until intake or the follow-ups sync
    has it."""
    follow_up: str | None
    """The follow-ups' status, while they own the order."""
    ship_by: datetime | None = None
    """Etsy's ship-by date, which the order page's *Update ship by date* moves."""


class SimulatorOverview(BaseModel):
    workspace: str
    copied_from: str | None
    copied_at: datetime | None
    conversations: list[ConversationSummary]


class SimFile(BaseModel):
    name: str
    url: str


class SimMessageOut(BaseModel):
    id: str
    sender: Literal["buyer", "seller"]
    text: str
    at: datetime
    files: list[SimFile]


class ConversationDetail(BaseModel):
    receipt: int
    buyer: str
    place: str
    unread: bool
    checkout_note: str | None
    created_at: datetime
    messages: list[SimMessageOut]
    order: OrderState | None


class SimVariant(BaseModel):
    colour: str
    size: str


class SimQuestion(BaseModel):
    id: str
    type: Literal["photo", "text", "choice"]
    label: str
    required: bool
    options: list[str]
    max_length: int | None


class SimListing(BaseModel):
    name: str
    title: str
    custom: bool
    """Designed per order from the buyer's answers; else a stock design."""
    variants: list[SimVariant]
    questions: list[SimQuestion]


class Purchased(BaseModel):
    receipt: int
    taken_in: bool
    """False when intake or the follow-ups sync didn't finish; the hourly runs take the
    order in later."""


class MarkConversations(BaseModel):
    receipts: list[int]
    unread: bool


class DeadlineSkipped(BaseModel):
    deadline: Deadline
    ran: bool


def _state(request: Request) -> SimulatorState:
    return SimulatorState(app_state.workspace(request).root)


def simulator_controls(request: Request) -> Controls:
    """The fakes a tester's order controls act on."""
    workspace = app_state.workspace(request)
    clients = app_state.services(request).clients
    orders = clients.printify_orders(workspace)
    receipts = clients.etsy_receipts(workspace.root)
    if not isinstance(orders, StoredPrintifyOrderClient) or not isinstance(
        receipts, StoredReceiptClient
    ):
        raise HTTPException(status_code=404, detail="This server isn't a buyer simulator.")
    return Controls(workspace, _state(request), orders, receipts)


def _order(view: conversations.OrderView | None) -> OrderState | None:
    if view is None:
        return None
    return from_object(OrderState, view)


@router.get("", responses=refusals(_NOT_SIMULATOR))
def overview(request: Request, _mode: Mode) -> SimulatorOverview:
    """The fake buyers' conversations, newest first, with their orders' statuses."""
    workspace = app_state.workspace(request)
    record = read_record(workspace.root)
    shown = {s.receipt.receipt: s for s in receipts.listed(workspace, now=datetime.now(UTC))}
    rows = []
    for found in conversations.conversations(workspace, _state(request)):
        c = found.conversation
        status = shown.get(c.receipt)
        last = c.messages[-1] if c.messages else None
        rows.append(
            from_object(
                ConversationSummary,
                c,
                last_message=last.text if last else c.checkout_note,
                last_sender=last.sender if last else None,
                last_at=last.at if last else c.created_at,
                order=_order(found.order),
                phase=status.phase if status else None,
                follow_up=status.label if status and status.followed else None,
                ship_by=status.receipt.follow_up.due_to_ship if status else None,
            )
        )
    return SimulatorOverview(
        workspace=str(workspace.root),
        copied_from=record.copied_from if record else None,
        copied_at=record.copied_at if record else None,
        conversations=rows,
    )


@router.get("/listings", responses=refusals(_NOT_SIMULATOR))
def listings(request: Request, _mode: Mode) -> list[SimListing]:
    """The deployed listings a fake buyer can buy, custom and stock."""
    return [
        from_object(
            SimListing,
            listing,
            variants=[SimVariant(colour=v.colour, size=v.size) for v in listing.variants],
            questions=[
                from_object(SimQuestion, q, options=list(q.options)) for q in listing.questions
            ],
        )
        for listing in shop.shop_listings(app_state.workspace(request))
    ]


@router.post("/purchases", responses=refusals({**_NOT_SIMULATOR, 422: "Not a purchase"}))
async def purchase(  # noqa: PLR0913 -- the checkout form's fields
    request: Request,
    *,
    mode: Mode,
    listing: Annotated[str, Form()],
    buyer: Annotated[str, Form()],
    country: Annotated[Literal["GB", "US"], Form()],
    colour: Annotated[str, Form()],
    size: Annotated[str, Form()],
    answers: Annotated[str, Form(description="JSON object: question id → answer")] = "{}",
    note: Annotated[str, Form()] = "",
    photo_question: Annotated[str, Form()] = "",
    photo: UploadFile | None = None,
    skip_design: Annotated[bool, Form()] = False,
) -> Purchased:
    """A fake buyer checks out: a paid receipt in the fake Etsy, then intake and the follow-ups
    sync at once. A custom order starts its photo check, or with ``skip_design`` is approved
    with a stand-in design and goes on to its print file; a stock order gets the Printify order
    Printify's Etsy sync would make."""
    try:
        answered = {str(k): str(v) for k, v in json.loads(answers).items()}
    except (ValueError, AttributeError) as exc:
        raise HTTPException(status_code=422, detail="answers is not a JSON object") from exc
    photos = {photo_question: await photo.read()} if photo is not None and photo_question else {}
    bought = purchases.Purchase(
        listing=listing,
        buyer=buyer,
        country=country,
        colour=colour,
        size=size,
        answers=answered,
        photos=photos,
        note=note.strip() or None,
        stand_in=skip_design,
    )
    workspace = app_state.workspace(request)
    receipt = await run_in_threadpool(
        purchases.place,
        workspace,
        _state(request),
        bought,
        base_url=mode.base_url,
        now=datetime.now(UTC),
    )
    custom = shop.shop_listing(workspace, listing).custom
    if not custom:
        await run_in_threadpool(add_stock_order, simulator_controls(request), receipt)
    jobs = [RECEIPTS_JOB, *(["print_files"] if custom and skip_design else []), FOLLOW_UPS_JOB]
    known = app_state.services(request).scheduler.job_names
    taken_in = all([await run_in_threadpool(_run, request, job) for job in jobs if job in known])
    return Purchased(receipt=receipt, taken_in=taken_in)


@router.get("/conversations/{receipt}", responses=refusals(_NOT_SIMULATOR))
def conversation(request: Request, receipt: int, _mode: Mode) -> ConversationDetail:
    """One conversation, oldest message first, with its order."""
    workspace = app_state.workspace(request)
    found = next(
        (
            view
            for view in conversations.conversations(workspace, _state(request))
            if view.conversation.receipt == receipt
        ),
        None,
    )
    if found is None:
        raise conversations.NoConversationError(receipt)
    c = found.conversation
    return from_object(
        ConversationDetail, c, messages=[_message(m) for m in c.messages], order=_order(found.order)
    )


def _message(message: SimMessage) -> SimMessageOut:
    return from_object(
        SimMessageOut,
        message,
        files=[SimFile(name=name, url=f"{UPLOADS_PATH}{name}") for name in message.files],
    )


@router.post(
    "/conversations/{receipt}/messages",
    responses=refusals({**_NOT_SIMULATOR, 422: "A message needs words or a file"}),
)
async def send_message(
    request: Request,
    *,
    receipt: int,
    _mode: Mode,
    sender: Annotated[Literal["buyer", "seller"], Form()],
    text: Annotated[str, Form()] = "",
    files: list[UploadFile] | None = None,
) -> SimMessageOut:
    """Either side sends in the conversation. A buyer's message marks it unread, for the
    extension to capture as it would on Etsy."""
    uploaded = [
        (await f.read(), Path(f.filename or "").suffix.lower() or ".png") for f in files or []
    ]
    message = await run_in_threadpool(
        conversations.send,
        _state(request),
        receipt,
        sender=sender,
        text=text,
        files=uploaded,
        now=datetime.now(UTC),
    )
    return _message(message)


class SimShipByMove(BaseModel):
    to: datetime
    note: str


@router.post(
    "/conversations/{receipt}/ship-by",
    responses=refusals({**_NOT_SIMULATOR, 404: "No such receipt or conversation"}),
)
def move_ship_by(request: Request, receipt: int, body: SimShipByMove, _mode: Mode) -> SimMessageOut:
    """Etsy's *Update ship by date* dialog: the receipt's ship-by date moves, and the note goes
    to the buyer."""
    message = conversations.move_ship_by(
        _state(request), receipt, to=body.to, note=body.note, now=datetime.now(UTC)
    )
    return _message(message)


@router.post("/conversations/mark", responses=refusals(_NOT_SIMULATOR))
def mark(request: Request, body: MarkConversations, _mode: Mode) -> Response:
    """Etsy's *Mark Read* and *Mark Unread*, for the inbox's selected rows."""
    conversations.mark(_state(request), body.receipts, unread=body.unread)
    return Response(status_code=204)


@router.post(
    "/conversations/{receipt}/skip-deadline",
    responses=refusals({**_NOT_SIMULATOR, 422: "No reply deadline is running"}),
)
def skip_deadline(request: Request, receipt: int, _mode: Mode) -> DeadlineSkipped:
    """Moves the order's next reply deadline to now and runs the deadlines job."""
    deadline = conversations.skip_to_next_deadline(
        app_state.workspace(request), receipt, now=datetime.now(UTC)
    )
    return DeadlineSkipped(deadline=deadline, ran=_run(request, DEADLINES_JOB))


def _run(request: Request, job: str) -> bool:
    scheduler = app_state.services(request).scheduler
    return job in scheduler.job_names and scheduler.run_now(job)


def add_pages(app: FastAPI, mode: SimulatorMode) -> None:
    """Before the SPA's fallback, which would otherwise answer these paths."""

    def page() -> Response:
        if not mode.page.is_file():
            return Response("The simulator page isn't built: run npm run build in src/ui.", 503)
        return FileResponse(mode.page)

    for path in PAGE_PATHS:
        app.add_api_route(path, page, methods=["GET"], include_in_schema=False)

    def upload(request: Request, name: str) -> Response:
        found = SimulatorState(app_state.workspace(request).root).upload_path(name)
        if found is None:
            raise HTTPException(status_code=404, detail="no such upload")
        return FileResponse(found)

    app.add_api_route(f"{UPLOADS_PATH}{{name}}", upload, methods=["GET"], include_in_schema=False)
