"""What the design agent may do to an order, behind ``etsy-listings design …`` and
``/api/design-runs/{run}/…`` (technical design, *What the agent can call*;
ADR-0065, P7).

The agent reads the order folder directly but writes only through these, so the
server stays the only writer. Nothing here changes status, sends a message or
touches Printify: a run's end moves the order, through the transition table, as does
a run's first version on an order waiting on its first proof. A run takes writes while
it runs, after it stopped to ask (the seller answers in the thread and the agent
carries on there), and while it is an open seller session. Each saved version
and log line is also an ``app`` event with ``run`` and ``step``, so the order's
SSE stream shows the run's progress while it works; its ``agent_run`` event
sums them up at the end.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Final

from pydantic import BaseModel, JsonValue

from etsy_listings.core.application.orders import (
    design_runs,
    design_sessions,
    samples,
    seller_actions,
)
from etsy_listings.core.application.orders.design_runs import TurnEnd
from etsy_listings.core.application.orders.fulfilment import (
    recheck_supplied,
    save_supplied_print_file,
    supply_print_file,
)
from etsy_listings.core.application.orders.run_budgets import run_budget
from etsy_listings.core.application.orders.samples import ContextSample
from etsy_listings.core.application.receipts import readings
from etsy_listings.core.application.style_references import style_reference_file
from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.imaging.checks import design_problems, print_file_problems
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import AppNote, Classification, RunProgress
from etsy_listings.core.orders.model import CustomPart, Version, new_event
from etsy_listings.core.orders.runs import (
    BRIEF_FILE,
    BUDGET_FILE,
    LEDGER_FILE,
    RunJob,
    RunLogLine,
    RunRecord,
    RunState,
    is_samples_run,
    listing_of,
    load_run,
    receipt_of,
    run_dir,
    save_run,
    update_run,
)
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_TAKING: Final[frozenset[RunState]] = frozenset({"running", "asking", "interactive"})
RESUMED: Final = "The design run resumed in its T3 thread."


class RunNotRunningError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(
            f"design run {record.id} is {record.state}: a run takes writes only while it runs, "
            "after it stopped to ask, or while it is an open seller session; for the seller's "
            "own changes, open one with `etsy-listings design session`"
        )


class SessionClosedError(ConflictError):
    """A seller session takes nothing once it has closed."""

    def __init__(self, record: RunRecord, why: str) -> None:
        super().__init__(
            f"seller session {record.id} is closed ({why}); open a new one with "
            "`etsy-listings design session` if the seller wants more changes"
        )


class ModelNotAllowedError(RefusedError):
    def __init__(self, model: str, allowed: list[str]) -> None:
        super().__init__(
            f"{model} isn't a model this listing allows; it allows {', '.join(allowed) or 'none'}"
        )


class VersionCapError(ConflictError):
    def __init__(self, record: RunRecord, cap: int) -> None:
        versions = "version" if cap == 1 else "versions"
        super().__init__(f"design run {record.id} has added {cap} {versions}, its budget's cap")


class SampleNotNamedError(RefusedError):
    def __init__(self, run: str, *, samples_run: bool) -> None:
        super().__init__(
            f"design run {run} makes samples' proofs: name the sample with --sample"
            if samples_run
            else f"design run {run} is an order's run, so its versions name no sample"
        )


class NotADesignRunError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(f"design run {record.id} is a {record.job} run: it makes no designs")


class NotAPhotoCheckError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(f"design run {record.id} is a {record.job} run, not a photo check")


class DesignSettledError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(
            f"order {record.order_receipt}'s design is settled, so run {record.id} adds no "
            "versions; for a failed print file, supply one with `etsy-listings design print-file`"
        )


class NotWaitingForPhotoError(ConflictError):
    def __init__(self, record: RunRecord, order: CustomPart) -> None:
        super().__init__(
            f"order {order.receipt} is {order.status}, not waiting for a photo: seller session "
            f"{record.id} saves a photo check only for an order that needs a photo"
        )


PHOTO_ACCEPTED: Final = "The seller accepted the buyer's photo in a seller session."


class NoVersionToPrintError(ConflictError):
    def __init__(self, run: str) -> None:
        super().__init__(f"design run {run}: the order has no version for a print file to print")


class BlankLogLineError(RefusedError):
    def __init__(self) -> None:
        super().__init__("a log line needs some text")


class EmptyPhotoCheckError(RefusedError):
    def __init__(self) -> None:
        super().__init__("send the crop, the problem with the photo, or both")


@dataclass(frozen=True)
class AgentVersion:
    """What the agent says of a design it adds."""

    model: str
    verdict: str
    warning: str | None = None


class ContextRun(BaseModel):
    """The run as ``design context`` shows it (named apart from the backup's ``RunRecord`` in
    the OpenAPI contract)."""

    id: str
    job: RunJob
    state: RunState
    notes: str
    versions: list[str]
    log: list[RunLogLine]


class ContextBuyerMessage(BaseModel):
    """What the buyer said: the note they left at checkout, then their Etsy messages."""

    id: str
    """The message id ``design reclassify`` names the message by."""
    text: str
    at: datetime
    at_checkout: bool


class RunContext(BaseModel):
    """``design context``: what the run works from. Paths are absolute, for the agent to read.
    A ``samples`` run has no order: it works on the listing's ``samples`` instead."""

    run: ContextRun
    order: CustomPart | None
    buyer_messages: list[ContextBuyerMessage] = []
    samples: list[ContextSample] = []
    custom: CustomListing | None
    brief: str
    allowed_models: list[str]
    budget: dict[str, JsonValue]
    paths: dict[str, str]


