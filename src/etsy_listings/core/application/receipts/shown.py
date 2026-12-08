"""How a receipt is shown: its status, Next card, stepper, timeline and asking card, read from
its custom part until that ships and from its follow-up after it and for a regular order, so
no page or list decides the phase itself."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from functools import cached_property
from typing import Final

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.application.receipts.receipt import Phase, Receipt, load, load_all
from etsy_listings.core.application.receipts.stages import Stage, custom_stages, follow_up_stages
from etsy_listings.core.application.receipts.timeline import (
    asking_card,
    order_thread_link,
    receipt_timeline,
)
from etsy_listings.core.config.settings import Settings
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import Progress, open_reply, progress
from etsy_listings.core.follow_ups.replies import Reply, replies
from etsy_listings.core.orders.presentation import (
    Group,
    NextAction,
    NextCard,
    Presentation,
    Tone,
    present,
)
from etsy_listings.core.orders.timeline import AskingCard, TimelineEntry
from etsy_listings.core.workspace.workspace import Workspace

ASKING: Final = "What was this message?"
"""The status of a receipt with a seller message no turn could place, whatever its phase."""

_DELIVERED: Final = 2
"""Where a custom order's stages hand over to the follow-up's: Ordered and Shipped are its own."""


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
    def group(self) -> Group:
        if self.receipt.asking:
            return "needs_you"
        custom = self._custom_now
        return custom.group if custom else self.follow_up.progress.group

    @property
    def tone(self) -> Tone:
        custom = self._custom_now
        return custom.tone if custom else self.follow_up.progress.tone

    @property
    def label(self) -> str:
        if self.receipt.asking:
            return ASKING
        custom = self._custom_now
        return custom.label if custom else self.follow_up.progress.label

    @property
    def next(self) -> str:
        """The Next card's title, or the follow-up's Next sentence."""
        custom = self._custom_now
        return custom.next.title if custom else self.follow_up.progress.next

    @property
    def action(self) -> NextAction | None:
        custom = self._custom_now
        return custom.next.primary if custom else self.follow_up.progress.action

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
    return None if found is None else _shown(_context(workspace, now), found)


def listed(workspace: Workspace, *, now: datetime) -> list[ReceiptShown]:
    """Every receipt as it reads now, by receipt number."""
    context = _context(workspace, now)
    return [_shown(context, found) for found in load_all(workspace)]


def waiting_on_seller(workspace: Workspace, *, now: datetime) -> list[ReceiptShown]:
    """The receipts that need the seller: those in their custom phase newest first, then the
    rest by receipt number."""
    waiting = [s for s in listed(workspace, now=now) if s.group == "needs_you"]
    custom = [s for s in waiting if s.phase == "custom"]
    custom.sort(key=lambda s: s.receipt.follow_up.ordered_at, reverse=True)
    return [*custom, *(s for s in waiting if s.phase != "custom")]


def _context(workspace: Workspace, now: datetime) -> _Context:
    return _Context(workspace, workspace.capture_settings(), workspace.defaults.etsy.currency, now)


def _shown(context: _Context, found: Receipt) -> ReceiptShown:
    order = found.order
    presentation = (
        present(
            order,
            context.settings.custom_designs,
            shop_currency=context.currency,
            shared=found.follow_up,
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
