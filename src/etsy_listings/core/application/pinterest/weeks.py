"""Pin weeks and their agent (technical design, *Building a pin week*, *The CLI*, *Timeout*,
*Notifications*; ADR-0079): the build that writes the run folder and starts the week's T3
thread, the agent's ``pin add``, ``pin replace``, ``week ready`` and ``turn failed``, and the
build timeout. Code and records say "pin week", never "batch" (plan, P8).

Every agent call answers ``{ok, pin?, errors[], render_errors[]}``: a refused pin with every
field's refusal at once, and each of the week's failed renders, so the agent hears of a render
that failed after its ``pin add`` returned on its next call."""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Final, Protocol

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict

from etsy_listings.core.ai.listing_inputs import stock_design_image
from etsy_listings.core.application.orders.t3_project import SERVER_VAR, own_checkout
from etsy_listings.core.application.pinterest.config import read_pinterest, shop_listings
from etsy_listings.core.clients.t3 import T3Client, ThreadStart
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import media_kind
from etsy_listings.core.config.pinterest import PinterestSettings
from etsy_listings.core.engine.lock import to_workspace_relative_posix
from etsy_listings.core.engine.stages.render import entry_image
from etsy_listings.core.errors import MissingError
from etsy_listings.core.pinterest.adjust import effective, read_auto
from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    MockupSource,
    NeedsYou,
    Pattern,
    Pin,
    PinMedia,
    PinSource,
    PinWeek,
    SceneSource,
    Shortlist,
    ShortlistEntry,
    SlidesSource,
    Turn,
    TurnKind,
    Upload,
    moved,
)
from etsy_listings.core.pinterest.render import PinRenderError, check_scene, is_template_render
from etsy_listings.core.pinterest.scenes import scene_budget, use_scene
from etsy_listings.core.pinterest.shortlist import Candidate, build_shortlist
from etsy_listings.core.pinterest.signals import has_signals, listing_signals
from etsy_listings.core.pinterest.slots import week_slots
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.pinterest.video import TooFewSlidesError, pick_slides
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.needs import needs_you
from etsy_listings.core.push.sender import Push, PushSender, deliver
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

SKILL: Final = "pinterest-week"
SEO_SKILL: Final = "pinterest-seo"
PUSH_PATH: Final = "/pinterest"
TITLE_MAX: Final = 100
DESCRIPTION_MAX: Final = 500
PROMPT_MAX: Final = 2000
NO_SCENES: Final = "No AI scenes left this month: use mockup or artwork"
APP_MADE: Final[frozenset[Pattern]] = frozenset({"mockup", "artwork"})
AI_SCENES: Final[frozenset[Pattern]] = frozenset({"model", "flatlay"})
_PREPARE_DAYS: Final = {"fri": 3, "sat": 2, "sun": 1}
"""How many days before the week's Monday each ``schedule.prepare`` day is."""
HEX: Final = re.compile(r"#[0-9a-fA-F]{6}")
_SCENE_SUFFIXES: Final = frozenset({".png", ".jpg", ".jpeg", ".webp"})
_REPLACEABLE: Final = frozenset({"pending", "approved", "skipped"})
"""A remake puts the pin back to review; one already going to Pinterest stays as it is."""
WEEK_LOCK = threading.Lock()
"""One pin week change at a time in this process (the server is the only writer), so two
``pin add`` calls never fill one slot."""


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class PinFields(_Model):
    """What ``pin add`` and ``pin replace`` give."""

    pattern: Pattern
    mockup: str | None = None
    """A path from the listing's ``mockups`` in ``shortlist.json``."""
    colour: str | None = None
    """``#rrggbb``: artwork alone's background."""
    image: str | None = None
    """An AI scene: the file ``POST /weeks/{week}/scenes`` stored, workspace-relative."""
    prompt: str | None = None
    """An AI scene's Kittl prompt, as Setting, Person, Props and Mood lines."""
    title: str
    description: str
    variant: str | None = None
    """An unused SEO variant of the listing's that this wording is; without one the wording is
    the agent's own and the pin has no variant, as after a hand edit."""
    board: str
    new_board: bool = False
    """Set exactly when ``board`` isn't one of the account's boards yet."""


class NewPin(PinFields):
    slot: int
    """1 for the week's first slot."""
    listing: str


class FieldError(_Model):
    field: str
    message: str


class RenderError(_Model):
    pin: str
    error: str


class AgentAnswer(_Model):
    ok: bool
    pin: Pin | None = None
    errors: tuple[FieldError, ...] = ()
    render_errors: tuple[RenderError, ...] = ()


