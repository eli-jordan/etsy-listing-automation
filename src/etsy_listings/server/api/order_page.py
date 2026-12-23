"""The order page's one payload (ADR-0074): what every receipt shows, its custom part while it
has one and its follow-up. ``GET /api/orders/{receipt}`` answers it for every order, and every
action on the page, custom or follow-up, answers with it too."""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.application.follow_ups.messages import product_name
from etsy_listings.core.application.follow_ups.sync import sync_state
from etsy_listings.core.application.orders import buyer_replies, proofs
from etsy_listings.core.application.receipts import outbox
from etsy_listings.core.application.receipts.outbox import Delivered, OutboxState
from etsy_listings.core.application.receipts.panel import panel
from etsy_listings.core.application.receipts.receipt import Phase
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.application.receipts.sent import label
from etsy_listings.core.application.receipts.shown import (
    FollowUpView,
    NextStep,
    ReceiptShown,
    receipt_shown,
)
from etsy_listings.core.application.receipts.stages import Stage
from etsy_listings.core.application.style_references import style_reference_file
from etsy_listings.core.config.custom_listing import (
    PROOF_MODEL_COSTS,
    CustomListing,
    ProofMockup,
    QuestionType,
)
from etsy_listings.core.config.follow_ups import FOLLOW_UP_TITLES, FollowUpKind
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.conversations.model import ReadBy
from etsy_listings.core.follow_ups.model import Reading
from etsy_listings.core.follow_ups.progress import Group, ReplyAction, Standing, StepSkip, StepState
from etsy_listings.core.orders import (
    CustomPart,
    Event,
    OrderStore,
    Parcel,
    ReceiptFields,
    ship_by,
    transitions,
)
from etsy_listings.core.orders.presentation import Presentation, Tone, printify_order_url
from etsy_listings.core.orders.runs import (
    AgentThread,
    RunJob,
    RunLogLine,
    RunRecord,
    RunState,
    order_runs,
    order_thread,
)
from etsy_listings.core.orders.store import OrderNotFoundError
from etsy_listings.core.orders.timeline import AskingCard, TimelineEntry
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.proof_attachments import approved_with, proof_attachments
from etsy_listings.server.api.schemas import ExtensionAttachment, from_object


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
    """A timeline entry: one row of ``order_events``. Named apart from the preparation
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
    """Whether ``/api/files/style-references/<listing>/`` serves the listing's reference image."""


class OrderView(CustomPart):
    """The custom part with the order's own fields the page shows (plan P2): the buyer, the
    dates, Printify's order and the parcels."""

    ordered_at: datetime
    buyer_first_name: str | None = None
    ship_by: datetime | None = None
    printify_order_id: str | None = None
    printify_order_label: str | None = None
    parcels: list[Parcel]

    @classmethod
    def of(cls, custom: CustomPart, order: ReceiptFields) -> OrderView:
        shared = order.model_dump(include=set(cls.model_fields) - set(CustomPart.model_fields))
        shared["ship_by"] = order.due_to_ship
        return cls.model_validate({**custom.model_dump(), **shared})


class CustomPage(BaseModel):
    """A custom order's part of the page: the snapshot with its versions, how its status reads
    and the order's design runs (oldest first), with what its tools need."""

    order: OrderView
    questions: list[OrderQuestion]
    """The listing's questions now; empty once the listing is gone."""
    listing_mockup: ProofMockup | None
    """The listing's proof mockup, which the order uses unless it has its own."""
    colour_slug: str
    """The ordered colour as mockup templates name their photos."""
    presentation: Presentation
    change_request: str
    """The buyer's latest change request, which the Design editor's notes start from."""
    runs: list[OrderRun]
    thread: AgentThread | None
    """The order's one T3 thread, which **Open agent session** links to once it exists."""
    editor: DesignEditorFacts


class OrderPeople(BaseModel):
    """Who bought an order and who it ships to, often the same person."""

    buyer: str | None
    """The name on the buyer's Etsy account; ``None`` when Etsy hasn't given it."""
    recipient: str | None
    """The name on the shipping address; ``None`` on an order taken in before it was read, and
    once retention cleared it."""

    @classmethod
    def of(cls, f: ReceiptFields) -> OrderPeople:
        # Until it is looked up, the first name is the address's: on a gift, not the buyer's.
        known = f.buyer_name_looked_up or not f.is_gift
        return cls(
            buyer=f.buyer_name or (f.buyer_first_name if known else None),
            recipient=f.recipient_name,
        )