class DesignCheck(BaseModel):
    problems: list[str]
    """The checks the image fails, as sentences the seller reads; empty when it passes."""


class PrintFileSaved(BaseModel):
    path: str
    problems: list[str]


class PhotoCheckSaved(BaseModel):
    crop: str | None
    problem: str | None
    """The sentence the photo request will quote; the run ends the check on it."""


def context(workspace: Workspace, run: str, *, at: datetime | None = None) -> RunContext:
    """Also records when the agent read it: a sample saved after that refuses the run's
    proof."""
    read = {"context_read_at": at or datetime.now(UTC)}
    update_run(workspace, run, lambda r: r.model_copy(update=read))
    if is_samples_run(run):
        return _samples_context(workspace, run)
    store = OrderStore(workspace)
    record = load_run(workspace, run)
    order = store.require_custom(record.order_receipt)
    folder = run_dir(workspace, record)
    budget = _shown_budget(workspace, record, _budget(store, record, order))
    try:
        custom = workspace.load_listing(order.listing).custom
    except (OSError, ValueError):
        custom = None
    order_dir = workspace.order_dir(order.receipt)
    paths = {
        "order": order_dir,
        "photo": order_dir / layout.ORDER_PHOTO_DIR,
        "versions": order_dir / layout.ORDER_VERSIONS_DIR,
        "run": folder,
        "ledger": folder / LEDGER_FILE,
    }
    context = _run_context(workspace, record, custom, budget, paths, order=order)
    said = _buyer_messages(workspace, order.receipt)
    return context.model_copy(update={"buyer_messages": said})


def _buyer_messages(workspace: Workspace, receipt: int) -> list[ContextBuyerMessage]:
    said = [
        ContextBuyerMessage(id=m.message_id, text=m.text, at=m.at, at_checkout=m.at_checkout)
        for m in ConversationStore(workspace).load(receipt).buyer_messages()
    ]
    return sorted(said, key=lambda m: (not m.at_checkout, m.at))


def _samples_context(workspace: Workspace, run: str) -> RunContext:
    record = load_run(workspace, run)
    listing = listing_of(run)
    custom = samples.custom_of(workspace, listing)
    budget = _shown_budget(workspace, record, _samples_budget(record))
    paths = samples.context_paths(workspace, record)
    found = samples.context_samples(workspace, listing, custom)
    return _run_context(workspace, record, custom, budget, paths, listed=found)