class PinWeekMissingError(MissingError):
    def __init__(self, week: date) -> None:
        super().__init__(f"No pin week {week.isoformat()}: the app builds one at its prepare time")


class PinMissingError(MissingError):
    def __init__(self, pin_id: str) -> None:
        super().__init__(f"No pin {pin_id}")


class Renders(Protocol):
    def submit(self, pin_id: str) -> None: ...


@dataclass(frozen=True)
class PinterestPushes:
    """Pinterest's pushes, to every device, while Admin → Notifications has Pinterest on."""

    devices: DeviceStore
    sender: PushSender

    def send(
        self, workspace: Workspace, title: str, body: str, *, now: datetime, path: str = PUSH_PATH
    ) -> None:
        settings = workspace.settings_if_readable(skipping="a Pinterest push")
        if settings is None or not settings.notifications.pinterest:
            return
        # The badge counts orders in Needs you, as every push's does (ADR-0072).
        push = Push(title, body, path, badge=len(needs_you(workspace, now=now)))
        for device in self.devices.all():
            deliver(self.devices, self.sender, device, push, now=now)


# ---------------------------------------------------------------------------
# Building a week


def pin_settings(workspace: Workspace) -> PinterestSettings:
    """``pinterest.yaml``'s settings with auto-adjust's balance and mix wherever it is on:
    what the shortlist and ``mix.json`` use."""
    return effective(read_pinterest(workspace).model, read_auto(workspace))


def coming_week(now: datetime) -> date:
    """The Monday after today, on the PC's clock."""
    today = now.astimezone().date()
    return today + timedelta(days=7 - today.weekday())


def prepare_at(week: date, prepare: str) -> datetime:
    """When the week builds: ``schedule.prepare`` (``sat-09:00``) before its Monday, local."""
    day, clock = prepare.split("-")
    on = week - timedelta(days=_PREPARE_DAYS[day])
    return datetime.combine(on, time.fromisoformat(clock)).astimezone()


# The t3 CLI has no grouping flag, so the build brief asks the agent, as an order's does
# (ORDER_GROUP_INSTRUCTIONS). T3 knows a group by its UUID; the seller named it 2026-12-21.
PIN_GROUP_INSTRUCTIONS: Final = (
    "First, unless this thread is already grouped, call `t3_thread_group` with "
    '`{"action":"group","group":{"id":"4b100928-fe1b-485d-9892-a01e9e05c902",'
    '"name":"Listings • Pinterest","icon":{"kind":"lucide","name":"pin","color":"rose"}}}`. '
    "If grouping is unavailable, carry on with the turn.\n\n"
)


def thread_title(week: date) -> str:
    sunday = week + timedelta(days=6)
    return f"Pinterest pins · {week:%b} {week.day} – {sunday:%b} {sunday.day}"


def build_week(
    workspace: Workspace, t3: T3Client, *, now: datetime, refresh: Callable[[], None]
) -> PinWeek | None:
    """Builds the coming week once its prepare time has passed, unless it exists. ``refresh``
    fills an empty signals cache first, so a wiped ``cache.db`` doesn't empty the shortlist.
    A thread that doesn't start leaves no week, so the next run tries again."""
    week_id = coming_week(now)
    settings = pin_settings(workspace)
    store = PinterestStore(workspace)
    if now < prepare_at(week_id, settings.schedule.prepare) or store.week(week_id) is not None:
        return None
    if not has_signals(workspace):
        refresh()
    shortlist = week_shortlist(workspace, store, week_id, settings, now)
    if not shortlist.entries:
        # No agent turn with nothing to pin: no listing deployed and active, or all rested.
        _log.info("pin week %s has an empty shortlist; it waits for the next run", week_id)
        return None
    week = PinWeek(
        id=week_id,
        status="building",
        created_at=now,
        slots=week_slots(week_id, settings.schedule),
        shortlist=shortlist,
    )
    left = scene_budget(workspace, settings.scenes.monthly_budget, now=now).left
    brief = _write_run(workspace, store, week, left)
    store.put_week(week)
    agent = settings.agent
    started = t3.start_thread(
        ThreadStart(
            project=agent.t3_project or str(workspace.root),
            brief=brief + host_words(),
            provider=agent.provider,
            model=agent.model,
            options=agent.options,
            title=thread_title(week_id),
        )
    )
    if started.thread_id is None:
        _log.warning("pin week %s didn't start its thread: %s", week_id, started.error)
        store.delete_week(week_id)
        return None
    deadline = now + timedelta(minutes=agent.timeout_minutes)
    built = week.model_copy(
        update={
            "thread_id": started.thread_id,
            "turn": Turn(kind="build", sent_at=now, deadline=deadline),
        }
    )
    store.put_week(built)
    return built


