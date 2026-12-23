"""How a receipt is shown: its status, Next card, stepper, timeline and asking card, read from
its custom part until that ships and from its follow-up after it and for a regular order, so
no page or list decides the phase itself."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from functools import cached_property
from typing import Final, Literal

from pydantic import BaseModel

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.application.orders.proofs import PROOF_KINDS
from etsy_listings.core.application.receipts import outbox, sent
from etsy_listings.core.application.receipts.receipt import Phase, Receipt, load, load_all
from etsy_listings.core.application.receipts.sendable import PanelKind, asked
from etsy_listings.core.application.receipts.stages import Stage, custom_stages, follow_up_stages
from etsy_listings.core.application.receipts.timeline import (
    asking_card,
    order_thread_link,
    receipt_timeline,
)
from etsy_listings.core.config.follow_ups import FollowUpKind, as_follow_up_kind
from etsy_listings.core.config.settings import Settings
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import Progress, open_reply, progress
from etsy_listings.core.follow_ups.replies import Reply, replies
from etsy_listings.core.orders import ship_by
from etsy_listings.core.orders.presentation import (
    Group,
    NextAction,
    NextCard,
    Presentation,
    Tone,
    present,
)
from etsy_listings.core.orders.timeline import AskingCard, TimelineEntry
from etsy_listings.core.wire import WIRE
from etsy_listings.core.workspace.workspace import Workspace

ASKING: Final = "What was this message?"
"""The status of a receipt with a seller message no turn could place, whatever its phase."""

_DELIVERED: Final = 2
"""Where a custom order's stages hand over to the follow-up's: Ordered and Shipped are its own."""

NextKind = Literal[
    "ship_by",
    "on_its_way",
    "printify_approval",
    "custom",
    "due_message",
    "reply",
    "review_request",
    "standing",
]
"""Which step a receipt's Next is, so a page or a list knows which buttons go with it."""


MessageDoes = Literal["review", "hand_off", "wait", "settle"]


class StepMessage(BaseModel):
    """What the Next step does about its message to the buyer, and the words for it: the order
    page, the Orders row and the phone's swipe draw it and decide nothing."""

    model_config = WIRE

    does: MessageDoes
    """``review`` it at the timeline's end; ``hand_off`` to Etsy, when the order page drafted
    nothing; ``wait`` while an approved one is on its way; ``settle`` one that failed for good."""
    kind: PanelKind | None
    """The message to send, or the approved one on its way or failed."""
    review: str | None = None
    """The Next card's button to the message at the timeline's end, *Review the proof*, or
    *Review Candidate A* while the seller has several to pick from: for a message the step sends,
    to review or to settle. ``None`` where the step keeps its own buttons."""
    says: str | None = None
    """Where an approved message has got to, in a line: *Approved, sending soon*."""
    error: str | None = None
    """Why a message that failed for good didn't go."""


class NextStep(NextCard):
    """The one thing to do now for a receipt, in the custom part's Next card shape. The order
    page and the Orders list both show it; neither picks it."""

    kind: NextKind
    message: StepMessage | None = None
    """What to do about the order's message: the step's own, or the one approved."""


_SEND_ON_ETSY: Final = NextAction(label="Send on Etsy", does="etsy")


LATE: Final = "Ship-by date at risk"


@dataclass(frozen=True)
class FollowUpView:
    follow_up: FollowUp
    progress: Progress
    message: str | None
    """The due message, filled for this order."""
    reply: Reply | None
    """The buyer's reply to the check-in while it is open, else the latest."""
    replies: list[Reply]


@dataclass(frozen=True)
class _Context:
    """What every receipt of one read shares, loaded once for a whole list."""

    workspace: Workspace
    settings: Settings
    currency: str
    now: datetime
    outgoing: Mapping[int, outbox.Outgoing]
    """Each order's message the seller approved, until the conversation shows it."""