def printify_page(f: ReceiptFields, *, custom: bool) -> str | None:
    """The order on Printify's website; ``None`` for a custom order not made there yet.
    Printify takes a regular order from Etsy itself, so one it hasn't numbered opens its order
    list."""
    if custom and f.printify_order_id is None:
        return None
    return printify_order_url(f.printify_order_label)


class OrderShipBy(BaseModel):
    """An unshipped order's dates: Etsy's, Printify's, and the ones Etsy would still take."""

    due: datetime
    """The ship-by date that holds now, the moved one when it was moved."""
    moved_from: datetime | None
    """Etsy's first date, once the seller moved it."""
    printify_ships_at: datetime | None
    """When Printify expects to ship it."""
    risk: str | None
    """Why it may ship late, once the date is near."""
    why: str | None
    """The risk in words, unless the two dates already say it."""
    can_extend: bool
    """Etsy takes one change, before the original date passes."""
    dates: list[datetime]
    """The later dates to offer, each after Printify's estimate; empty when Etsy's limit comes
    before the estimate."""
    suggested: datetime | None
    held: str | None = None
    """Why a new date can't be approved yet: the order's message hasn't gone."""

    @classmethod
    def of(cls, shown: ReceiptShown, now: datetime) -> OrderShipBy | None:
        f = shown.receipt.follow_up
        if f.due_to_ship is None or not ship_by.waits_to_ship(f):
            return None
        return cls(
            due=f.due_to_ship,
            moved_from=f.ship_by_change.original if f.ship_by_change else None,
            printify_ships_at=f.printify_ship.ships_at if f.printify_ship else None,
            risk=shown.ship_by_risk,
            why=shown.ship_by_why,
            can_extend=ship_by.can_extend(f, now),
            dates=ship_by.extension_dates(f, now),
            suggested=ship_by.suggested_date(f, now),
            held=shown.ship_by_held,
        )


class FollowUpParcel(BaseModel):
    number: str
    carrier: str
    url: str | None


class FollowUpStep(BaseModel):
    kind: FollowUpKind
    title: str
    state: StepState
    note: str
    """Shown before :attr:`at` when there is one: "Sent", "From", "Off"."""
    at: datetime | None
    skipped: StepSkip | None
    """Why the step is skipped; ``seller`` is the seller's own skip, which they can undo."""


class FollowUpReply(BaseModel):
    text: str
    at: datetime
    reading: Reading | None
    """``None`` while it is being read, or when reading failed."""
    read_by: ReadBy | None
    note: str | None
    read_error: str | None


class FollowUpReview(BaseModel):
    rating: int
    text: str | None
    at: datetime


class FollowUpItem(BaseModel):
    title: str
    variant: str | None
    quantity: int
    listing: str | None
    """The workspace listing it was bought from."""
    listing_image_url: str | None = None
    """The first image Etsy lists for this item."""


class FollowUpRow(BaseModel):
    """The order's follow-up part of the page: what was bought, the dates, and its shipped
    message, delivered check-in and review request."""

    buyer_first_name: str | None
    product: str | None
    """The first item's lead title phrase, "and N more" for the rest."""
    items: list[FollowUpItem]
    ordered_at: datetime
    ship_by: datetime | None
    shipped_at: datetime | None
    delivered_at: datetime | None
    parcels: list[FollowUpParcel]
    standing: Standing
    """Where the follow-ups stand; :attr:`label` says it for the seller."""
    group: Group
    label: str
    tone: Tone
    """The status tag's colour, as the Orders page shows it."""
    next: str
    printify_approval_url: str | None = None
    """Opens the held order in Printify for the seller to approve."""
    due: FollowUpKind | None
    due_since: datetime | None
    message: str | None
    """The due message, filled for this order: what *Send on Etsy* puts in the reply box."""
    reply: FollowUpReply | None
    reply_action: ReplyAction | None
    can_prepare_review_request: bool = False
    review: FollowUpReview | None
    steps: list[FollowUpStep]
    thread_link: str | None
    """The order's one T3 Code thread, once a reply to the check-in is read there."""