def week_shortlist(
    workspace: Workspace,
    store: PinterestStore,
    week: date,
    settings: PinterestSettings,
    now: datetime,
) -> Shortlist:
    found = build_shortlist(week, settings, candidates(workspace, now), store.last_pinned())
    entries = tuple(_with_files(workspace, store, entry) for entry in found.entries)
    return found.model_copy(update={"entries": entries})


def candidates(workspace: Workspace, now: datetime) -> list[Candidate]:
    """Every workspace listing with its signals, as the shortlist and a fill weigh them."""
    signals = listing_signals(workspace, now=now)
    return [
        Candidate(listing, signals[listing.name])
        for listing in shop_listings(workspace)
        if listing.name in signals
    ]


def _with_files(
    workspace: Workspace, store: PinterestStore, entry: ShortlistEntry
) -> ShortlistEntry:
    """The entry with what the agent picks a pin's source and wording from: a variant used at
    upload is never offered again."""
    name = entry.listing_name
    listing = workspace.load_listing(name)
    unused = tuple(v for v in store.seo(name) if v.used_at is None)
    return entry.model_copy(
        update={
            "mockups": gallery(workspace, name, listing),
            "design": design_ref(workspace, name, listing),
            "variants": unused,
            "needs_variants": not unused,
        }
    )


def design_ref(workspace: Workspace, name: str, listing: Listing) -> str | None:
    """The listing's design file, workspace-relative, for artwork alone; ``None`` for a custom
    listing or a design not on disk."""
    if listing.kind == "custom":
        return None
    design = stock_design_image(workspace, name, listing.design)
    return _relative(workspace, design) if design and design.is_file() else None


def gallery(workspace: Workspace, name: str, listing: Listing) -> tuple[str, ...]:
    """The listing's own mockups that are on disk: the gallery images rendered from its mockup
    templates and layers. A file the gallery names by path (a shared size guide or info card
    in ``common-media``) is no pin's picture, so it is never offered."""
    found: list[str] = []
    for entry in listing.media:
        if isinstance(entry, str) or media_kind(entry) != "image":
            continue
        path = entry_image(workspace, name, listing, entry)
        if path.is_file():
            found.append(_relative(workspace, path))
    return tuple(dict.fromkeys(found))


def _relative(workspace: Workspace, path: os.PathLike[str]) -> str:
    return to_workspace_relative_posix(workspace.root, workspace.root / path)


def weekly_scenes(settings: PinterestSettings, slots: int) -> int:
    """The week's AI-scene slots before the budget: auto-adjust's while it is on (see
    :func:`pin_settings`), else the stepper's."""
    return min(settings.mix.scenes_per_week, slots)


def weekly_videos(settings: PinterestSettings, slots: int, scenes: int) -> int:
    """The week's slideshow slots: the stepper's, in the slots the week's AI scenes leave
    before the budget, so scenes the budget can't make go to app-made pins, never to videos
    (technical design, *Building a pin week*)."""
    return min(settings.mix.videos_per_week, slots - scenes)


def _mix(slots: int, scenes: int, videos: int) -> dict[str, int]:
    """Slots per pattern type: AI scenes only while the month's budget has them, the week's
    videos, the rest app-made (plan, P2)."""
    return {"app_made": slots - scenes - videos, "scenes": scenes, "videos": videos}


def _write_run(workspace: Workspace, store: PinterestStore, week: PinWeek, left: int) -> str:
    """Writes ``.state/pinterest/<week>/run/`` and returns the brief, which is short like a
    design run's: the skill and the files say the rest. ``left`` is the month's scenes left."""
    settings = pin_settings(workspace)
    weekly = weekly_scenes(settings, len(week.slots))
    scenes = min(weekly, left)
    videos = weekly_videos(settings, len(week.slots), weekly)
    run = run_folder(workspace, week.id)
    run.mkdir(parents=True, exist_ok=True)
    slots = [{"slot": n, "at": at.isoformat()} for n, at in enumerate(week.slots, start=1)]
    files = {
        "shortlist.json": week.shortlist.model_dump(mode="json"),
        "boards.json": [board.model_dump(mode="json") for board in store.boards()],
        "mix.json": {"slots": slots, **_mix(len(week.slots), scenes, videos), "scenes_left": left},
    }
    for name, content in files.items():
        (run / name).write_bytes(json.dumps(content, indent=2).encode("utf-8"))
    day = week.id.isoformat()
    brief = (
        PIN_GROUP_INSTRUCTIONS + f"Use the {SKILL} skill.\n"
        "Turn: build\n"
        f"Week: {day}\n"
        f"Run folder: {run}\n"
        "Read shortlist.json, boards.json and mix.json in the run folder.\n"
        f"Add each pin with `etsy-listings pinterest pin add --week {day} ...`.\n"
        f"End this turn with `etsy-listings pinterest week ready --week {day}`, or with "
        f'`etsy-listings pinterest turn failed --week {day} --reason "..."` if you can\'t.\n'
    )
    (run / "brief.txt").write_bytes(brief.encode("utf-8"))
    return brief


