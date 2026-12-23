"""How an order's status reads to the seller, so the API and the UI agree
(technical design, *Orders › Statuses*; interactions, *Order statuses* and
*The order page › Next card*).

design.md's internal states fold into the shorter list in interactions.md,
*Order statuses*.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Final, Literal
from urllib.parse import urlencode

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.config.custom_designs import (
    BuyerMessageKind,
    CustomDesignsSettings,
    approximate_in_shop_currency,
    quoted_extra_revision_price,
)
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import CustomPart, ReceiptFields, Status

Group = Literal["needs_you", "waiting", "done"]
"""The Custom orders page's groups, in order; the nav badge counts ``needs_you``."""

STAGES: Final = ("Photo", "Proof", "Buyer approval", "Printing", "Shipped")
"""The order page's stepper (the prototype's ``STAGE_OF``)."""

_PHOTO, _PROOF, _APPROVAL, _PRINTING, _SHIPPED = range(len(STAGES))

_STAGE: Final[dict[Status, int]] = {
    **dict.fromkeys(("paid", "photo_check", "needs_photo", "cancelled"), _PHOTO),
    **dict.fromkeys(("generating", "awaiting_review", "proof_ready", "changes_requested"), _PROOF),
    **dict.fromkeys(
        (
            "proof_sent",
            "silent",
            "reminder_sent",
            "question",
            "awaiting_seller",
            "extra_revision_requested",
        ),
        _APPROVAL,
    ),
    **dict.fromkeys(("approved", "finishing", "on_hold_in_printify", "in_production"), _PRINTING),
    **dict.fromkeys(("shipped", "closed"), _SHIPPED),
    "blocked": _PROOF,
}
"""A blocked order shows the stage of the step it stopped in instead."""

_LABEL: Final[dict[Status, str]] = {
    **dict.fromkeys(("paid", "photo_check", "generating", "changes_requested"), "Generating"),
    **dict.fromkeys(("approved", "finishing"), "Preparing print"),
    "needs_photo": "Needs a clearer photo",
    **dict.fromkeys(("awaiting_review", "proof_ready"), "Pick a proof"),
    **dict.fromkeys(("proof_sent", "silent", "reminder_sent"), "Proof sent"),
    **dict.fromkeys(("question", "awaiting_seller"), "Buyer asked a question"),
    "extra_revision_requested": "Extra revision requested",
    "on_hold_in_printify": "Approve in Printify",
    "in_production": "In production",
    **dict.fromkeys(("shipped", "closed"), "Shipped"),
    "cancelled": "Cancelled",
    "blocked": "Blocked",
}

_NEEDS_YOU: Final[frozenset[Status]] = frozenset(
    {
        "needs_photo",
        "awaiting_review",
        "proof_ready",
        "question",
        "awaiting_seller",
        "extra_revision_requested",
        "on_hold_in_printify",
        "blocked",
    }
)

Tone = Literal["accent", "ok", "warn", "error", "neutral", "busy"]
"""The status tag's colour: the seller's turn, done, a warning, an error, waiting, working."""

_TONE: Final[dict[Status, Tone]] = {
    **dict.fromkeys(("paid", "photo_check", "generating", "changes_requested"), "busy"),
    **dict.fromkeys(("approved", "finishing"), "busy"),
    "needs_photo": "warn",
    **dict.fromkeys(
        (
            "awaiting_review",
            "proof_ready",
            "question",
            "awaiting_seller",
            "extra_revision_requested",
            "on_hold_in_printify",
        ),
        "accent",
    ),
    **dict.fromkeys(
        ("proof_sent", "silent", "reminder_sent", "in_production", "cancelled"), "neutral"
    ),
    **dict.fromkeys(("shipped", "closed"), "ok"),
    "blocked": "error",
}


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class NextAction(_Frozen):
    """The Next card's main button: open the Etsy conversation through the extension (with the
    message it fills, if any), open the order in Printify, track the parcel, retry, or wait."""

    label: str
    does: Literal["etsy", "printify", "track", "wait", "retry"]
    message: BuyerMessageKind | None = None
    url: str | None = None
    """Where ``printify`` opens: the order's row in its store's order list."""