class OrderDraft(BaseModel):
    """The message the order sends next, as the app drafts it: the end of the timeline, for the
    seller to edit and send."""

    kind: PanelKind
    tag: str
    text: str
    attachments: list[ExtensionAttachment]
    """A proof's images, which go with it."""


class OrderOutgoing(BaseModel):
    """A message the seller approved, on its way through the extension."""

    kind: PanelKind
    tag: str
    text: str
    ship_by_to: datetime | None
    state: OutboxState
    approved_at: datetime
    sent_at: datetime | None
    failed_at: datetime | None
    error: str | None
    maybe_sent: bool
    """It failed after the press: the seller checks the conversation first."""
    retry_at: datetime | None
    """When a ``retrying`` message goes back to the extension."""
    version: str | None
    """The version a proof was approved with."""
    attachments: list[ExtensionAttachment]


class ExtensionPresence(BaseModel):
    online: bool
    """The extension polled within the last three minutes."""
    seen_at: datetime | None


class OrderPage(BaseModel):
    """The order page, for every order: the receipt's phase, stepper and timeline, its custom
    part while it is a custom order, and its follow-up."""

    receipt: int
    conversation_id: int | None
    """The buyer's Etsy conversation, once the extension has read it."""
    phase: Phase
    """``follow_ups`` once the follow-up owns the receipt: a regular order always, a custom
    order once it has shipped, when the follow-up's Next card and steps carry on from its own."""
    label: str
    """The receipt's status, as its Orders row shows it."""
    tone: Tone
    group: Group
    waiting: bool
    """Nothing for the seller to do until someone else acts: the stepper's look."""
    next_step: NextStep
    """The one thing to do now, as its Orders row condenses it (ADR-0074)."""
    stages: list[Stage]
    """The stepper: a custom order's own stages, then the follow-up's from Delivered on once
    the follow-up owns the receipt; a regular order's are the follow-up's."""
    timeline: list[OrderEvent]
    """The log as stored: the event stream's ``seq`` counts it (ADR-0070)."""
    conversation_entries: int
    """How many entries the receipt's conversation had, for the event stream to tell of any
    since (``heard``)."""
    ended: bool
    """Nothing more happens to the order: it was cancelled, so the event stream ends. A
    delivered custom order has not ended, because its follow-up carries on."""
    entries: list[TimelineEntry]
    """The receipt's timeline as the page shows it, oldest first: the log, the follow-up and
    the conversation, each message once."""
    asking: AskingCard | None
    """A message the seller sent that no T3 Code turn could place."""
    custom: CustomPage | None
    """``None`` for a regular order."""
    follow_up: FollowUpRow
    printify_url: str | None
    """The order on Printify's website; ``None`` for a custom order not made there yet."""
    people: OrderPeople
    ship_by: OrderShipBy | None
    """``None`` once the order shipped or was cancelled, or when Etsy gives no date."""
    draft: OrderDraft | None
    """The message to review and send now; ``None`` while one is on its way."""
    outgoing: OrderOutgoing | None
    """The message the seller approved, until it is read into the conversation."""
    delivered: list[Delivered]
    """The timeline's messages the extension sent, by message id."""
    extension: ExtensionPresence


def order_page(workspace: Workspace, receipt: int) -> OrderPage:
    now = datetime.now(UTC)
    store = OrderStore(workspace)
    # Counted before the rest is read: what comes in between is told of again, never missed.
    log = store.events(receipt)
    said = ConversationStore(workspace).size(receipt)
    shown = receipt_shown(workspace, receipt, now=now)
    if shown is None:
        raise OrderNotFoundError(receipt, custom=False)
    found = shown.receipt
    return from_object(
        OrderPage,
        shown,
        receipt=receipt,
        conversation_id=found.conversation_id,
        timeline=[OrderEvent.model_validate(e.model_dump()) for e in log],
        conversation_entries=said,
        ended=transitions.finished(store.require(receipt)),
        custom=_custom(workspace, shown),
        follow_up=_follow_up(workspace, shown),
        printify_url=printify_page(found.follow_up, custom=found.order is not None),
        people=OrderPeople.of(found.follow_up),
        ship_by=OrderShipBy.of(shown, now),
        **_sending(workspace, shown, now),
    )