def run_folder(workspace: Workspace, week: date) -> Path:
    return workspace.pinterest_dir() / week.isoformat() / "run"


def host_words() -> str:
    """The checkout and the server that started the thread, as a design run's brief has."""
    repo, server = own_checkout(), os.environ.get(SERVER_VAR)
    lines = []
    if repo is not None:
        lines.append(f'Run etsy-listings as `uv run --project "{repo}" etsy-listings`.')
        # The workspace's T3 project links only the custom-order-design skill (t3_project);
        # pinterest-week calls pinterest-seo for a listing with no unused variant (PR 12).
        for name in (SKILL, SEO_SKILL):
            skill = repo / ".claude" / "skills" / name / "SKILL.md"
            lines.append(f"The {name} skill is `{skill}`.")
    if server:
        lines.append(f"Give each `etsy-listings pinterest` command `--server {server}`.")
    return "".join(f"{line}\n" for line in lines)


# ---------------------------------------------------------------------------
# pin add and pin replace


def add_pin(
    workspace: Workspace, renders: Renders, week_id: date, new: NewPin, *, now: datetime
) -> AgentAnswer:
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        pins = store.pins(week_id)
        errors = slot_refusal(week, pins, new.slot)
        checked = _checked(
            workspace, store, week, pins, new, listing=new.listing, own=None, now=now
        )
        if errors or isinstance(checked, list):
            refused = errors + (checked if isinstance(checked, list) else [])
            return _answer(store, week_id, errors=refused)
        entry, source = checked
        pin = Pin(
            id=next_pin_id(week_id, pins),
            week_id=week_id,
            slot_at=week.slots[new.slot - 1],
            listing_name=new.listing,
            status="pending",
            pattern=new.pattern,
            source=source,
            reasons=entry.reasons,
            title=new.title.strip(),
            description=new.description.strip(),
            variant_id=new.variant or None,
            board=new.board.strip(),
            new_board=new.new_board,
            link=read_pinterest(workspace).model.posting.link_base + str(entry.etsy_id),
        )
        store.put_pin(pin)
        if isinstance(source, SceneSource):
            use_scene(workspace, now=now)
    renders.submit(pin.id)
    return _answer(store, week_id, pin_id=pin.id)


def replace_pin(
    workspace: Workspace, renders: Renders, pin_id: str, fields: PinFields, *, now: datetime
) -> AgentAnswer:
    """A remake: the pin's source, media and wording replaced, its slot kept, back to review.
    A new AI scene uses one of the month's budget and ends the pin's remake."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        own = store.pin(pin_id)
        if own is None:
            raise PinMissingError(pin_id)
        week = existing_week(store, own.week_id)
        pins = store.pins(own.week_id)
        checked = _checked(
            workspace, store, week, pins, fields, listing=own.listing_name, own=own, now=now
        )
        if own.status not in _REPLACEABLE:
            refusal = FieldError(field="pin", message=f"pin {pin_id} is {own.status}: it stays")
            checked = [refusal, *(checked if isinstance(checked, list) else [])]
        if isinstance(checked, list):
            return _answer(store, own.week_id, errors=checked)
        _entry, source = checked
        pending = own if own.status == "pending" else moved(own, "pending")
        pin = pending.model_copy(
            update={
                "pattern": fields.pattern,
                "source": source,
                "media": PinMedia(),
                "title": fields.title.strip(),
                "description": fields.description.strip(),
                "variant_id": fields.variant or _kept_variant(own, fields),
                "board": fields.board.strip(),
                "new_board": fields.new_board,
                "history": (*own.history, own.source) if source != own.source else own.history,
                "remaking": None,
            }
        )
        store.put_pin(pin)
        if isinstance(source, SceneSource) and source != own.source:
            use_scene(workspace, now=now)
    renders.submit(pin_id)
    return _answer(store, own.week_id, pin_id=pin_id)


def _kept_variant(own: Pin, fields: PinFields) -> str | None:
    """A remake's ``pin replace`` that keeps the pin's words keeps its variant, so the variant
    is still marked used at upload; new words are the agent's own."""
    same = (fields.title.strip(), fields.description.strip()) == (own.title, own.description)
    return own.variant_id if same else None