class NextTool(_Frozen):
    """A Next card button that opens the Design editor or the Mockup dialog."""

    label: str
    tool: Literal["design", "mockup"]


class PrintFileFix(_Frozen):
    """An approved order blocked on its print file (interactions, *Blocked*): **Supply a print
    file**, **Fix with an agent**, and **Print anyway** when the file failed its checks."""

    problems: list[str] = []
    """The checks the file failed, which **Print anyway** names; empty when no file was made."""


class NextCard(_Frozen):
    title: str
    body: str
    primary: NextAction | None = None
    secondary: list[NextTool] = []
    print_file: PrintFileFix | None = None
    make_anyway: bool = False
    """**Make it anyway** on an extra revision request: an edit run on the buyer's change
    request, once they have paid or the seller waives the price."""
    reminder_at: datetime | None = None
    print_anyway_at: datetime | None = None
    """While waiting on the buyer: when the reminder is drafted and the proof prints anyway (P5)."""


class DesignTools(_Frozen):
    """What the Design editor and the Mockup dialog may do now (interactions, *Design editor*
    and *Design and versions*)."""

    edit_pills: bool
    """The Edit pills on the design and the mockup: gone once the buyer approved."""
    design_lock: str | None
    """Why the Design editor can't start design work now. A run in hand is not a lock: the
    editor shows it working."""
    mockup_lock: str | None
    """Why the Mockup dialog can't change this order's mockup now."""
    can_edit: bool
    can_generate: bool
    can_pick: bool
    """The seller picks the proof's version: only while a proof is being chosen."""
    revision_line: str
    """The Design editor's footer: what sending the result costs in revisions."""


class Presentation(_Frozen):
    label: str
    tone: Tone
    group: Group
    stage: int
    """An index into :data:`STAGES`."""
    stage_warning: bool
    next: NextCard
    tools: DesignTools
    version_labels: dict[str, str]
    """Version id → its name on the page: Candidate A, B… until the first proof, then the
    version the buyer saw is Revision 0 and each made after it counts up."""
    send_labels: dict[str, str] = {}
    """Version id → the Next card's button when that version is the current one: which goes, and
    to whom. Empty unless the seller has more than one to pick from."""
    review_labels: dict[str, str] = {}
    """Version id → the same button while the order page has drafted the message, which it leads
    to."""


_GENERATING_NOW = NextAction(label="Generating…", does="wait")
_ADJUST_MOCKUP = NextTool(label="Adjust mockup", tool="mockup")
_EDIT_AGAIN = NextTool(label="Edit again", tool="design")
_GENERATE_ANYWAY = NextTool(label="Generate anyway", tool="design")


def present(
    order: CustomPart,
    settings: CustomDesignsSettings,
    *,
    shop_currency: str,
    shared: ReceiptFields,
    asked: BuyerMessageKind | None = None,
) -> Presentation:
    """``shop_currency`` is what Etsy prices the seller's custom orders in; ``shared`` is the
    order's own fields, its buyer, Printify order and parcels (plan P2). ``asked`` is the
    message the status calls for once the buyer has it and hasn't answered."""
    blocked_at = order.blocked_reason.resume if order.blocked_reason else None
    stage = _STAGE[blocked_at] if order.status == "blocked" and blocked_at else _STAGE[order.status]
    name = shared.buyer_first_name or "the buyer"
    awaits_photo = asked == "photo-request"
    if awaits_photo:
        card = _photo_asked_card(name)
    elif asked == "extra-revision-price":
        card = _priced_card(name, settings, shop_currency)
    else:
        card = _card(order, shared, name, settings, shop_currency)
    return Presentation(
        label=_label(order),
        tone="neutral" if awaits_photo else _TONE[order.status],
        group="waiting" if awaits_photo else _group(order),
        stage=stage,
        stage_warning=order.status in ("needs_photo", "blocked") and not awaits_photo,
        next=card,
        tools=_tools(order, settings),
        version_labels=_version_labels(order),
        send_labels=_send_labels(order, name),
        review_labels=_review_labels(order),
    )