def _run_context(  # noqa: PLR0913 -- what the context gathers
    workspace: Workspace,
    record: RunRecord,
    custom: CustomListing | None,
    budget: dict[str, JsonValue],
    paths: dict[str, Path],
    *,
    order: CustomPart | None = None,
    listed: list[ContextSample] | None = None,
) -> RunContext:
    listing = record.listing or (order.listing if order else None)
    reference = style_reference_file(workspace, listing, custom) if listing else None
    if reference is not None:
        paths["style_reference"] = reference
    return RunContext(
        run=ContextRun.model_validate(record.model_dump(include=set(ContextRun.model_fields))),
        order=order,
        samples=listed or [],
        custom=custom,
        brief=read_bytes_retrying(paths["run"] / BRIEF_FILE).decode("utf-8"),
        allowed_models=_allowed(budget),
        budget=budget,
        paths={name: str(path) for name, path in paths.items()},
    )


def check(workspace: Workspace, run: str, image: bytes) -> DesignCheck:
    load_run(workspace, run)
    return DesignCheck(problems=design_problems(image))


def add_version(  # noqa: PLR0913 -- the version, and the sample a samples run names
    workspace: Workspace,
    run: str,
    image: bytes,
    said: AgentVersion,
    *,
    sample: str | None = None,
    at: datetime | None = None,
) -> Version:
    """Save a design to ``versions/<id>.png`` with its ``<id>.json`` and add it to the order,
    or, for a samples run, to the sample it names. The app re-runs the checks and keeps any
    failure in the version's warning."""
    at = at or datetime.now(UTC)
    problems = design_problems(image)
    if is_samples_run(run):
        return _add_proof(workspace, run, image, said, sample=sample, problems=problems, at=at)
    if sample is not None:
        raise SampleNotNamedError(run, samples_run=False)
    store = OrderStore(workspace)
    receipt = receipt_of(run)
    with store.lock(receipt):
        record = _designing(store, run, at)
        order = store.require_custom(receipt)
        if transitions.design_settled(order):
            raise DesignSettledError(record)
        warning = _within_budget(record, _budget(store, record, order), said, problems)
        version = Version(
            id=f"v{len(order.versions) + 1}",
            model=said.model,
            made_at=at,
            verdict=said.verdict,
            warning=warning,
        )
        folder = workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{version.id}.png").write_bytes(image)
        write_json_atomic(
            folder / f"{version.id}.json", {**version.model_dump(mode="json"), "run": run}
        )
        store.update_custom(
            receipt, lambda o: o.model_copy(update={"versions": [*o.versions, version]})
        )
        save_run(workspace, record.model_copy(update={"versions": [*record.versions, version.id]}))
        step = f"Saved version {version.id} with {version.model}."
        store.append(receipt, new_event(RunProgress(run=run, step=step, version=version.id), at))
        if record.job == "session" and order.status == "needs_photo":
            # A design the seller had made on the buyer's photo overrides the photo check.
            store.append(receipt, new_event(AppNote(run=run, note=PHOTO_ACCEPTED), at))
            order = transitions.photo_accepted(store, receipt, at=at)
            transitions.run_finished(store, receipt, at=at, current=version.id)
        elif not record.versions and order.status == "generating":
            # The run's first version is the proof the order waits on: Proof ready now, as a
            # generate run's end did; the run carries on.
            transitions.run_finished(store, receipt, at=at, current=version.id)
        return version


def _within_budget(
    record: RunRecord,
    budget: dict[str, JsonValue],
    said: AgentVersion,
    problems: list[str],
) -> str | None:
    """Refuse a model the run may not use or a version past its cap; answer the version's
    warning, the agent's own with the checks it fails."""
    allowed = _allowed(budget)
    if said.model not in allowed:
        raise ModelNotAllowedError(said.model, allowed)
    cap = record.caps.max_versions if record.caps else budget.get("max_versions")
    if isinstance(cap, int) and len(record.versions) >= cap:
        raise VersionCapError(record, cap)
    return " ".join(p for p in [(said.warning or "").strip(), *problems] if p) or None