def existing_week(store: PinterestStore, week_id: date) -> PinWeek:
    week = store.week(week_id)
    if week is None:
        raise PinWeekMissingError(week_id)
    return week


def next_pin_id(week_id: date, pins: Sequence[Pin]) -> str:
    """``<week>-<n>``, one past the week's highest ``n``; removed pins keep their numbers."""
    number = max((int(p.id.rsplit("-", 1)[1]) for p in pins), default=0) + 1
    return f"{week_id.isoformat()}-{number}"


def slot_refusal(week: PinWeek, pins: Sequence[Pin], slot: int) -> list[FieldError]:
    if not 1 <= slot <= len(week.slots):
        return [FieldError(field="slot", message=f"the week has slots 1 to {len(week.slots)}")]
    held = next((p for p in pins if p.slot_at == week.slots[slot - 1]), None)
    if held is not None:
        return [FieldError(field="slot", message=f"slot {slot} already has pin {held.id}")]
    return []


@dataclass(frozen=True)
class _Scenes:
    weekly: int
    """The week's AI-scene slots before the budget."""
    left: int
    """The month's scenes left for this pin."""
    videos: int
    """The week's slideshow slots, as ``mix.json`` gave them."""


def _scenes(workspace: Workspace, week: PinWeek, own: Pin | None, now: datetime) -> _Scenes:
    settings = pin_settings(workspace)
    budget = scene_budget(workspace, settings.scenes.monthly_budget, now=now).left
    # A remake on its way holds its own scene back: that one is this pin's.
    held = 1 if own is not None and own.remaking is not None else 0
    weekly = weekly_scenes(settings, len(week.slots))
    return _Scenes(weekly, budget + held, weekly_videos(settings, len(week.slots), weekly))


def _checked(  # noqa: PLR0913 -- the week, its pins and the pin's fields
    workspace: Workspace,
    store: PinterestStore,
    week: PinWeek,
    pins: Sequence[Pin],
    fields: PinFields,
    *,
    listing: str,
    own: Pin | None,
    now: datetime,
) -> tuple[ShortlistEntry, PinSource] | list[FieldError]:
    """The pin's shortlist entry and source, or every field's refusal (technical design,
    *Validation in pin add / pin replace*)."""
    refused: dict[str, str] = {}
    scenes = _scenes(workspace, week, own, now)
    entry = _entry_refusals(week, pins, fields, refused, listing=listing, own=own, scenes=scenes)
    _mockup_refusal(workspace, entry, fields, refused)
    source = _source(workspace, week, entry, fields, refused)
    _wording_refusals(store, listing, fields, refused)
    _board_refusal(store, fields, refused)
    if refused or source is None:
        return [FieldError(field=name, message=message) for name, message in refused.items()]
    assert entry is not None  # a source is only found from the listing's entry
    return entry, source


def _entry_refusals(  # noqa: PLR0913 -- the week, its pins and the pin's fields
    week: PinWeek,
    pins: Sequence[Pin],
    fields: PinFields,
    refused: dict[str, str],
    *,
    listing: str,
    own: Pin | None,
    scenes: _Scenes,
) -> ShortlistEntry | None:
    """The listing's shortlist entry; the listing and the pattern refused as they must be."""
    entry = next((e for e in week.shortlist.entries if e.listing_name == listing), None)
    if entry is None:
        refused["listing"] = f"{listing} isn't on this week's shortlist"
    others = [p for p in pins if p.status != "removed" and (own is None or p.id != own.id)]
    if (mix := _mix_refusal(fields.pattern, others, scenes, own)) is not None:
        refused["pattern"] = mix
    return entry


def _mix_refusal(
    pattern: Pattern, others: Sequence[Pin], scenes: _Scenes, own: Pin | None
) -> str | None:
    if pattern in APP_MADE:
        return None
    if pattern == "video":
        return _video_refusal(others, scenes.videos)
    if scenes.left <= 0:
        return NO_SCENES
    # The seller's own remake isn't held to the agent's weekly mix, only to the budget.
    if own is not None and own.remaking is not None:
        return None
    if sum(p.pattern in AI_SCENES for p in others) < scenes.weekly:
        return None
    return f"mix.json leaves no more AI scenes this week ({scenes.weekly}): use mockup or artwork"