@dataclass(frozen=True)
class ReceiptShown:
    receipt: Receipt
    presentation: Presentation | None
    """The custom part's, whatever the phase (the order page shows its tools after shipping
    too); ``None`` for a regular order."""
    _context: _Context = field(repr=False, compare=False)

    @property
    def phase(self) -> Phase:
        return self.receipt.phase

    @cached_property
    def follow_up(self) -> FollowUpView:
        """The follow-up's view in either phase, as its own page shows it."""
        return _view(self._context, self.receipt)

    @property
    def followed(self) -> FollowUpView | None:
        """The follow-up's view while it owns the receipt."""
        return self.follow_up if self.phase == "follow_ups" else None

    @property
    def card(self) -> NextCard | None:
        """The custom part's Next card while it owns the receipt."""
        custom = self._custom_now
        return custom.next if custom else None

    @property
    def outgoing(self) -> outbox.Outgoing | None:
        """The message the seller approved, on its way or failed for good."""
        return self._context.outgoing.get(self.receipt.receipt)

    @property
    def going(self) -> outbox.Outgoing | None:
        """The message the seller approved, on its way: what it asked of them is done."""
        found = self.outgoing
        return None if self.send_failed else found

    @cached_property
    def ship_by_risk(self) -> str | None:
        """Why the order may miss its ship-by date, whatever else it needs; none while the
        new date the seller approved is on its way."""
        going = self.going
        if going is not None and going.kind == outbox.SHIP_BY:
            return None
        return ship_by.risk(self.receipt.follow_up, self._context.now)

    @property
    def ship_by_held(self) -> str | None:
        """Why a new ship-by date can't be approved now: the extension takes one message per
        order, and the approved one hasn't gone."""
        found = self.outgoing
        if found is None:
            return None
        if found.state == "failed":
            return "A message to the buyer didn't send: settle it in the timeline first."
        if found.kind == outbox.SHIP_BY:
            return "The new date and its note are on their way: the timeline shows how it went."
        return "Another message is on its way: the date can move once it's sent."

    @property
    def ship_by_why(self) -> str | None:
        """The risk where both dates are on show: ``None`` when they already say it."""
        return ship_by.unsaid(self.receipt.follow_up, self.ship_by_risk)

    @property
    def late_leads(self) -> bool:
        """The late warning is the order's Next only when nothing else needs the seller: what
        does, such as approving it in Printify, may be what gets it shipped in time."""
        return self.ship_by_risk is not None and self._own_group != "needs_you"

    @property
    def send_failed(self) -> bool:
        """The message the seller approved failed for good: it waits for them."""
        return self.outgoing is not None and self.outgoing.state == "failed"

    @property
    def group(self) -> Group:
        if self.receipt.asking or self.ship_by_risk is not None or self.send_failed:
            return "needs_you"
        return self._own_group

    @property
    def _own_group(self) -> Group:
        if self.going is not None:
            return "waiting"
        custom = self._custom_now
        return custom.group if custom else self.follow_up.progress.group

    @property
    def tone(self) -> Tone:
        if self.late_leads:
            return "warn"
        if self.going is not None:
            return "neutral"
        custom = self._custom_now
        return custom.tone if custom else self.follow_up.progress.tone

    @property
    def label(self) -> str:
        if self.receipt.asking:
            return ASKING
        if self.late_leads:
            return LATE
        going = self.going
        if going is not None:
            return f"{sent.label(going.kind)} on its way"
        custom = self._custom_now
        return custom.label if custom else self.follow_up.progress.label

    @property
    def next(self) -> str:
        """The Next card's title, or the follow-up's Next sentence; empty when the status and
        the dates beside it say it all."""
        if self.late_leads:
            return self.ship_by_why or ""
        going = self.going
        if going is not None:
            return _going_title(self, going)
        custom = self._custom_now
        return custom.next.title if custom else self.follow_up.progress.next

    @property
    def waiting(self) -> bool:
        """Nothing for the seller to do until someone else acts: the stepper's waiting look."""
        return self.group == "waiting"

    @cached_property
    def next_step(self) -> NextStep:
        """The first that applies of: a ship-by date at risk while nothing else needs the
        seller, a message the seller approved on its way, approving the order in Printify, the
        custom part's Next card, the message due, a reply to read, a review request to prepare,
        and where the follow-ups stand. The Orders list reads no drafts, so a message the step
        sends is taken as drafted whenever the order knows its kind."""
        step = self._step
        sends = _sends(self, step)
        kind = sends.kind if sends else None
        return _with_message(step, _message(self, sends, kind, drafted=kind is not None))

    def next_step_beside(self, drafted: PanelKind | None) -> NextStep:
        """:attr:`next_step` beside the order page's draft: a message the step sends is reviewed
        as ``drafted``, or handed off to Etsy with nothing drafted."""
        step = self._step
        sends = _sends(self, step)
        kind = drafted or (sends.kind if sends else None)
        return _with_message(step, _message(self, sends, kind, drafted=drafted is not None))

    @cached_property
    def _step(self) -> NextStep:
        for step in _NEXT_STEPS:
            found = step(self)
            if found is not None:
                return found
        return _standing(self)

    @cached_property
    def stages(self) -> list[Stage]:
        """The custom part's five stages, carried on into the follow-up's from Delivered once
        the follow-up owns the receipt; a regular order's are the follow-up's."""
        found = self.receipt
        if found.order is None or self.presentation is None:
            return follow_up_stages(found.follow_up, self.follow_up.progress)
        own = custom_stages(found.order, self.presentation, found.follow_up)
        if self.phase == "custom":
            return own
        followed = follow_up_stages(found.follow_up, self.follow_up.progress)
        return [*own, *followed[_DELIVERED:]]

    @cached_property
    def entries(self) -> list[TimelineEntry]:
        return receipt_timeline(self._context.workspace, self.receipt)

    @cached_property
    def thread_link(self) -> str | None:
        return order_thread_link(self._context.workspace, self.receipt)

    @property
    def asking(self) -> AskingCard | None:
        return asking_card(self.receipt)

    @property
    def _custom_now(self) -> Presentation | None:
        return self.presentation if self.phase == "custom" else None


