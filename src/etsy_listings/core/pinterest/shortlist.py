"""The listings a pin week may use, with their reasons (technical design, *The shortlist*; spec,
*Which listings get pinned*)."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Final

from etsy_listings.core.config.pinterest import Occasion, PinterestSettings, Shares
from etsy_listings.core.pinterest.model import (
    REASON_ORDER,
    ReasonKind,
    SeasonalOccasion,
    Shortlist,
    ShortlistEntry,
    ShortlistReasons,
)
from etsy_listings.core.pinterest.occasions import ListingText, in_season, match_reason
from etsy_listings.core.pinterest.signals import ListingSignals
from etsy_listings.core.pinterest.slots import EASTERN, week_slots

REST: Final = timedelta(days=28)
"""A listing scheduled or posted this recently waits (spec: 4 weeks)."""
NEW_FOR: Final = timedelta(days=60)
LISTINGS_PER_SLOT: Final = 3


@dataclass(frozen=True)
class Candidate:
    """A workspace listing as the shortlist weighs it."""

    listing: ListingText
    signals: ListingSignals


@dataclass(frozen=True)
class _Ranked:
    candidate: Candidate
    etsy_id: int
    reasons: ShortlistReasons


def quotas(slots: int, shares: Shares) -> dict[ReasonKind, int]:
    """Slots per reason: ``slots`` × each share, floored, with the slots left over going to the
    largest remainders; a tied remainder goes to the earlier reason in :data:`REASON_ORDER`."""
    exact = {kind: slots * getattr(shares, kind) for kind in REASON_ORDER}
    found: dict[ReasonKind, int] = {kind: share // 100 for kind, share in exact.items()}
    left = slots - sum(found.values())
    by_remainder = sorted(REASON_ORDER, key=lambda kind: -(exact[kind] % 100))
    for kind in by_remainder[:left]:
        found[kind] += 1
    return found


def build_shortlist(
    week: date,
    settings: PinterestSettings,
    candidates: Iterable[Candidate],
    last_pinned: Mapping[str, datetime],
) -> Shortlist:
    """At most 3 listings a slot of the pin week starting Monday ``week``, taken by quota from
    each reason's ranking, by reason then rank. ``settings`` gives the slots, the balance's
    shares (auto-adjust passes its own) and the occasions; ``last_pinned`` each listing's
    latest scheduled or posted slot."""
    monday = datetime.combine(week, time(), tzinfo=EASTERN)
    ranked = [
        found
        for candidate in candidates
        if _eligible(candidate, monday, last_pinned)
        and (found := _ranked(candidate, week, monday, settings.occasions)) is not None
    ]
    rankings = {kind: _ranking(kind, ranked) for kind in REASON_ORDER}
    slot_quotas = quotas(len(week_slots(week, settings.schedule)), settings.balance.shares)
    # Spill-over at the slots' own scale gives the quotas the week records; the same at
    # 3 a slot picks the listings.
    after_spill = Counter(_take(rankings, slot_quotas).values())
    taken = _take(rankings, {kind: q * LISTINGS_PER_SLOT for kind, q in slot_quotas.items()})
    return Shortlist(
        quotas={kind: after_spill[kind] for kind in REASON_ORDER},
        entries=tuple(
            _entry(r, kind)
            for kind in REASON_ORDER
            for r in rankings[kind]
            if taken.get(r.candidate.listing.name) == kind
        ),
    )


def _eligible(candidate: Candidate, monday: datetime, last_pinned: Mapping[str, datetime]) -> bool:
    signals = candidate.signals
    if signals.etsy_id is None or not signals.active:
        return False
    last = last_pinned.get(candidate.listing.name)
    return last is None or last < monday - REST


def _ranked(
    candidate: Candidate, week: date, monday: datetime, occasions: Sequence[Occasion]
) -> _Ranked | None:
    signals = candidate.signals
    assert signals.etsy_id is not None
    seasonal = sorted(
        (
            SeasonalOccasion(
                id=occasion.id,
                name=occasion.name,
                day=found.first,
                days_until=max(0, (found.first - week).days),
            )
            for occasion in occasions
            if (found := in_season(occasion, week)) is not None
            and match_reason(occasion, candidate.listing) is not None
        ),
        key=lambda occasion: occasion.days_until,
    )
    created = signals.created_at
    reasons = ShortlistReasons(
        seasonal=tuple(seasonal),
        created_at=created if created is not None and created >= monday - NEW_FOR else None,
        units_sold=signals.units_sold,
    )
    return _Ranked(candidate, signals.etsy_id, reasons) if reasons.kinds else None


def _ranking(kind: ReasonKind, ranked: list[_Ranked]) -> list[_Ranked]:
    """Seasonal by nearest occasion, then units sold; new newest first; best by units sold,
    then views, then favourites. The listing's name settles the rest."""
    # Sorted by name first: the sorts below are stable, so the name settles their ties.
    held = sorted(
        (r for r in ranked if kind in r.reasons.kinds), key=lambda r: r.candidate.listing.name
    )
    if kind == "seasonal":
        held.sort(key=lambda r: (r.reasons.seasonal[0].days_until, -r.reasons.units_sold))
    elif kind == "new":
        held.sort(key=lambda r: r.candidate.signals.created_at or datetime.now(UTC), reverse=True)
    else:
        held.sort(key=_best_key)
    return held


def _best_key(ranked: _Ranked) -> tuple[int, int, int]:
    signals = ranked.candidate.signals
    return (-signals.units_sold, -signals.views, -signals.favourites)


def _take(
    rankings: Mapping[ReasonKind, list[_Ranked]], wanted: Mapping[ReasonKind, int]
) -> dict[str, ReasonKind]:
    """Listing name to the reason that took it: each reason's ``wanted`` from the top of its
    ranking, a listing taken once, under the first reason that reaches it. A reason short of
    listings passes what it couldn't take to the next in :data:`REASON_ORDER`; what the last
    can't take goes round once more, to those with listings left."""
    taken: dict[str, ReasonKind] = {}
    spare = 0
    for round_ in range(2):
        for kind in REASON_ORDER:
            want = spare + (wanted[kind] if round_ == 0 else 0)
            names = [r.candidate.listing.name for r in rankings[kind]]
            free = [name for name in names if name not in taken][:want]
            taken.update(dict.fromkeys(free, kind))
            spare = want - len(free)
    return taken


def _entry(ranked: _Ranked, kind: ReasonKind) -> ShortlistEntry:
    listing = ranked.candidate.listing
    return ShortlistEntry(
        listing_name=listing.name,
        etsy_id=ranked.etsy_id,
        title=listing.title,
        tags=listing.tags,
        section=listing.section,
        taken_as=kind,
        reasons=ranked.reasons,
    )
