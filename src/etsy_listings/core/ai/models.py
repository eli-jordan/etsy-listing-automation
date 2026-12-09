from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from etsy_listings.core.config.settings import (
    DEFAULT_RUN_LIMIT_MINUTES,
    DEFAULT_STEP_LIMIT_MINUTES,
    AiSettings,
)

RationaleIntent = Literal["core_product", "bottom_of_funnel", "style"]
RationaleField = Literal["title", "tags", "description_lead"]
WarningKind = Literal["general", "trademark"]
RATIONALE_ENTRIES = 7


@dataclass(frozen=True)
class ProviderTask:
    """One unit of work for a provider, saying nothing of which AI feature asked."""

    prompt_text: str
    response_schema: Mapping[str, Any]
    design_image: Path
    title: str = ""
    """The T3 thread's title, so the seller can tell the runs apart."""


@dataclass(frozen=True)
class GarmentContext:
    brand: str
    model: str


@dataclass(frozen=True)
class CustomListingNote:
    """What a task is told about a custom listing ("Designed per order"): each order is
    designed from the buyer's photo, so the copy sells the personalised product, and the
    design image is only an example of the style (``prompt.CUSTOM_LISTING_NOTE``)."""

    style_brief: str
    """``custom.brief``, with the ``{placeholders}`` the buyer's answers fill."""
    buyer_questions: tuple[str, ...]
    """The labels of the questions the buyer answers, such as "Your pet's name"."""


@dataclass(frozen=True)
class ListingDesign:
    """The image a listing's AI tasks look at, and the note a custom listing adds."""

    image: Path
    custom: CustomListingNote | None = None


@dataclass(frozen=True)
class SeoRequest:
    brief: str
    product_type: str
    etsy_category: str
    materials: tuple[str, ...]
    colors: tuple[str, ...]
    garment: GarmentContext
    design_image: Path
    market_block: str = ""
    """`market.market_block()`'s delimited market data, appended after the listing context;
    empty, and not sent, when a search found nothing comparable."""
    custom: CustomListingNote | None = None
    """Set on a custom listing; a stock listing's prompt carries no note."""
    listing: str = ""
    """The listing's name, for the T3 thread's title."""


@dataclass(frozen=True)
class PhraseRationale:
    phrase: str
    intent: RationaleIntent
    reason: str
    used_in: tuple[RationaleField, ...]


@dataclass(frozen=True)
class ProposalWarning:
    message: str
    kind: WarningKind = "general"


@dataclass(frozen=True)
class SeoProposal:
    """`tags` keeps its ranked order: index position *is* the rank, so Best 13
    is simply `tags[:13]`, with no separate rank field to keep in sync."""

    titles: tuple[str, str, str]
    tags: tuple[str, ...]
    description_leads: tuple[str, str, str]
    rationale: tuple[PhraseRationale, ...]
    warnings: tuple[ProposalWarning, ...]
    observed_text: str


@dataclass(frozen=True)
class ProviderReadiness:
    ready: bool
    reason: str | None = None


@dataclass(frozen=True)
class RawProviderResult:
    provider: str
    raw_output: str
    thread_id: str | None = None
    """The T3 thread the answer came from, where its one repair is sent."""


@dataclass(frozen=True)
class RepairContext:
    """The first answer's unparsed output, every reason it failed validation, and the
    thread it came from."""

    prior_raw_output: str
    reasons: tuple[str, ...]
    thread_id: str | None = None


@dataclass(frozen=True)
class Deadline:
    """A monotonic point in time; the bare constructor is for tests that pin
    ``deadline_at``, and a run may inject one ``clock`` for every reader."""

    deadline_at: float = field(default=0.0)
    clock: Callable[[], float] = field(default=time.monotonic, compare=False, repr=False)

    @classmethod
    def starting_now(cls, *, seconds: float, clock: Callable[[], float] | None = None) -> Deadline:
        clock = clock or time.monotonic
        return cls(deadline_at=clock() + seconds, clock=clock)

    def remaining_seconds(self) -> float:
        return max(0.0, self.deadline_at - self.clock())

    @property
    def expired(self) -> bool:
        return self.remaining_seconds() <= 0.0

    def within(self, seconds: float) -> Deadline:
        """A deadline ``seconds`` from now, but never later than this one."""
        return Deadline(deadline_at=min(self.clock() + seconds, self.deadline_at), clock=self.clock)


@dataclass(frozen=True)
class AiLimits:
    step_minutes: int = DEFAULT_STEP_LIMIT_MINUTES
    run_minutes: int = DEFAULT_RUN_LIMIT_MINUTES

    @classmethod
    def of(cls, settings: AiSettings) -> AiLimits:
        return cls(step_minutes=settings.step_limit_minutes, run_minutes=settings.run_limit_minutes)

    @property
    def step_seconds(self) -> float:
        return self.step_minutes * 60.0

    @property
    def run_seconds(self) -> float:
        return self.run_minutes * 60.0


@dataclass(frozen=True)
class RunBudget:
    limits: AiLimits
    deadline: Deadline

    @classmethod
    def starting_now(
        cls, limits: AiLimits | None = None, *, clock: Callable[[], float] | None = None
    ) -> RunBudget:
        limits = limits or AiLimits()
        return cls(limits, Deadline.starting_now(seconds=limits.run_seconds, clock=clock))

    def step(self) -> Deadline:
        return self.deadline.within(self.limits.step_seconds)
