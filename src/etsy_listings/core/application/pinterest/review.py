"""The seller's review of a pin week (technical design, *Review*; spec, *Review*): approve, skip,
undo and remove, the wording and the board, moves and swaps, an app-made image change, Approve
all, and Fill with any eligible listing. AI remakes are ``remakes.py``. Code and records say
"pin week", never "batch" (plan, P8).

Every change runs under the pin weeks' one lock, as the agent's do, so a fill and a ``pin add``
never take one slot."""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from datetime import date, datetime, time
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.pinterest.weeks import (
    DESCRIPTION_MAX,
    HEX,
    TITLE_MAX,
    WEEK_LOCK,
    PinMissingError,
    Renders,
    candidates,
    coming_week,
    design_ref,
    existing_week,
    gallery,
    next_pin_id,
    slot_refusal,
)
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    Board,
    MockupSource,
    Pin,
    PinMedia,
    PinSource,
    PinStatus,
    PinWeek,
    SeoVariant,
    ShortlistReasons,
    WeekStatus,
    moved,
)
from etsy_listings.core.pinterest.shortlist import Candidate, eligible
from etsy_listings.core.pinterest.slots import EASTERN
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

EDITABLE: Final[frozenset[PinStatus]] = frozenset({"pending", "approved", "skipped"})
"""A pin the seller can still change: its wording, board, image and day. One uploading,
scheduled or posted has gone to Pinterest; a missed or removed one has no time left."""
_CURRENT: Final[tuple[WeekStatus, ...]] = ("ready", "building", "running")
"""Which week the page opens on. The technical design says ready, else running; building
comes before running so Saturday's "Preparing next week's pins…" shows while this week's
pins post (interactions, *States and failures*)."""
_PLAIN: Final = (("Black", "#000000"), ("White", "#ffffff"), ("Cream", "#f3ead8"))
"""Artwork alone's swatches after the listing's own shirt colours (interactions, *Pin
details*)."""
_WORD: Final = re.compile(r"[a-z0-9]+")
_PRODUCT_WORDS: Final = frozenset({"shirt", "shirts", "tee", "tees", "t", "tshirt", "tshirts"})
"""Words every board and listing of the shop share, so they never make a board match."""


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class PinChanges(_Model):
    """What the review changes on a pin; each field left out stays as it is."""

    status: Literal["approved", "skipped", "pending", "removed"] | None = None
    """Approve, Skip, Undo (``pending``) or Remove, which empties the slot."""
    title: str | None = None
    description: str | None = None
    """A hand edit: the pin keeps no variant."""
    variant_id: str | None = None
    """One of the listing's variants, whose wording the pin takes."""
    board: str | None = None
    """``new_board`` follows: set while the board isn't one of the account's yet."""


class ImageChange(_Model):
    pattern: Literal["mockup", "artwork"]
    mockup: str | None = None
    """One of the listing's gallery images, for a plain mockup."""
    colour: str | None = None
    """``#rrggbb``, for artwork alone."""


class Fill(_Model):
    slot: int
    listing: str


class FillListing(_Model):
    name: str
    title: str
    section: str | None
    shortlisted: bool
    reasons: ShortlistReasons
    """As the shortlist found them; none for a listing off it."""


class Swatch(_Model):
    name: str
    hex: str


class PinOptions(_Model):
    """What Change image and the wording list offer for a pin's listing."""

    listing: str
    mockups: tuple[str, ...]
    colours: tuple[Swatch, ...]
    artwork: bool
    """The listing has a design file, so artwork alone can be made."""
    variants: tuple[SeoVariant, ...]
    boards: tuple[str, ...]
    """The account's boards, for the board picker."""


class PinRefusedError(RefusedError):
    pass


class NoPinWeekError(MissingError):
    def __init__(self) -> None:
        super().__init__("No pin week yet: the app builds one at its prepare time")


# ---------------------------------------------------------------------------
# Reading


def current_week(workspace: Workspace) -> PinWeek:
    """The newest week in the first status of :data:`_CURRENT` that has one."""
    weeks = PinterestStore(workspace).weeks()
    for status in _CURRENT:
        found = next((week for week in weeks if week.status == status), None)
        if found is not None:
            return found
    raise NoPinWeekError