def _add_proof(  # noqa: PLR0913 -- the proof and what checked it
    workspace: Workspace,
    run: str,
    image: bytes,
    said: AgentVersion,
    *,
    sample: str | None,
    problems: list[str],
    at: datetime,
) -> Version:
    if sample is None:
        raise SampleNotNamedError(run, samples_run=True)
    with samples.lock(workspace, listing_of(run)):
        record = _taking_samples(workspace, run, at)
        warning = _within_budget(record, _samples_budget(record), said, problems)
        return samples.add_proof(
            workspace,
            record,
            sample,
            image,
            model=said.model,
            verdict=said.verdict,
            warning=warning,
            at=at,
        )


def _taking_samples(workspace: Workspace, run: str, at: datetime) -> RunRecord:
    """The samples run, when it takes writes; under the listing's lock."""
    record = load_run(workspace, run)
    if record.state not in _TAKING:
        raise RunNotRunningError(record)
    if record.state == "interactive":
        _check_session(workspace, record, None, at)
    return _written(workspace, record, at)


def _samples_budget(record: RunRecord) -> dict[str, JsonValue]:
    """The caps the server holds in ``run.json``: the ``budget.json`` beside it is the skill's
    copy, which the agent can write."""
    return _caps_budget(record) or {}


def log(workspace: Workspace, run: str, text: str, *, at: datetime | None = None) -> RunLogLine:
    """A line on the run's timeline step; the run's ``agent_run`` event carries them."""
    at = at or datetime.now(UTC)
    if not text.strip():
        raise BlankLogLineError
    if is_samples_run(run):
        with samples.lock(workspace, listing_of(run)):
            line = RunLogLine(at=at, text=text.strip())
            samples.add_log_line(workspace, _taking_samples(workspace, run, at), line)
            return line
    store = OrderStore(workspace)
    with store.lock(receipt_of(run)):
        record = _taking(store, run, at)
        line = RunLogLine(at=at, text=text.strip())
        save_run(workspace, record.model_copy(update={"log": [*record.log, line]}))
        store.append(record.order_receipt, new_event(RunProgress(run=run, step=line.text), at))
        return line


def print_file(
    workspace: Workspace, run: str, image: bytes, *, at: datetime | None = None
) -> PrintFileSaved:
    """The override: a hand-made print file, which fulfilment uses instead of upscaling and
    cutting out the version it was made for once that version is approved. A generate or edit
    run makes it for the order's newest version; a ``print-file`` session (**Fix with an
    agent**) for the approved one, and its checks run at once."""
    at = at or datetime.now(UTC)
    problems = print_file_problems(image)
    store = OrderStore(workspace)
    receipt = receipt_of(run)
    with store.lock(receipt):
        record = _supplying(store, run, at)
        order = store.require_custom(receipt)
        if record.job == "session" and transitions.blocked_on(order) == "print_file":
            supply_print_file(workspace, receipt, image, at=at)
            path = (
                workspace.order_dir(receipt)
                / layout.ORDER_PRINT_DIR
                / layout.ORDER_SUPPLIED_PRINT_FILE
            )
            return PrintFileSaved(path=str(path), problems=problems)
        version = _printed_version(record, order)
        path = save_supplied_print_file(workspace, receipt, image, version)
        note = f"The design agent supplied the print file for {version}."
        store.append(receipt, new_event(AppNote(run=run, note=note, problems=[*problems]), at))
        if record.job == "print-file":
            recheck_supplied(workspace, receipt, at=at)
        return PrintFileSaved(path=str(path), problems=problems)


def _printed_version(record: RunRecord, order: CustomPart) -> str:
    if record.job == "print-file" and order.current_version is not None:
        return order.current_version
    if not order.versions:
        raise NoVersionToPrintError(record.id)
    return order.versions[-1].id


