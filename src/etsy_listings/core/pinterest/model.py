"""Pin weeks, pins, boards, SEO variants and the shortlist they're built from (technical design,
*Data model*). Code and records say "pin week", never "batch" (plan, P8).

A pin's status changes only through :func:`moved`, which follows the status diagram."""

from __future__ import annotations

from datetime import date, datetime
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.errors import RefusedError

PinStatus = Literal[
    "pending", "approved", "skipped", "uploading", "scheduled", "posted", "dropped", "removed"
]
WeekStatus = Literal["building", "ready", "running", "done"]
Pattern = Literal["model", "flatlay", "mockup", "artwork", "video"]
"""Model shot, flat lay, plain mockup, artwork alone, slideshow; the media type follows."""
ReasonKind = Literal["seasonal", "new", "best"]
REASON_ORDER: Final[tuple[ReasonKind, ...]] = ("seasonal", "best", "new")
"""Spare quota passes on in this order, and a listing with two reasons is taken under the first
(technical design, *The shortlist*)."""
TurnKind = Literal["build", "remake", "post", "verify", "readback"]
ScenePattern = Literal["model", "flatlay"]
"""The AI scenes: a model shot and a flat lay, each made in Kittl from the budget."""

_MOVES: Final[dict[PinStatus, frozenset[PinStatus]]] = {
    "pending": frozenset({"approved", "skipped", "dropped", "removed"}),
    "approved": frozenset({"pending", "uploading", "dropped", "removed"}),
    "skipped": frozenset({"pending"}),
    "uploading": frozenset({"scheduled", "approved"}),
    "scheduled": frozenset({"posted"}),
    "posted": frozenset(),
    "dropped": frozenset(),
    "removed": frozenset(),
}
"""The technical design's status diagram, from each status to where it may go."""


class IllegalPinMoveError(RefusedError):
    def __init__(self, pin_id: str, start: PinStatus, end: PinStatus) -> None:
        super().__init__(f"pin {pin_id} can't move from {start} to {end}")


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class SeasonalOccasion(_Model):
    id: str
    name: str
    day: date
    """The occasion's first day: the day itself, or a whole month's 1st."""
    days_until: int
    """From the pin week's Monday; 0 once the occasion has begun."""


class ShortlistReasons(_Model):
    """Why a listing may be pinned: shown as "Why this pin"."""

    seasonal: tuple[SeasonalOccasion, ...] = ()
    """The in-season occasions it matches, nearest first."""
    created_at: datetime | None = None
    """Set when it was created on Etsy in the 60 days before the week."""
    units_sold: int = 0
    """Units sold in the last 90 days; a best seller from 1."""

    @property
    def kinds(self) -> tuple[ReasonKind, ...]:
        held = {
            "seasonal": bool(self.seasonal),
            "new": self.created_at is not None,
            "best": self.units_sold > 0,
        }
        return tuple(kind for kind in REASON_ORDER if held[kind])


class SeoVariant(_Model):
    id: str
    title: str = Field(max_length=100)
    description: str = Field(max_length=500)
    keywords: tuple[str, ...] = ()
    created_at: datetime
    used_at: datetime | None = None


class ShortlistEntry(_Model):
    listing_name: str
    etsy_id: int
    title: str
    tags: tuple[str, ...] = ()
    section: str | None = None
    taken_as: ReasonKind
    """The reason whose quota took it."""
    reasons: ShortlistReasons
    mockups: tuple[str, ...] = ()
    """Its gallery images that exist, workspace-relative: what ``pin add --mockup`` takes."""
    design: str | None = None
    """Its design file, workspace-relative, for artwork alone; ``None`` for a custom listing."""
    variants: tuple[SeoVariant, ...] = ()
    """Its unused SEO variants."""
    needs_variants: bool = False
    """It has no unused variant: the agent writes new ones with the ``pinterest-seo`` skill
    before pinning it (plan, PR 12)."""


class Shortlist(_Model):
    quotas: dict[ReasonKind, int] = Field(default_factory=dict)
    """Slots per reason after spill-over."""
    entries: tuple[ShortlistEntry, ...] = ()
    """By reason in :data:`REASON_ORDER`, each in its ranking."""


class MockupSource(_Model):
    mockup: str
    """A gallery image of the listing, workspace-relative."""


class ArtworkSource(_Model):
    artwork: str
    """The listing's design file, workspace-relative."""
    colour: str


class SceneSource(_Model):
    scene: str
    prompt: str