def _video_refusal(others: Sequence[Pin], videos: int) -> str | None:
    if sum(p.pattern == "video" for p in others) < videos:
        return None
    return f"mix.json leaves no more videos this week ({videos}): use mockup or artwork"


def _mockup_refusal(
    workspace: Workspace, entry: ShortlistEntry | None, fields: PinFields, refused: dict[str, str]
) -> None:
    """A ``--mockup`` given is one of the listing's gallery images, whatever the pattern."""
    mockup = _mockup(fields)
    if mockup is None:
        if fields.pattern == "mockup":
            refused["mockup"] = "give --mockup, one of the listing's mockups in shortlist.json"
    elif not exists_in(workspace, mockup):
        refused["mockup"] = f"{mockup} doesn't exist"
    elif entry is not None and mockup not in entry.mockups:
        refused["mockup"] = f"{mockup} isn't one of {entry.listing_name}'s gallery images"


def _source(
    workspace: Workspace,
    week: PinWeek,
    entry: ShortlistEntry | None,
    fields: PinFields,
    refused: dict[str, str],
) -> PinSource | None:
    mockup = _mockup(fields)
    if fields.pattern == "mockup":
        found = entry is not None and mockup is not None and "mockup" not in refused
        return MockupSource(mockup=mockup) if found and mockup else None
    if fields.pattern == "artwork":
        return _artwork(workspace, entry, fields.colour, refused)
    if fields.pattern in AI_SCENES:
        return _scene(workspace, week, fields, refused)
    return _slides(workspace, entry, mockup, refused)


def slide_photos(workspace: Workspace, entry: ShortlistEntry) -> list[str]:
    """The listing's gallery images a slideshow may show: its template renders."""
    return [ref for ref in entry.mockups if is_template_render(workspace, entry.listing_name, ref)]


def _slides(
    workspace: Workspace, entry: ShortlistEntry | None, first: str | None, refused: dict[str, str]
) -> SlidesSource | None:
    """A slideshow of the listing's mockup photos, ``--mockup`` first when given (plan, PR 11).
    Its cards (a size guide, an info card) are left out: they aren't photos to crop."""
    if entry is None or "mockup" in refused:
        return None
    photos = slide_photos(workspace, entry)
    if first is not None and first not in photos:
        refused["mockup"] = (
            f"a slideshow opens on one of {entry.listing_name}'s mockup photos, not {first}"
        )
        return None
    try:
        return SlidesSource(slides=pick_slides(photos, first))
    except TooFewSlidesError as exc:
        refused.setdefault("pattern", f"{entry.listing_name}: {exc}")
        return None


def _scene(
    workspace: Workspace, week: PinWeek, fields: PinFields, refused: dict[str, str]
) -> SceneSource | None:
    """The scene the agent stored for this week (``pin add --image`` does), at 2:3."""
    prompt = (fields.prompt or "").strip()
    if not 1 <= len(prompt) <= PROMPT_MAX:
        refused["prompt"] = f"give --prompt, the Kittl prompt, of 1 to {PROMPT_MAX} characters"
    image = (fields.image or "").replace("\\", "/")
    folder = _relative(workspace, workspace.pinterest_dir() / week.id.isoformat()) + "/"
    if not image.startswith(folder) or not exists_in(workspace, image):
        refused["image"] = "give --image, the scene you made in Kittl"
    elif (refusal := scene_refusal(workspace.resolve(image, workspace.root))) is not None:
        refused["image"] = refusal
    if "prompt" in refused or "image" in refused:
        return None
    return SceneSource(scene=image, prompt=prompt)


def scene_refusal(path: Path) -> str | None:
    """Why an AI scene can't be a pin: not an image, or not 2:3 and 1000 px wide."""
    try:
        with Image.open(path) as image:
            check_scene(image.size)
    except PinRenderError as exc:
        return str(exc)
    except (UnidentifiedImageError, OSError):
        return f"{path.name} isn't an image"
    return None


class SceneStored(_Model):
    ok: bool
    scene: str | None = None
    """What ``pin add`` and ``pin replace`` take as ``image``."""
    errors: tuple[FieldError, ...] = ()


def store_scene(workspace: Workspace, week_id: date, name: str, data: bytes) -> SceneStored:
    """Keeps the agent's Kittl scene under the week, where retention deletes it with the week
    (technical design, *Media and rendering*), once it is a 2:3 image."""
    existing_week(PinterestStore(workspace), week_id)
    folder = workspace.pinterest_dir() / week_id.isoformat() / "scenes"
    folder.mkdir(parents=True, exist_ok=True)
    suffix = Path(name).suffix.lower() if Path(name).suffix.lower() in _SCENE_SUFFIXES else ".png"
    path = folder / f"{uuid.uuid4().hex}{suffix}"
    path.write_bytes(data)
    if (refusal := scene_refusal(path)) is not None:
        path.unlink()
        return SceneStored(ok=False, errors=(FieldError(field="image", message=refusal),))
    return SceneStored(ok=True, scene=_relative(workspace, path))