def photo_crop(
    workspace: Workspace,
    run: str,
    image: bytes | None,
    problem: str | None,
    *,
    at: datetime | None = None,
) -> PhotoCheckSaved:
    """The photo check's crop to the subject, or the sentence it fails on, or both. A photo
    check's end applies them through ``transitions.photo_checked``, and this changes no status.
    A seller session has no end: on an order that needs a photo, its crop alone accepts the
    photo and queues the generate run, and its problem rewrites what the photo request quotes."""
    at = at or datetime.now(UTC)
    problem = (problem or "").strip() or None
    if image is None and problem is None:
        raise EmptyPhotoCheckError
    store = OrderStore(workspace)
    receipt = receipt_of(run)
    with store.lock(receipt):
        record = _taking(store, run, at)
        if record.job == "session":
            return _session_photo_check(store, record, image, problem, at)
        if record.job != "photo-check":
            raise NotAPhotoCheckError(record)
        crop = _save_crop(workspace, receipt, image)
        saved = {"photo_problem": problem, "crop_saved": record.crop_saved or crop is not None}
        save_run(workspace, record.model_copy(update=saved))
        return PhotoCheckSaved(crop=None if crop is None else str(crop), problem=problem)


def _save_crop(workspace: Workspace, receipt: int, image: bytes | None) -> Path | None:
    if image is None:
        return None
    design_problems(image)  # refuses what isn't an image
    crop = workspace.order_dir(receipt) / layout.ORDER_PHOTO_DIR / layout.ORDER_CROP_FILE
    _write(crop, image)
    return crop


def _session_photo_check(
    store: OrderStore,
    record: RunRecord,
    image: bytes | None,
    problem: str | None,
    at: datetime,
) -> PhotoCheckSaved:
    order = store.require_custom(record.order_receipt)
    if order.status != "needs_photo":
        raise NotWaitingForPhotoError(record, order)
    crop = _save_crop(store.workspace, order.receipt, image)
    if problem is not None:
        store.update_custom(
            order.receipt, lambda o: o.model_copy(update={"photo_problem": problem})
        )
    else:
        store.append(order.receipt, new_event(AppNote(run=record.id, note=PHOTO_ACCEPTED), at))
        design_runs.request_run(
            store.workspace, order.receipt, job="generate", notes=PHOTO_ACCEPTED, at=at
        )
    return PhotoCheckSaved(crop=None if crop is None else str(crop), problem=problem)


def _taking(store: OrderStore, run: str, at: datetime) -> RunRecord:
    """The run, when it takes writes; under the order's lock. A run that stopped to ask is
    recorded as resumed the first time it writes."""
    record = load_run(store.workspace, run)
    if record.state not in _TAKING and record.job == "session":
        raise SessionClosedError(record, record.summary or record.state)
    if record.state not in _TAKING:
        raise RunNotRunningError(record)
    order = store.require_custom(record.order_receipt)
    if record.state == "interactive":
        _check_session(store.workspace, record, order, at)
    if record.state == "asking" and record.resumed_at is None:
        record = record.model_copy(update={"resumed_at": at})
        store.append(record.order_receipt, new_event(AppNote(run=run, note=RESUMED), at))
    return _written(store.workspace, record, at)


def _check_session(
    workspace: Workspace, record: RunRecord, order: CustomPart | None, at: datetime
) -> None:
    """A seller session takes writes until it closes, and within its spend cap."""
    why = design_sessions.closed_why(record, order, at)
    if why is not None:
        raise SessionClosedError(record, why)
    design_sessions.require_budget(workspace, record)


def _written(workspace: Workspace, record: RunRecord, at: datetime) -> RunRecord:
    written = record.model_copy(update={"written_at": at})
    save_run(workspace, written)
    return written


def finish(workspace: Workspace, run: str, said: TurnEnd, *, at: datetime | None = None) -> None:
    """``design finish``: the agent ends the app's turn (technical design, *Threads and
    turns*)."""
    design_runs.finish_turn(workspace, run, said, at=at or datetime.now(UTC))


class NotASessionError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(
            f"run {record.id} is a {record.job} run: only a seller session takes the seller's "
            "own actions; open one with `etsy-listings design session`"
        )