def _tools(order: CustomPart, settings: CustomDesignsSettings) -> DesignTools:
    return DesignTools(
        edit_pills=not transitions.design_settled(order),
        design_lock=_design_lock(order),
        mockup_lock=_mockup_lock(order),
        can_edit=transitions.allows(order, "run_requested edit"),
        can_generate=transitions.allows(order, "run_requested generate"),
        can_pick=transitions.allows(order, "version_picked"),
        revision_line=_revision_line(order, settings),
    )


_CANCELLED_LOCK: Final = "Locked: the order was cancelled."


def _design_lock(order: CustomPart) -> str | None:
    if order.status == "cancelled":
        return _CANCELLED_LOCK
    if transitions.design_settled(order):
        return "Locked: the buyer approved this design. A new design would need a new approval."
    if order.status == "blocked":
        return _blocked_design_lock(order)
    if transitions.waiting_on_buyer(order):
        return "The proof is with the buyer. The editor opens again when they reply."
    if order.status in ("paid", "photo_check"):
        return "The photo check hasn't finished yet."
    return None


def _blocked_design_lock(order: CustomPart) -> str:
    if transitions.blocked_on(order) == "t3_not_running":
        return (
            "T3 Code isn't running, so the design agent can't start. Start T3 Code, then retry "
            "the order."
        )
    detail = order.blocked_reason.detail if order.blocked_reason else "a step failed"
    return f"The order is blocked: {detail} Retry the order first."


def _mockup_lock(order: CustomPart) -> str | None:
    if order.status == "cancelled":
        return _CANCELLED_LOCK
    if transitions.design_settled(order):
        return "Locked: the buyer approved this design."
    if not transitions.locks_mockup(order):
        return None
    if transitions.blocked_on(order) == "t3_not_running":
        return "Locked while the order is blocked: start T3 Code, then retry the order."
    return "Locked while the order is blocked: retry the order first."


def _revision_line(order: CustomPart, settings: CustomDesignsSettings) -> str:
    if not order.proofs_sent:
        return "Free until the first proof is sent."
    left = transitions.revisions(order, settings)
    if left.next_is_free:
        return f"Sending the result uses {left.next} of {left.free} free revisions."
    past = f"Sending the result goes past the {left.free} free revisions"
    return f"{past}, at no extra cost." if left.next_is_first_extra else f"{past}."


def _version_labels(order: CustomPart) -> dict[str, str]:
    """A version's number is its own: it counts the versions made, not the revisions sent, which
    a card counts in words that name no version."""
    first = order.proofs_sent[0] if order.proofs_sent else None
    labels: dict[str, str] = {}
    candidates = revisions = 0
    for version in order.versions:
        if first is not None and version.made_at > first.at:
            revisions += 1
            labels[version.id] = f"Revision {revisions}"
            continue
        labels[version.id] = (
            "Revision 0"
            if first is not None and version.id == first.version
            else f"Candidate {chr(ord('A') + candidates)}"
        )
        candidates += 1
    return labels


def _to_pick_from(order: CustomPart) -> dict[str, str]:
    """Each version's name while the seller has more than one to pick from."""
    labels = _version_labels(order)
    several = len(labels) > 1 and transitions.allows(order, "version_picked")
    return labels if several else {}


def _send_labels(order: CustomPart, name: str) -> dict[str, str]:
    return {version: f"Send {label} to {name}" for version, label in _to_pick_from(order).items()}


def _review_labels(order: CustomPart) -> dict[str, str]:
    return {version: f"Review {label}" for version, label in _to_pick_from(order).items()}


def _label(order: CustomPart) -> str:
    if order.status in ("awaiting_review", "proof_ready") and order.proofs_sent:
        return "Review revision"
    return _LABEL[order.status]


def _group(order: CustomPart) -> Group:
    if order.status in _NEEDS_YOU:
        return "needs_you"
    done = transitions.after_shipping(order) or transitions.was_cancelled(order)
    return "done" if done else "waiting"