def _artwork(
    workspace: Workspace, entry: ShortlistEntry | None, colour: str | None, refused: dict[str, str]
) -> ArtworkSource | None:
    if colour is None or not HEX.fullmatch(colour):
        refused["colour"] = "give --colour as #rrggbb for artwork alone"
    if entry is None:
        return None
    design = entry.design
    if design is None or not exists_in(workspace, design):
        refused["pattern"] = f"{entry.listing_name} has no design file for artwork alone"
        return None
    return (
        None
        if "colour" in refused or colour is None
        else ArtworkSource(artwork=design, colour=colour.lower())
    )


def _mockup(fields: PinFields) -> str | None:
    return None if fields.mockup is None else fields.mockup.replace("\\", "/")


def _wording_refusals(
    store: PinterestStore, listing: str, fields: PinFields, refused: dict[str, str]
) -> None:
    text = {
        "title": (fields.title, TITLE_MAX),
        "description": (fields.description, DESCRIPTION_MAX),
    }
    for name, (value, longest) in text.items():
        if not 1 <= len(value.strip()) <= longest:
            refused[name] = f"give a {name} of 1 to {longest} characters, not {len(value.strip())}"
    if not fields.variant:
        return
    variant = next((v for v in store.seo(listing) if v.id == fields.variant), None)
    if variant is None:
        refused["variant"] = f"{listing} has no SEO variant {fields.variant}"
    elif variant.used_at is not None:
        # A repeat pin uses a variant it hasn't used before (spec, *Wording*).
        refused["variant"] = (
            f"{fields.variant} was used on an earlier pin: pick an unused one from shortlist.json"
        )


def _board_refusal(store: PinterestStore, fields: PinFields, refused: dict[str, str]) -> None:
    board = fields.board.strip()
    known = board in {b.name for b in store.boards()}
    if not board:
        refused["board"] = "name the pin's board"
    elif known and fields.new_board:
        refused["new_board"] = f"{board} is already a board: leave out --new-board"
    elif not known and not fields.new_board:
        refused["new_board"] = f"{board} isn't a board yet: add --new-board to propose it"


def exists_in(workspace: Workspace, ref: str) -> bool:
    try:
        return workspace.resolve(ref, workspace.root).is_file()
    except ValueError:  # an absolute path, or one outside the workspace
        return False


def _answer(
    store: PinterestStore,
    week_id: date,
    *,
    pin_id: str | None = None,
    errors: Sequence[FieldError] = (),
) -> AgentAnswer:
    pins = store.pins(week_id)
    failed = tuple(
        RenderError(pin=p.id, error=p.media.render_error or "the render failed")
        for p in pins
        if p.media.render == "failed" and p.status != "removed"
    )
    pin = next((p for p in pins if p.id == pin_id), None)
    return AgentAnswer(ok=not errors, pin=pin, errors=tuple(errors), render_errors=failed)


# ---------------------------------------------------------------------------
# Ending a turn


def week_ready(
    workspace: Workspace, pushes: PinterestPushes, week_id: date, *, now: datetime
) -> AgentAnswer:
    """Ends the build. A week the timeout already marked ready stays as it is: a late
    ``week ready`` is accepted and does nothing more."""
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        building = week.status == "building"
        if building:
            store.put_week(
                week.model_copy(update={"status": "ready", "ready_at": now, "turn": None})
            )
    if building:
        count = _placed(store, week)
        noun = "pin is" if count == 1 else "pins are"
        pushes.send(workspace, "Pinterest", f"Next week's {count} {noun} ready", now=now)
    return _answer(store, week_id)


def end_timed_out_builds(workspace: Workspace, pushes: PinterestPushes, *, now: datetime) -> None:
    """A build turn past its deadline marks its week ready as it stands (technical design,
    *Timeout*)."""
    store = PinterestStore(workspace)
    for week in store.weeks():
        if not _build_overdue(week, now):
            continue
        with WEEK_LOCK:
            update = {"status": "ready", "ready_at": now, "timed_out": True, "turn": None}
            store.put_week(week.model_copy(update=update))
        pushes.send(workspace, "Pinterest", _partly_ready(_placed(store, week), week), now=now)