def _sending(workspace: Workspace, shown: ReceiptShown, now: datetime) -> dict[str, object]:
    """The draft at the timeline's end, or the approved message on its way, and the Next step
    beside them."""
    receipt, going = shown.receipt.receipt, shown.outgoing
    outgoing = None
    if going is not None:
        outgoing = from_object(
            OrderOutgoing,
            going,
            tag=label(going.kind),
            attachments=approved_with(workspace, going),
        )
    drafted = _draft(workspace, receipt, now) if outgoing is None else None
    return {
        "next_step": shown.next_step_beside(drafted.kind if drafted else None),
        "draft": drafted,
        "outgoing": outgoing,
        "delivered": outbox.delivered(workspace, receipt),
        "extension": ExtensionPresence(
            online=outbox.online(workspace, now=now), seen_at=outbox.last_seen(workspace)
        ),
    }


def _draft(workspace: Workspace, receipt: int, now: datetime) -> OrderDraft | None:
    shown = panel(workspace, receipt, None, now=now)
    message = shown.message if shown else None
    if message is None:
        return None
    return OrderDraft(
        kind=message.kind,
        tag=label(message.kind),
        text=message.text,
        attachments=proof_attachments(workspace, shown.proof) if shown and shown.proof else [],
    )


def custom_listing(workspace: Workspace, name: str) -> CustomListing | None:
    try:
        return workspace.load_listing(name).custom
    except (OSError, ValueError):
        return None


def _custom(workspace: Workspace, shown: ReceiptShown) -> CustomPage | None:
    found, presentation = shown.receipt, shown.presentation
    order = found.order
    if order is None or presentation is None:
        return None
    receipt = found.follow_up.receipt
    custom = custom_listing(workspace, order.listing)
    budget = workspace.capture_settings().custom_designs
    models = dict.fromkeys(proof.model for proof in custom.proofs) if custom else {}
    return CustomPage(
        order=OrderView.of(order, found.follow_up),
        questions=[from_object(OrderQuestion, q) for q in (custom.questions if custom else [])],
        listing_mockup=custom.proof_mockup if custom else None,
        colour_slug=proofs.colour_slug(workspace, order.variant.colour),
        presentation=presentation,
        change_request=buyer_replies.change_request(found.conversation),
        runs=[OrderRun.of(r) for r in order_runs(workspace, receipt)],
        thread=order_thread(workspace, receipt),
        editor=DesignEditorFacts(
            models=[EditorModel(id=m, cost=PROOF_MODEL_COSTS.get(m)) for m in models],
            free_revisions=budget.free_revisions,
            max_generations=budget.budget.max_generations,
            style_reference=style_reference_file(workspace, order.listing, custom) is not None,
        ),
    )


def _follow_up(workspace: Workspace, receipt: ReceiptShown) -> FollowUpRow:
    v = receipt.follow_up
    f, shown = v.follow_up, v.progress
    images = sync_state(workspace).listing_images
    return from_object(
        FollowUpRow,
        shown,
        buyer_first_name=f.buyer_first_name,
        product=product_name(f),
        items=[
            from_object(
                FollowUpItem,
                i,
                title=i.display_title,
                listing_image_url=images.get(i.listing_id) if i.listing_id else None,
            )
            for i in f.items
        ],
        ordered_at=f.ordered_at,
        ship_by=f.due_to_ship,
        shipped_at=f.shipped_at,
        delivered_at=f.delivered_at,
        parcels=f.parcels,
        printify_approval_url=shown.action.url if shown.action else None,
        message=v.message,
        reply=_reply(v),
        review=f.review,
        steps=[from_object(FollowUpStep, s, title=FOLLOW_UP_TITLES[s.kind]) for s in shown.steps],
        thread_link=receipt.thread_link,
    )


def _reply(v: FollowUpView) -> FollowUpReply | None:
    reply = v.reply
    if reply is None:
        return None
    return from_object(FollowUpReply, reply)