def _checking_card(_order: CustomPart, name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(
        title="Checking the photo",
        body=f"The design agent checks {_possessive(name)} photo and crops it to the subject, "
        "then generates the designs.",
        primary=_GENERATING_NOW,
    )


def _photo_card(order: CustomPart, name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(
        title=f"Ask {name} for a new photo",
        body=f"{order.photo_problem or 'The photo check failed.'} Nothing was generated. Send "
        "the drafted message, or generate anyway if you think the photo is good enough.",
        primary=NextAction(label="Ask for a new photo", does="etsy"),
        secondary=[_GENERATE_ANYWAY],
    )


def _photo_asked_card(name: str) -> NextCard:
    return NextCard(
        title=f"Waiting for {_possessive(name)} new photo",
        body="You asked for one on Etsy. The app checks it when it arrives. You can also "
        "generate anyway if you think the photo you have is good enough.",
        secondary=[_GENERATE_ANYWAY],
    )


def _generating_card(order: CustomPart, _name: str, _settings: CustomDesignsSettings) -> NextCard:
    then = "Review revision" if order.proofs_sent else "Pick a proof"
    return NextCard(
        title="The design agent is working",
        body=f"The order moves to {then} when the run finishes, usually within a few minutes. "
        "Open the agent session from the timeline to watch it.",
        primary=_GENERATING_NOW,
    )


def _pick_card(order: CustomPart, name: str, settings: CustomDesignsSettings) -> NextCard:
    named = _send_labels(order, name).get(order.current_version or "")
    if not order.proofs_sent:
        return NextCard(
            title=f"Pick the design for {_possessive(name)} proof",
            body="Pick a version and check the mockup, then review the message that goes with "
            "both images. Once you press Send, Chrome sends it on Etsy.",
            primary=NextAction(label=named or "Send proof for approval", does="etsy"),
            secondary=[NextTool(label="Refine design", tool="design"), _ADJUST_MOCKUP],
        )
    left = transitions.revisions(order, settings)
    free = left.free
    if left.next_is_free:
        uses = f"Sending it uses {left.next} of {_possessive(name)} {free} free revisions."
    elif left.next_is_first_extra:
        uses = (
            f"{name} has used the {free} free revisions. The message says this one comes at no "
            "additional cost, but further revisions will cost extra."
        )
    else:
        uses = f"{name} has used the {free} free revisions, so this one is extra."
    return NextCard(
        title=f"Check the revision, then send it to {name}",
        body=f"It answers {_possessive(name)} change request. {uses}",
        primary=NextAction(label=named or "Send the revision for approval", does="etsy"),
        secondary=[_EDIT_AGAIN, _ADJUST_MOCKUP],
    )


def _waiting_card(order: CustomPart, name: str, settings: CustomDesignsSettings) -> NextCard:
    """P5: the hours come from ``custom_designs``; the times are the order's own clock."""
    within, anyway = settings.reply_within_hours, settings.print_anyway_after_hours
    prints = (
        f"After {anyway} hours the proof counts as approved and prints, and the app drafts a "
        "printing notice"
    )
    if order.status == "silent":
        card = NextCard(
            title=f"No reply from {name} yet",
            body=f"{name} hasn't replied within {within} hours, so a reminder is drafted. "
            f"{prints}.",
            primary=NextAction(label="Send the reminder", does="etsy"),
        )
    elif order.status == "reminder_sent":
        card = NextCard(title=f"Reminder sent to {name}", body=f"{prints}.")
    else:
        card = NextCard(
            title=f"Waiting for {name} to reply",
            body=f"If {name} hasn't replied within {within} hours, the app drafts a reminder. "
            f"{prints}, as the listing says.",
            primary=NextAction(label="Send a reminder now", does="etsy"),
        )
    if order.deadlines is None:
        return card
    return card.model_copy(
        update={
            "reminder_at": order.deadlines.reminder,
            "print_anyway_at": order.deadlines.print_anyway,
        }
    )


def _question_card(_order: CustomPart, name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(
        title=f"Answer {_possessive(name)} question",
        body=f"{name} asked a question about the proof. Answer on Etsy; the order waits on "
        f"{name} again once you reply.",
        primary=NextAction(label="Answer on Etsy", does="etsy"),
        secondary=[_EDIT_AGAIN],
    )


def _extra_revision_card(
    order: CustomPart, name: str, settings: CustomDesignsSettings, shop_currency: str
) -> NextCard:
    """Payment is an Etsy custom order each time: the seller creates it in the conversation,
    waits for the buyer to pay, then makes the revision."""
    return NextCard(
        title=f"{name} asked for an extra revision",
        body=f"{name} has had {order.revisions_used} revisions, past the "
        f"{settings.free_revisions} free ones and the extra one at no cost, and asked for "
        f"another change. Reply with the price, then create a custom order in the conversation "
        f"{_custom_order_price(settings, shop_currency)}, with free shipping. Once {name} has "
        "paid, press Make it anyway.",
        primary=NextAction(label="Reply with price", does="etsy"),
        make_anyway=True,
    )


def _priced_card(name: str, settings: CustomDesignsSettings, shop_currency: str) -> NextCard:
    return NextCard(
        title=f"Create {_possessive(name)} custom order",
        body=f"{name} has the price. Create a custom order in the conversation "
        f"{_custom_order_price(settings, shop_currency)}, with free shipping. Once {name} has "
        "paid, press Make it anyway.",
        make_anyway=True,
    )


def _custom_order_price(settings: CustomDesignsSettings, shop_currency: str) -> str:
    price = settings.extra_revision_price
    if price is None:
        return f"for your extra revision fee (Etsy prices it in {shop_currency})"
    quoted = quoted_extra_revision_price(price)
    if shop_currency == "USD":
        return f"for {quoted}"
    local = approximate_in_shop_currency(price, shop_currency)
    about = f", about {shop_currency} {local}" if local is not None else ""
    return f"for {quoted} (Etsy prices it in the shop's currency{about})"


def _preparing_print_card(
    order: CustomPart, name: str, _settings: CustomDesignsSettings
) -> NextCard:
    step = (
        "The app upscales the design, removes the background and checks the print area, then "
        "creates the Printify order on hold."
        if order.status == "approved"
        else "The print file is ready. The app uploads it and creates the Printify order on hold."
    )
    return NextCard(
        title="Approved: making the print file",
        body=f"{name} approved the proof. {step}",
        primary=NextAction(label="Preparing print…", does="wait"),
    )


PRINTIFY_ORDERS_URL = "https://printify.com/app/orders"


def printify_order_url(label: str | None) -> str:
    """Printify documents no page per order. Its number, ``app_order_id``, is ``<store
    id>.<n>`` (spike 3: ``28877318.6`` in store 28877318), and the store's order list searches
    by it, so the link opens that list showing the one order. Before Printify has numbered
    the order, the plain order list."""
    store, dot, _ = (label or "").partition(".")
    if not (dot and store.isdigit()):
        return PRINTIFY_ORDERS_URL
    query = urlencode({"sort": "-created_at", "searchKey": label})
    return f"https://printify.com/app/store/{store}/orders/1?{query}"


def _card(
    order: CustomPart,
    shared: ReceiptFields,
    name: str,
    settings: CustomDesignsSettings,
    shop_currency: str,
) -> NextCard:
    """The status's card; its Etsy button fills the message the status allows."""
    card = _status_card(order, shared, name, settings, shop_currency)
    primary = card.primary
    if primary is None or primary.does != "etsy":
        return card
    message = transitions.message_allowed(order, settings)
    return card.model_copy(update={"primary": primary.model_copy(update={"message": message})})


def _status_card(
    order: CustomPart,
    shared: ReceiptFields,
    name: str,
    settings: CustomDesignsSettings,
    shop_currency: str,
) -> NextCard:
    if order.status == "extra_revision_requested":
        return _extra_revision_card(order, name, settings, shop_currency)
    if (from_order := _ORDER_CARDS.get(order.status)) is not None:
        return from_order(shared, name)
    return _CARDS[order.status](order, name, settings)


def _printify_card(order: ReceiptFields, name: str) -> NextCard:
    number = order.printify_order_label or order.printify_order_id
    return NextCard(
        title="Approve the order in Printify",
        body=f"{name} approved the proof. Printify order {number} is on hold "
        "until you approve it there, like every other order.",
        primary=NextAction(
            label="Approve in Printify",
            does="printify",
            url=printify_order_url(order.printify_order_label),
        ),
    )


def _production_card(_order: CustomPart, _name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(
        title="In production",
        body="Printify is making the shirt. The tracking goes to Etsy when it ships.",
    )


def _shipped_card(order: ReceiptFields, _name: str) -> NextCard:
    pushed = [p for p in order.parcels if p.pushed_at is not None] or order.parcels
    carrier = pushed[-1].carrier if pushed else None
    known = carrier is not None and carrier != "other"
    return NextCard(
        title="Shipped",
        body="Tracking sent to Etsy. Etsy completes the order when it's delivered.",
        primary=NextAction(
            label=f"Track on {carrier}" if known else "Track shipment", does="track"
        ),
    )


def _delivered_card(_order: CustomPart, _name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(title="Delivered", body="Etsy completed the order.")


def _cancelled_card(_order: CustomPart, _name: str, _settings: CustomDesignsSettings) -> NextCard:
    return NextCard(
        title="Cancelled", body="The order was cancelled on Etsy. Nothing more happens to it."
    )


def _blocked_card(order: CustomPart, name: str, _settings: CustomDesignsSettings) -> NextCard:
    retry = NextAction(label="Retry now", does="retry")
    reason = order.blocked_reason
    if reason is None or reason.cause == "t3_not_running":
        # interactions, *Blocked*.
        return NextCard(
            title="Start T3 Code",
            body="The design agent runs through T3 Code, and T3 isn't running on this "
            "computer. Open T3 Code and the app retries at the next hourly sync, or retry now.",
            primary=retry,
        )
    if reason.cause == "run_failed":
        # Not retried hourly: a run that failed would spend its budget again (plan PR 8).
        return NextCard(
            title="The design run failed",
            body=f"{reason.detail} Open the agent session from the timeline to see what "
            "happened, then retry.",
            primary=retry,
        )
    if reason.cause == "print_file" and reason.resume == "approved":
        return NextCard(
            title="The print file needs fixing",
            body=f"{reason.detail} The design {name} approved stays as it is. Supply a print "
            "file, have an agent make one from the approved design, or retry.",
            primary=retry,
            print_file=PrintFileFix(problems=reason.problems),
        )
    # Only T3 Code being down is retried hourly (blocked_retry, ADR-0065); nothing else is.
    return NextCard(
        title="The order is blocked",
        body=f"{reason.detail} Fix that, then retry now.",
        primary=retry,
    )


_CARDS: Final[dict[Status, Callable[[CustomPart, str, CustomDesignsSettings], NextCard]]] = {
    "paid": _checking_card,
    "photo_check": _checking_card,
    "needs_photo": _photo_card,
    "generating": _generating_card,
    "changes_requested": _generating_card,
    "awaiting_review": _pick_card,
    "proof_ready": _pick_card,
    "proof_sent": _waiting_card,
    "silent": _waiting_card,
    "reminder_sent": _waiting_card,
    "question": _question_card,
    "awaiting_seller": _question_card,
    "approved": _preparing_print_card,
    "finishing": _preparing_print_card,
    "in_production": _production_card,
    "closed": _delivered_card,
    "cancelled": _cancelled_card,
    "blocked": _blocked_card,
}
"""interactions, *Next card*: one card per status; Extra revision requested also needs the shop's
currency, and Printify's and the shipped card read the order's own fields (:func:`present`)."""
_ORDER_CARDS: Final[dict[Status, Callable[[ReceiptFields, str], NextCard]]] = {
    "on_hold_in_printify": _printify_card,
    "shipped": _shipped_card,
}


def _possessive(name: str) -> str:
    return f"{name}'" if name.endswith("s") else f"{name}'s"