def receipt_shown(workspace: Workspace, receipt: int, *, now: datetime) -> ReceiptShown | None:
    """``None`` when the workspace has no order for the receipt."""
    found = load(workspace, receipt)
    if found is None:
        return None
    outgoing = outbox.outgoing(workspace, receipt, now=now)
    context = _context(workspace, now, {receipt: outgoing} if outgoing is not None else {})
    return _shown(context, found)


def listed(workspace: Workspace, *, now: datetime) -> list[ReceiptShown]:
    """Every receipt as it reads now, by receipt number."""
    context = _context(workspace, now, outbox.all_outgoing(workspace, now=now))
    return [_shown(context, found) for found in load_all(workspace)]


def waiting_on_seller(workspace: Workspace, *, now: datetime) -> list[ReceiptShown]:
    """The receipts that need the seller: those in their custom phase newest first, then the
    rest by receipt number."""
    waiting = [s for s in listed(workspace, now=now) if s.group == "needs_you"]
    custom = [s for s in waiting if s.phase == "custom"]
    custom.sort(key=lambda s: s.receipt.follow_up.ordered_at, reverse=True)
    return [*custom, *(s for s in waiting if s.phase != "custom")]


def _context(
    workspace: Workspace, now: datetime, outgoing: Mapping[int, outbox.Outgoing]
) -> _Context:
    return _Context(
        workspace,
        workspace.capture_settings(),
        workspace.defaults.etsy.currency,
        now,
        outgoing,
    )


def _shown(context: _Context, found: Receipt) -> ReceiptShown:
    order = found.order
    presentation = (
        present(
            order,
            context.settings.custom_designs,
            shop_currency=context.currency,
            shared=found.follow_up,
            asked=asked(found, context.settings.custom_designs),
        )
        if order is not None
        else None
    )
    return ReceiptShown(found, presentation, context)


def _view(context: _Context, found: Receipt) -> FollowUpView:
    f, settings = found.follow_up, context.settings.follow_ups
    said = replies(f, found.conversation)
    shown = progress(f, said, settings, context.now)
    message = draft(context.workspace, f, shown.due, settings) if shown.due else None
    latest = said[-1] if said else None
    return FollowUpView(f, shown, message, open_reply(f, said) or latest, said)


def _name(shown: ReceiptShown) -> str:
    return shown.receipt.follow_up.buyer_first_name or "the buyer"


def _from_card(kind: NextKind, card: NextCard) -> NextStep:
    return NextStep(kind=kind, **card.model_dump())


def _ship_by(shown: ReceiptShown) -> NextStep | None:
    if not shown.late_leads:
        return None
    why = shown.ship_by_why
    return NextStep(kind="ship_by", title=LATE, body=f"{why}." if why else "")


_GOING: Final[dict[outbox.OutboxState, str]] = {
    "approved": "Approved. Chrome sends it on Etsy.",
    "sending": "Chrome is sending it on Etsy now.",
    "retrying": "Etsy didn't take it yet. Chrome tries again soon.",
    "sent": "Sent. The app is checking Etsy's conversation for it.",
}


def _going_title(shown: ReceiptShown, going: outbox.Outgoing) -> str:
    return f"{sent.label(going.kind)} on its way to {_name(shown)}"


def _on_its_way(shown: ReceiptShown) -> NextStep | None:
    going = shown.going
    if going is None:
        return None
    body = _GOING.get(going.state, "")
    return NextStep(kind="on_its_way", title=_going_title(shown, going), body=body)