def read_week(workspace: Workspace, week_id: date) -> PinWeek:
    return existing_week(PinterestStore(workspace), week_id)


def week_pins(workspace: Workspace, week: PinWeek) -> list[Pin]:
    """The week's pins that hold a slot."""
    return [pin for pin in PinterestStore(workspace).pins(week.id) if pin.slot_at is not None]


def media_file(workspace: Workspace, pin_id: str, *, cover: bool = False) -> Path:
    """The pin's image or MP4, or with ``cover`` a slideshow's cover."""
    pin = _pin(PinterestStore(workspace), pin_id)
    file = pin.media.cover if cover else pin.media.file
    if file is None:
        raise MissingError(f"pin {pin_id} has no {'cover' if cover else 'image'} yet")
    return workspace.resolve(file, workspace.root)


def mockup_file(workspace: Workspace, listing: str, path: str) -> Path:
    """One of the listing's gallery images, by the path :func:`options` gave."""
    if path not in gallery(workspace, listing, workspace.load_listing(listing)):
        raise MissingError(f"{path} isn't one of {listing}'s gallery images")
    return workspace.resolve(path, workspace.root)


def first_image(workspace: Workspace, listing: str) -> Path:
    """The listing's first gallery image, which shows it in This Year's matched dialog."""
    images = gallery(workspace, listing, workspace.load_listing(listing))
    if not images:
        raise MissingError(f"{listing} has no gallery image on disk")
    return workspace.resolve(images[0], workspace.root)


def options(workspace: Workspace, pin_id: str) -> PinOptions:
    store = PinterestStore(workspace)
    pin = _pin(store, pin_id)
    name = pin.listing_name
    listing = workspace.load_listing(name)
    return PinOptions(
        listing=name,
        mockups=gallery(workspace, name, listing),
        colours=_swatches(workspace, listing),
        artwork=design_ref(workspace, name, listing) is not None,
        variants=store.seo(name),
        boards=tuple(sorted(_names(store.boards()))),
    )


def _swatches(workspace: Workspace, listing: Listing) -> tuple[Swatch, ...]:
    try:
        dyes = workspace.load_garment_profile(listing.garment_profile).color_hex
    except (ConfigLoadError, OSError):
        dyes = {}
    own = [
        Swatch(name=colour.replace("-", " ").title(), hex=dyes[colour])
        for colour in listing.colors
        if colour in dyes
    ]
    taken = {swatch.hex.lower() for swatch in own}
    plain = [Swatch(name=n, hex=h) for n, h in _PLAIN if h not in taken]
    return (*own, *plain)


def fill_listings(workspace: Workspace, query: str, *, now: datetime) -> list[FillListing]:
    """The listings a fill may use: every eligible one, the week's shortlist first in its
    order, then the rest by title; ``query`` narrows them by name or title."""
    week = _week_or_none(workspace)
    week_id = coming_week(now) if week is None else week.id
    found = {c.listing.name: c.listing for c in _eligible(workspace, week_id, now)}
    entries = [] if week is None else week.shortlist.entries
    # Each shortlisted listing leaves `found`, so what remains is the rest.
    listed = [
        FillListing(
            name=e.listing_name,
            title=e.title,
            section=e.section,
            shortlisted=True,
            reasons=e.reasons,
        )
        for e in entries
        if found.pop(e.listing_name, None) is not None
    ]
    listed += [
        FillListing(name=x.name, title=x.title, section=x.section, shortlisted=False, reasons=_NONE)
        for x in sorted(found.values(), key=lambda x: x.title)
    ]
    words = query.strip().lower()
    return [x for x in listed if words in x.name.lower() or words in x.title.lower()]


def _week_or_none(workspace: Workspace) -> PinWeek | None:
    try:
        return current_week(workspace)
    except NoPinWeekError:
        return None


_NONE = ShortlistReasons()


def _eligible(workspace: Workspace, week_id: date, now: datetime) -> list[Candidate]:
    monday = datetime.combine(week_id, time(), tzinfo=EASTERN)
    last = PinterestStore(workspace).last_pinned()
    return [c for c in candidates(workspace, now) if eligible(c, monday, last)]


# ---------------------------------------------------------------------------
# Changing a pin


