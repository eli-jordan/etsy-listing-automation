"""AI remakes (technical design, *Review* ``remake``; interactions, *Pin details*): the seller
picks AI model shot or AI flat lay in Change image, edits the prompt, and the app sends a
``remake`` turn into the week's thread naming the pin, the pattern and the prompt. The agent
makes the scene in Kittl and answers with ``pin replace``, or with ``turn failed --pin``.

The turn doesn't take the week's current turn: several remakes queue as several turns behind
whatever runs (``t3 thread send`` queues), and a build or post turn isn't held up by one. The
pin carries its remake until the agent answers, or until ``agent.timeout_minutes`` pass."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Final

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.pinterest.review import EDITABLE, PinRefusedError
from etsy_listings.core.application.pinterest.weeks import (
    NO_SCENES,
    SKILL,
    WEEK_LOCK,
    PinMissingError,
    PinterestPushes,
    design_ref,
    existing_week,
    host_words,
    pin_path,
    run_folder,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.pinterest.model import (
    Pin,
    PinWeek,
    Remaking,
    ScenePattern,
    SceneSource,
    moved,
)
from etsy_listings.core.pinterest.scenes import scene_budget
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

_PATTERN_WORDS: Final[dict[ScenePattern, str]] = {"model": "model shot", "flatlay": "flat lay"}
_FAILED: Final = "A Pinterest remake needs you"
_LATE: Final = "The new AI scene didn't arrive in time. The pin keeps its image."


class ScenePrompt(BaseModel):
    """Edit prompt's fields (interactions, *Pin details*); the print is placed by Kittl from the
    listing's print file, so it isn't one of them."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    setting: str = ""
    person: str = ""
    """A model shot's only."""
    props: str = ""
    mood: str = ""


class RemakeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    pattern: ScenePattern
    prompt: ScenePrompt | None = None
    """Left out, the agent starts from the pin's last prompt, or writes one."""


def prompt_text(prompt: ScenePrompt, pattern: ScenePattern) -> str:
    """The prompt as the labelled lines the skill writes too, so Edit prompt reads them back."""
    fields = {"Setting": prompt.setting, "Person": prompt.person, "Props": prompt.props}
    fields["Mood"] = prompt.mood
    if pattern == "flatlay":
        del fields["Person"]
    return "\n".join(f"{label}: {text.strip()}" for label, text in fields.items() if text.strip())


def remake(
    workspace: Workspace, t3: T3Client, pin_id: str, request: RemakeRequest, *, now: datetime
) -> Pin:
    """Sends the pin's remake turn; the pin waits for review again with "Remaking…"."""
    store = PinterestStore(workspace)
    settings = read_pinterest(workspace).model
    with WEEK_LOCK:
        pin = _remakeable(store.pin(pin_id), pin_id)
        week = existing_week(store, pin.week_id)
        if week.thread_id is None:
            raise PinRefusedError("the week's agent thread hasn't started: wait for the build")
        budget = scene_budget(workspace, settings.scenes.monthly_budget, now=now)
        if budget.left <= 0:
            raise PinRefusedError(f"{NO_SCENES}. They renew on {budget.resets_on:%b} 1.")
        prompt = _prompt(pin, request)
        brief = _brief(workspace, week, pin, request.pattern, prompt)
        deadline = now + timedelta(minutes=settings.agent.timeout_minutes)
        waiting = pin if pin.status == "pending" else moved(pin, "pending")
        remaking = Remaking(pattern=request.pattern, prompt=prompt, sent_at=now, deadline=deadline)
        # Recorded before the send, so a second remake meanwhile sees this one's scene held.
        store.put_pin(waiting.model_copy(update={"remaking": remaking}))
    sent = t3.send(week.thread_id, brief + host_words())
    if sent.outcome != "started":
        with WEEK_LOCK:
            store.put_pin(pin)
        raise PinRefusedError(f"T3 Code didn't take the remake: {sent.error or 'no answer'}")
    found = store.pin(pin_id)
    assert found is not None
    return found


def _remakeable(pin: Pin | None, pin_id: str) -> Pin:
    if pin is None:
        raise PinMissingError(pin_id)
    if pin.status not in EDITABLE:
        raise PinRefusedError(f"pin {pin_id} is {pin.status}: it can't change now")
    if pin.remaking is not None:
        raise PinRefusedError(f"pin {pin_id} is already being remade")
    return pin


def _prompt(pin: Pin, request: RemakeRequest) -> str:
    if request.prompt is not None:
        return prompt_text(request.prompt, request.pattern)
    return pin.source.prompt if isinstance(pin.source, SceneSource) else ""


def _brief(
    workspace: Workspace, week: PinWeek, pin: Pin, pattern: ScenePattern, prompt: str
) -> str:
    """Short, like the other turns' briefs: the skill's remake section says how."""
    day = week.id.isoformat()
    design = design_ref(workspace, pin.listing_name, workspace.load_listing(pin.listing_name))
    reference = (
        f"Print (Kittl's reference image): {(workspace.root / design).as_posix()}\n"
        if design is not None
        else "Print: none on disk; use the listing's first mockup as the reference image.\n"
    )
    asked = f"Prompt:\n{prompt}\n" if prompt else "Prompt: none given; write one.\n"
    new_board = " --new-board" if pin.new_board else ""
    return (
        f"Use the {SKILL} skill.\n"
        "Turn: remake\n"
        f"Week: {day}\n"
        f"Run folder: {run_folder(workspace, week.id)}\n"
        f"Pin: {pin.id}\n"
        f"Listing: {pin.listing_name}\n"
        f"Pattern: {pattern} (AI {_PATTERN_WORDS[pattern]})\n"
        f"{reference}{asked}"
        f"Title: {pin.title}\nDescription: {pin.description}\nBoard: {pin.board}\n"
        f"End this turn with `etsy-listings pinterest pin replace {pin.id} --pattern {pattern} "
        '--image FILE --prompt "..." --title "..." --description "..." '
        f'--board "..."{new_board}` (keep the title, description and board unless the scene '
        f"needs other words), or with `etsy-listings pinterest turn failed --week {day} "
        f'--pin {pin.id} --reason "..."` if you can\'t.\n'
    )


def end_overdue_remakes(workspace: Workspace, pushes: PinterestPushes, *, now: datetime) -> None:
    """A remake whose scene didn't come in time ends; the pin keeps its image and the seller
    hears so (as the build's timeout does)."""
    store = PinterestStore(workspace)
    for waiting in store.remaking():
        assert waiting.remaking is not None
        deadline = waiting.remaking.deadline
        if deadline is None or now < deadline:
            continue
        with WEEK_LOCK:
            current = store.pin(waiting.id)
            if current is None or current.remaking != waiting.remaking:
                continue
            store.put_pin(current.model_copy(update={"remaking": None}))
        pushes.send(workspace, _FAILED, _LATE, now=now, path=pin_path(waiting.id))