def request_generate(
    workspace: Workspace, run: str, notes: str, *, at: datetime | None = None
) -> RunRecord:
    """``design generate``: from a seller session, queue a generate run as the order page's
    *Generate anyway* does, such as when the seller overrides a failed photo check. The
    transition table decides whether the order can take it."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    with store.lock(receipt_of(run)):
        record = _session(store, run, at)
        return design_runs.request_run(
            workspace, record.order_receipt, job="generate", notes=notes.strip(), at=at
        )


def request_edit(
    workspace: Workspace, run: str, notes: str, *, at: datetime | None = None
) -> RunRecord:
    """``design edit``: from a seller session, queue an edit run on the current version, as
    the order page's design editor does; on an extra revision request with no notes, it is
    **Make it anyway**, on the change notes the buyer's request was read with."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    with store.lock(receipt_of(run)):
        record = _session(store, run, at)
        receipt = record.order_receipt
        notes = notes.strip()
        if not notes and store.require_custom(receipt).status == "extra_revision_requested":
            return seller_actions.make_extra_revision(store, receipt, at=at)
        return design_runs.request_run(workspace, receipt, job="edit", notes=notes, at=at)


def pick_version(
    workspace: Workspace, run: str, version: str, *, at: datetime | None = None
) -> CustomPart:
    """``design pick``: from a seller session, the version the order page shows and the next
    proof sends, as the version strip picks it (only while a proof is being chosen)."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    with store.lock(receipt_of(run)):
        record = _session(store, run, at)
        return transitions.version_picked(store, record.order_receipt, version=version, at=at)


def reclassify(
    workspace: Workspace,
    run: str,
    message: str,
    classification: Classification,
    *,
    at: datetime | None = None,
) -> CustomPart:
    """``design reclassify``: from a seller session, the order page's *Not right?* on a buyer
    message (named by its message id) the agent misread; the transition runs again."""
    at = at or datetime.now(UTC)
    store = OrderStore(workspace)
    with store.lock(receipt_of(run)):
        record = _session(store, run, at)
    receipt = record.order_receipt
    readings.read_as_seller(workspace, receipt, "custom", classification, message=message, at=at)
    return store.require_custom(receipt)


def _session(store: OrderStore, run: str, at: datetime) -> RunRecord:
    """The run, when it is an open seller session; under the order's lock."""
    record = _taking(store, run, at)
    if record.job != "session":
        raise NotASessionError(record)
    return record


def open_session(workspace: Workspace, owner: str, *, at: datetime | None = None) -> RunRecord:
    """``design session <receipt|listing>``: the run the seller's changes in the thread go
    through."""
    return design_sessions.open_session(workspace, owner, at=at or datetime.now(UTC))


def _supplying(store: OrderStore, run: str, at: datetime) -> RunRecord:
    record = _taking(store, run, at)
    if record.job not in {*_DESIGNING, "print-file"}:
        raise NotADesignRunError(record)
    return record


_DESIGNING: Final[frozenset[RunJob]] = frozenset({"generate", "edit", "session"})
"""The jobs that make designs. A photo check reads the buyer's photo, and a classify run left
from before reading turns (ADR-0070) is never sent; neither adds a version or a print file."""


def _designing(store: OrderStore, run: str, at: datetime) -> RunRecord:
    record = _taking(store, run, at)
    if record.job not in _DESIGNING:
        raise NotADesignRunError(record)
    return record


def _budget(store: OrderStore, record: RunRecord, order: CustomPart) -> dict[str, JsonValue]:
    """The caps the run was queued with, from ``run.json``; a run saved without them gets
    today's. Never ``budget.json``, which the agent can write."""
    return _caps_budget(record) or run_budget(store.workspace, order)


def _shown_budget(
    workspace: Workspace, record: RunRecord, caps: dict[str, JsonValue]
) -> dict[str, JsonValue]:
    """What ``design context`` shows: the ``budget.json`` the skill's helpers read (prices,
    providers), with the caps the server enforces over it."""
    try:
        saved = json.loads(read_bytes_retrying(run_dir(workspace, record) / BUDGET_FILE))
    except (OSError, ValueError):
        saved = {}
    return {**(saved if isinstance(saved, dict) else {}), **caps}


def _caps_budget(record: RunRecord) -> dict[str, JsonValue] | None:
    if record.caps is None:
        return None
    caps: dict[str, JsonValue] = record.caps.model_dump(mode="json")
    return caps


def _allowed(budget: dict[str, JsonValue]) -> list[str]:
    models = budget.get("allowed_models")
    return [m for m in models if isinstance(m, str)] if isinstance(models, list) else []


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