class SlidesSource(_Model):
    slides: tuple[str, ...]


PinSource = MockupSource | ArtworkSource | SceneSource | SlidesSource


class PinMedia(_Model):
    file: str | None = None
    """Under ``.state/pinterest/<week>/media/``."""
    cover: str | None = None
    """A video's first slide."""
    render: Literal["pending", "done", "failed"] = "pending"
    render_error: str | None = None


class Remaking(_Model):
    """The seller asked for a new AI scene and its remake turn went to the week's thread; the
    pin shows "Remaking…" until the agent's ``pin replace`` or ``turn failed``."""

    pattern: ScenePattern
    prompt: str
    """The seller's Edit prompt, as the turn gave it."""
    sent_at: datetime
    deadline: datetime | None = None


class PinStats(_Model):
    """One read-back's snapshot."""

    read_at: datetime
    range_end: date
    impressions: int
    saves: int
    outbound_clicks: int


class Pin(_Model):
    id: str
    """``<week>-<n>``."""
    week_id: date
    slot_at: datetime | None
    """US Eastern; ``None`` once removed."""
    listing_name: str
    status: PinStatus
    pattern: Pattern
    source: PinSource
    media: PinMedia = PinMedia()
    reasons: ShortlistReasons = ShortlistReasons()
    title: str
    description: str
    variant_id: str | None = None
    """``None`` after a hand edit."""
    board: str
    new_board: bool = False
    """Until the board appears in ``pinterest_boards``."""
    link: str | None = None
    pinterest_id: str | None = None
    url: str | None = None
    error: str | None = None
    """Why it didn't post, or why it was missed."""
    approved_at: datetime | None = None
    """The seller's latest approval: a post turn waits 10 minutes after the week's last one."""
    stats: tuple[PinStats, ...] = ()
    history: tuple[PinSource, ...] = ()
    """Replaced sources, so remakes count against the scene budget."""
    remaking: Remaking | None = None


def moved(pin: Pin, status: PinStatus) -> Pin:
    """``pin`` at ``status``, or :class:`IllegalPinMoveError` off the status diagram."""
    if status not in _MOVES[pin.status]:
        raise IllegalPinMoveError(pin.id, pin.status, status)
    return pin.model_copy(update={"status": status})


class Turn(_Model):
    """The message in flight in the week's thread."""

    kind: TurnKind
    sent_at: datetime
    deadline: datetime | None = None


class Upload(_Model):
    """One post turn's CSV, from the turn that sends it to the check after Pinterest took it."""

    csv: str
    """Workspace-relative."""
    sent_at: datetime
    pin_ids: tuple[str, ...]
    """The pins the post turn sent; once uploaded, those the agent uploaded."""
    uploaded_at: datetime | None = None
    verify_due: datetime | None = None
    """When the next check is due: the checks back off from the upload (``VERIFY_BACKOFF``)."""
    checks: int = 0
    """The checks done so far; the last one settles every pin still missing."""
    verified_at: datetime | None = None


class NeedsYou(_Model):
    """A post or verify turn that failed: shown on the week until a turn ends well."""

    reason: str
    at: datetime


class Readback(_Model):
    """Monday's read-back turn, sent into this week's thread (technical design, *Read-back and
    stats*): once each Monday, so it is kept until next Monday's."""

    on: date
    """The Monday it is for."""
    sent_at: datetime
    done_at: datetime | None = None
    error: str | None = None
    """Why it failed: T3 Code didn't take it, or the agent's ``turn failed``."""

    @property
    def waiting(self) -> bool:
        return self.done_at is None and self.error is None


class PinWeek(_Model):
    id: date
    """The week's Monday."""
    status: WeekStatus
    thread_id: str | None = None
    created_at: datetime
    slots: tuple[datetime, ...] = ()
    """US Eastern, in order; slot ``n`` is ``slots[n - 1]``."""
    shortlist: Shortlist = Shortlist()
    turn: Turn | None = None
    ready_at: datetime | None = None
    timed_out: bool = False
    uploads: tuple[Upload, ...] = ()
    reminder_sent_at: datetime | None = None
    needs_you: NeedsYou | None = None
    readback: Readback | None = None


class Board(_Model):
    name: str
    url: str | None = None
    pin_count: int | None = None
    seen_at: datetime | None = None


def same_words(one: str, other: str) -> bool:
    """Equal but for case and spacing, as Pinterest may show a title or board name."""
    return " ".join(one.casefold().split()) == " ".join(other.casefold().split())