def edit_pin(workspace: Workspace, pin_id: str, changes: PinChanges, *, now: datetime) -> Pin:
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        pin = _pin(store, pin_id)
        wording = changes.model_dump(exclude_unset=True, exclude={"status"})
        if wording:
            pin = _reworded(store, _editable(pin), changes)
        if changes.status is not None:
            pin = _moved(pin, changes.status, now)
        store.put_pin(pin)
    return pin


def _reworded(store: PinterestStore, pin: Pin, changes: PinChanges) -> Pin:
    update: dict[str, object] = {}
    if changes.variant_id is not None:
        variant = next((v for v in store.seo(pin.listing_name) if v.id == changes.variant_id), None)
        if variant is None:
            raise PinRefusedError(f"{pin.listing_name} has no variant {changes.variant_id}")
        update |= {"title": variant.title, "description": variant.description}
        update["variant_id"] = variant.id
    update |= _hand_wording(changes)
    if changes.board is not None:
        board = changes.board.strip()
        if not board:
            raise PinRefusedError("name the pin's board")
        update |= {"board": board, "new_board": board not in _names(store.boards())}
    return pin.model_copy(update=update)


def _hand_wording(changes: PinChanges) -> dict[str, object]:
    """A hand edit's title and description; the pin then keeps no variant and shows its own
    words as "Edited" (interactions, *Pin details*)."""
    update: dict[str, object] = {}
    for name, longest in (("title", TITLE_MAX), ("description", DESCRIPTION_MAX)):
        value = getattr(changes, name)
        if value is None:
            continue
        text = value.strip()
        if not 1 <= len(text) <= longest:
            raise PinRefusedError(f"give a {name} of 1 to {longest} characters, not {len(text)}")
        update |= {name: text, "variant_id": None}
    return update


def _moved(pin: Pin, status: PinStatus, now: datetime) -> Pin:
    if status == "approved" and pin.media.render != "done":
        raise PinRefusedError(f"pin {pin.id} has no image to approve yet: change its image")
    if status == "approved" and pin.remaking is not None:
        raise PinRefusedError(f"pin {pin.id} is being remade: approve its new scene")
    found = approved(pin, now) if status == "approved" else moved(pin, status)
    return found.model_copy(update={"slot_at": None}) if status == "removed" else found


def move_pin(workspace: Workspace, pin_id: str, slot: int) -> PinWeek:
    """To an empty slot, or swapping with the slot's pin; neither may have gone to Pinterest."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        pin = _editable(_pin(store, pin_id))
        week = existing_week(store, pin.week_id)
        if not 1 <= slot <= len(week.slots):
            raise PinRefusedError(f"the week has slots 1 to {len(week.slots)}")
        target = week.slots[slot - 1]
        held = next((p for p in store.pins(week.id) if p.slot_at == target), None)
        if held is not None and held.id != pin.id:
            store.put_pin(_editable(held).model_copy(update={"slot_at": pin.slot_at}))
        store.put_pin(pin.model_copy(update={"slot_at": target}))
    return week


def change_image(workspace: Workspace, renders: Renders, pin_id: str, change: ImageChange) -> Pin:
    """An app-made image: the source replaced, the render queued, and the pin back to review
    so the seller approves what they see, as a remake does."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        pin = _editable(_pin(store, pin_id))
        if pin.remaking is not None:
            raise PinRefusedError(f"pin {pin_id} is being remade: wait for its new scene")
        source = _app_made(workspace, pin.listing_name, change)
        pending = pin if pin.status == "pending" else moved(pin, "pending")
        history = (*pin.history, pin.source) if source != pin.source else pin.history
        update = {"pattern": change.pattern, "source": source, "media": PinMedia()}
        store.put_pin(pending.model_copy(update={**update, "history": history}))
    renders.submit(pin_id)
    return _pin(store, pin_id)


def _app_made(workspace: Workspace, name: str, change: ImageChange) -> PinSource:
    listing = workspace.load_listing(name)
    if change.pattern == "mockup":
        mockup = (change.mockup or "").replace("\\", "/")
        if mockup not in gallery(workspace, name, listing):
            raise PinRefusedError(f"choose one of {name}'s mockups")
        return MockupSource(mockup=mockup)
    if change.colour is None or not HEX.fullmatch(change.colour):
        raise PinRefusedError("choose a colour as #rrggbb for artwork alone")
    design = design_ref(workspace, name, listing)
    if design is None:
        raise PinRefusedError(f"{name} has no design file for artwork alone")
    return ArtworkSource(artwork=design, colour=change.colour.lower())