def _printify_approval(shown: ReceiptShown) -> NextStep | None:
    card = shown.card
    if card is not None and card.primary is not None and card.primary.does == "printify":
        return _from_card("printify_approval", card)
    progress = shown.follow_up.progress
    if progress.action is None or progress.action.does != "printify":
        return None
    return NextStep(
        kind="printify_approval",
        title="Approve the order in Printify",
        body=progress.next,
        primary=progress.action,
    )


def _custom(shown: ReceiptShown) -> NextStep | None:
    card = shown.card
    return _from_card("custom", card) if card is not None else None


_DUE_TITLES: Final[dict[FollowUpKind, str]] = {
    "ship-by-extended": "Tell {name} the new ship-by date",
    "shipped": "Send {name} the shipped note",
    "delivered": "Check in with {name}",
    "review-request": "Ask {name} for a review",
}


def _due_message(shown: ReceiptShown) -> NextStep | None:
    view = shown.follow_up
    due = view.progress.due
    if due is None or view.message is None:
        return None
    title = _DUE_TITLES[due].format(name=_name(shown))
    return NextStep(kind="due_message", title=title, body=view.message, primary=_SEND_ON_ETSY)


def _reply(shown: ReceiptShown) -> NextStep | None:
    view = shown.follow_up
    if view.progress.reply_action is None or view.reply is None:
        return None
    return NextStep(kind="reply", title=f"Is {_name(shown)} happy?", body=view.progress.next)


def _review_request(shown: ReceiptShown) -> NextStep | None:
    progress = shown.follow_up.progress
    if not progress.can_prepare_review_request:
        return None
    return NextStep(kind="review_request", title=progress.label, body=progress.next)


def _standing(shown: ReceiptShown) -> NextStep:
    progress = shown.follow_up.progress
    return NextStep(kind="standing", title=progress.label, body=progress.next)


@dataclass(frozen=True)
class _Sends:
    """A step whose own button sends a message, of this kind when the order knows it."""

    kind: PanelKind | None


def _sends(shown: ReceiptShown, step: NextStep) -> _Sends | None:
    if step.kind == "due_message":
        return _Sends(shown.follow_up.progress.due)
    primary = step.primary
    if step.kind == "custom" and primary is not None and primary.does == "etsy":
        return _Sends(primary.message)
    return None


_SAYS: Final[dict[outbox.OutboxState, str]] = {
    "approved": "Approved, sending soon",
    "sending": "Sending…",
    "retrying": "Not sent yet, trying again",
    "failed": "Not sent: open the order",
    "sent": "Sent, checking Etsy",
}


def _with_message(step: NextStep, message: StepMessage | None) -> NextStep:
    return step.model_copy(update={"message": message})


def _message(
    shown: ReceiptShown, sends: _Sends | None, kind: PanelKind | None, *, drafted: bool
) -> StepMessage | None:
    """The approved message while there is one, else the one the step sends."""
    going = shown.outgoing
    if going is not None:
        return _approved(going, own=sends is not None)
    if sends is None:
        return None
    if not drafted:
        return StepMessage(does="hand_off", kind=kind)
    picked = _picked_label(shown) if kind in PROOF_KINDS else None
    return StepMessage(does="review", kind=kind, review=picked or _review(kind))


def _picked_label(shown: ReceiptShown) -> str | None:
    """The proof's button by the version that goes, while the seller has several to pick from."""
    order, presentation = shown.receipt.order, shown.presentation
    if order is None or presentation is None or order.current_version is None:
        return None
    return presentation.review_labels.get(order.current_version)


def _approved(going: outbox.Outgoing, *, own: bool) -> StepMessage:
    """``own``: the step sends a message itself, so its button leads to settling a failure."""
    says = _SAYS[going.state]
    if going.state != "failed":
        return StepMessage(does="wait", kind=going.kind, says=says)
    review = _review(going.kind) if own else None
    error = _failure(going)
    return StepMessage(does="settle", kind=going.kind, review=review, says=says, error=error)


def _review(kind: PanelKind | None) -> str:
    if kind in PROOF_KINDS:
        return "Review the proof"
    if as_follow_up_kind(kind) is not None:
        return "Review the note"
    return "Review the message"


def _failure(going: outbox.Outgoing) -> str:
    if going.maybe_sent:
        return "Couldn't confirm it went: check the conversation."
    words = (going.error or "the extension couldn't send it").removesuffix(".")
    return f"Not sent: {words}."


_NEXT_STEPS: Final[tuple[Callable[[ReceiptShown], NextStep | None], ...]] = (
    _ship_by,
    _on_its_way,
    _printify_approval,
    _custom,
    _due_message,
    _reply,
    _review_request,
)