def _build_overdue(week: PinWeek, now: datetime) -> bool:
    turn = week.turn
    if week.status != "building" or turn is None or turn.kind != "build":
        return False
    return turn.deadline is not None and now >= turn.deadline


def _partly_ready(count: int, week: PinWeek) -> str:
    """ "5 of 7 pins ready, 2 days to fill"; slots, not days, when a day has two."""
    slots = len(week.slots)
    empty = slots - count
    noun = "day" if len({slot.date() for slot in week.slots}) == slots else "slot"
    return f"{count} of {slots} pins ready, {empty} {noun}{'' if empty == 1 else 's'} to fill"


POSTING_TURNS: Final[frozenset[TurnKind]] = frozenset({"post", "verify"})
_FAILED_TITLES: Final[dict[TurnKind, str]] = {
    "build": "Next week's Pinterest pins need you",
    "remake": "A Pinterest remake needs you",
    "post": "Pinterest posting needs you",
    "verify": "Pinterest posting needs you",
    "readback": "Pinterest stats need you",
}


def turn_failed(  # noqa: PLR0913 -- the week, the pin and the reason
    workspace: Workspace,
    pushes: PinterestPushes,
    week_id: date,
    reason: str,
    *,
    now: datetime,
    pin_id: str | None = None,
) -> AgentAnswer:
    """The agent couldn't finish its turn (Chrome signed out, a Pages push refused): the seller
    hears why. A failed post or verify turn shows on the week, and ``pinterest_turns`` tries it
    again; a build left unfinished still ends at its timeout. With ``pin_id`` it is that pin's
    remake that failed: the pin keeps its image and stops showing "Remaking…"."""
    store = PinterestStore(workspace)
    words = reason.strip()
    if not words:
        return _answer(store, week_id, errors=[FieldError(field="reason", message="say why")])
    if pin_id is not None:
        return _remake_failed(workspace, pushes, week_id, pin_id, words, now=now)
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        kind = _ending(week)
        if kind in POSTING_TURNS:
            store.put_week(failed_turn(week, words, now))
        if kind == "readback" and week.readback is not None:
            # Not tried again: next Monday's read-back covers the same pins.
            failed = week.readback.model_copy(update={"error": words})
            store.put_week(week.model_copy(update={"readback": failed}))
    pushes.send(workspace, _FAILED_TITLES[kind], words, now=now)
    return _answer(store, week_id)


def _ending(week: PinWeek) -> TurnKind:
    """The turn a ``turn failed`` ends: the one in flight, else a waiting read-back, which
    runs beside posting rather than as the week's turn, else the build."""
    if week.turn is not None:
        return week.turn.kind
    if week.readback is not None and week.readback.waiting:
        return "readback"
    return "build"


def _remake_failed(  # noqa: PLR0913 -- the week, the pin and the reason
    workspace: Workspace,
    pushes: PinterestPushes,
    week_id: date,
    pin_id: str,
    reason: str,
    *,
    now: datetime,
) -> AgentAnswer:
    store = PinterestStore(workspace)
    with WEEK_LOCK:
        pin = store.pin(pin_id)
        if pin is None or pin.week_id != week_id:
            refusal = FieldError(field="pin", message=f"week {week_id} has no pin {pin_id}")
            return _answer(store, week_id, errors=[refusal])
        store.put_pin(pin.model_copy(update={"remaking": None}))
    pushes.send(workspace, _FAILED_TITLES["remake"], reason, now=now, path=pin_path(pin_id))
    return _answer(store, week_id, pin_id=pin_id)


def pin_path(pin_id: str) -> str:
    """The pin's page: a push about one pin opens it."""
    return f"/pinterest/pin/{pin_id}"


def sending_upload(week: PinWeek) -> Upload | None:
    """The upload a post turn in flight sent: the last, until the agent says it uploaded it."""
    last = week.uploads[-1] if week.uploads else None
    return last if last is not None and last.uploaded_at is None else None


def failed_turn(week: PinWeek, reason: str, now: datetime) -> PinWeek:
    """The week after a failed post or verify turn: no turn, the reason on the page, and a post
    turn's upload forgotten, as it never reached Pinterest."""
    uploads = week.uploads
    if week.turn is not None and week.turn.kind == "post" and sending_upload(week) is not None:
        uploads = uploads[:-1]
    needs_you = NeedsYou(reason=reason, at=now)
    return week.model_copy(update={"turn": None, "uploads": uploads, "needs_you": needs_you})


def _placed(store: PinterestStore, week: PinWeek) -> int:
    return sum(p.slot_at is not None and p.status != "removed" for p in store.pins(week.id))