def approve_all(workspace: Workspace, week_id: date, *, now: datetime) -> PinWeek:
    """Every pin waiting for review whose image is done."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        for pin in store.pins(week_id):
            if pin.status == "pending" and pin.media.render == "done" and pin.remaking is None:
                store.put_pin(approved(pin, now))
    return week


# ---------------------------------------------------------------------------
# Fill


def fill(
    workspace: Workspace, renders: Renders, week_id: date, request: Fill, *, now: datetime
) -> Pin:
    """An app-made plain-mockup pin in an empty slot, from any eligible listing: its lead
    mockup, its next unused variant's wording or its Etsy title, and a board matched the way
    the skill matches one, else a new board named for its section (technical design,
    *Review*)."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        pins = store.pins(week_id)
        if refused := slot_refusal(week, pins, request.slot):
            raise PinRefusedError(refused[0].message)
        found = next(
            (c for c in _eligible(workspace, week_id, now) if c.listing.name == request.listing),
            None,
        )
        if found is None or found.signals.etsy_id is None:
            raise PinRefusedError(f"{request.listing} can't be pinned this week")
        name = request.listing
        mockups = gallery(workspace, name, workspace.load_listing(name))
        if not mockups:
            raise PinRefusedError(f"{name} has no mockup image to pin")
        variant = _next_variant(store.seo(name), (p for p in pins if p.listing_name == name))
        title = found.listing.title
        board, new_board = _board_for(store.boards(), found)
        entry = next((e for e in week.shortlist.entries if e.listing_name == name), None)
        pin = Pin(
            id=next_pin_id(week_id, pins),
            week_id=week_id,
            slot_at=week.slots[request.slot - 1],
            listing_name=name,
            status="pending",
            pattern="mockup",
            source=MockupSource(mockup=mockups[0]),
            reasons=_NONE if entry is None else entry.reasons,
            title=(variant.title if variant else title)[:TITLE_MAX],
            description=(variant.description if variant else title)[:DESCRIPTION_MAX],
            variant_id=None if variant is None else variant.id,
            board=board,
            new_board=new_board,
            link=read_pinterest(workspace).model.posting.link_base + str(found.signals.etsy_id),
        )
        store.put_pin(pin)
    renders.submit(pin.id)
    return _pin(store, pin.id)


def _next_variant(variants: Sequence[SeoVariant], pins: Iterable[Pin]) -> SeoVariant | None:
    """The first variant never posted and not on another of the listing's ``pins`` this week:
    ids are the listing's own, so only its pins hold them."""
    held = {p.variant_id for p in pins if p.status != "removed"}
    return next((v for v in variants if v.used_at is None and v.id not in held), None)


def _board_for(boards: Sequence[Board], candidate: Candidate) -> tuple[str, bool]:
    """The board sharing most words with the listing's section, then with its tags; else a
    new board named for the section, or for the listing's title without one."""
    listing = candidate.listing
    section = _words([listing.section or ""])
    tags = _words(listing.tags)
    scored = [
        ((len(section & words), len(tags & words)), board.name)
        for board in boards
        if (words := _words([board.name])) & (section | tags)
    ]
    if scored:
        return max(scored, key=lambda found: found[0])[1], False
    name = listing.section or listing.title
    return name, name not in _names(boards)


def _words(texts: Iterable[str]) -> set[str]:
    return {w for text in texts for w in _WORD.findall(text.lower())} - _PRODUCT_WORDS


def _names(boards: Iterable[Board]) -> set[str]:
    return {board.name for board in boards}


# ---------------------------------------------------------------------------


def approved(pin: Pin, now: datetime) -> Pin:
    """Approved now: the post turn waits 10 minutes after the week's last approval."""
    return moved(pin, "approved").model_copy(update={"approved_at": now})


def _pin(store: PinterestStore, pin_id: str) -> Pin:
    pin = store.pin(pin_id)
    if pin is None:
        raise PinMissingError(pin_id)
    return pin


def _editable(pin: Pin) -> Pin:
    if pin.status not in EDITABLE:
        raise PinRefusedError(f"pin {pin.id} is {pin.status}: it can't change now")
    return pin
