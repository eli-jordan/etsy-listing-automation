"""A custom listing's samples: pretend orders the seller checks the setup on before deploying
(interactions, *Samples*; plan PR 19), and the ``samples`` design runs that make their proofs
(technical design, *Jobs*).

Each sample is ``listings/<name>/samples/<id>/``: ``sample.json`` with the answers keyed by
question id (a photo answer names its file in the folder) and the proofs of the latest run
that made any, under ``proofs/``. A run is ``samples/runs/<run_id>/`` with the ``run.json``,
``brief.txt`` and ``budget.json`` an order's run has, so the design-run queue starts it like
any other. Everything here is written under the listing's lock.
"""

from __future__ import annotations

import shutil
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Final, Literal

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError

from etsy_listings.core.config.custom_listing import (
    PROOF_MODEL_COSTS,
    CustomListing,
    CustomQuestion,
)
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.orders.model import Version
from etsy_listings.core.orders.runs import (
    BRIEF_FILE,
    BUDGET_FILE,
    LEDGER_FILE,
    RUN_FILE,
    RunLogLine,
    RunMissingError,
    RunState,
)
from etsy_listings.core.workspace import layout, locks
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

RUN_PREFIX: Final = "samples-"
PROOFS_DIR: Final = "proofs"
RUNS_DIR: Final = "runs"
_PHOTO_SUFFIXES: Final = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}
_IN_HAND: Final[frozenset[RunState]] = frozenset({"queued", "running"})
"""A run in one of these holds Generate back. One that stopped to ask doesn't: nothing ends it
but the seller, who answers in its T3 thread."""


class Sample(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    label: str
    answers: dict[str, str] = {}
    """Question id → answer; a photo answer is its file's name in the sample's folder."""
    proofs: list[Version] = []
    """The latest run's proofs, ``proofs/<id>.png``; empty until a run makes them (Not run)."""
    run: str | None = None
    """The run that made ``proofs``."""
    saved_at: datetime


class SampleRun(BaseModel):
    """A ``samples`` design run: what an order's ``RunRecord`` holds, for a listing."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    """``samples-<listing>-<n>``, so a run id names its listing."""
    listing: str
    job: Literal["samples"] = "samples"
    notes: str = ""
    state: RunState = "queued"
    queued_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    thread_id: str | None = None
    link: str | None = None
    versions: list[str] = []
    """``<sample>/<proof>`` for each proof ``add-version`` saved; the version cap counts them."""
    log: list[RunLogLine] = []
    summary: str | None = None
    spend: float | None = None
    error: str | None = None


class ContextSample(BaseModel):
    """A sample as ``design context`` shows it: a photo answer is the file's absolute path."""

    id: str
    label: str
    answers: dict[str, str]


class NotACustomListingError(ConflictError):
    def __init__(self, listing: str) -> None:
        super().__init__(f"{listing} isn't a custom listing, so it has no samples")


class SampleMissingError(MissingError):
    def __init__(self, listing: str, sample: str) -> None:
        super().__init__(f"{listing} has no sample {sample!r}")


class SampleRefusedError(RefusedError): ...


class SampleEditedError(ConflictError):
    """The run read the sample's old inputs: a proof of them would show under the new ones."""

    def __init__(self, record: SampleRun, sample: Sample) -> None:
        super().__init__(
            f"sample {sample.id} was saved again after samples run {record.id} started, so a "
            "proof from this run would show its old inputs; it shows Not run until the next "
            "Generate"
        )


class NoSamplesError(ConflictError):
    def __init__(self) -> None:
        super().__init__("add a sample first: Generate makes proofs for the listing's samples")


class SamplesRunInHandError(ConflictError):
    def __init__(self, run: SampleRun) -> None:
        super().__init__(f"samples run {run.id} is still {run.state}; wait for it to end")


@contextmanager
def lock(workspace: Workspace, listing: str) -> Iterator[None]:
    with locks.hold(workspace, "listing", listing):
        yield


def custom_of(workspace: Workspace, listing: str) -> CustomListing:
    try:
        custom = workspace.load_listing(listing).custom
    except (OSError, ValueError) as exc:
        raise NotACustomListingError(listing) from exc
    if custom is None:
        raise NotACustomListingError(listing)
    return custom


def list_samples(workspace: Workspace, listing: str) -> list[Sample]:
    """The listing's samples in the order they were added; an unreadable one is skipped."""
    found: list[Sample] = []
    for path in workspace.listing_samples_dir(listing).glob(f"s*/{layout.SAMPLE_FILE}"):
        try:
            found.append(Sample.model_validate_json(read_bytes_retrying(path)))
        except (OSError, ValidationError):
            continue
    return sorted(found, key=lambda sample: _number(sample.id))


def require_sample(workspace: Workspace, listing: str, sample: str) -> Sample:
    for found in list_samples(workspace, listing):
        if found.id == sample:
            return found
    raise SampleMissingError(listing, sample)


def save_sample(  # noqa: PLR0913 -- the form's fields
    workspace: Workspace,
    listing: str,
    *,
    sample: str | None,
    label: str,
    answers: dict[str, str],
    photo: bytes | None,
    at: datetime,
) -> Sample:
    """**Save sample**, from Add sample (``sample`` is ``None``) or Edit inputs. Every required
    question needs its answer, and an edit keeps the photo it isn't sent. A saved sample shows
    Not run until the next Generate, so an edit drops its proofs (interactions, *Samples*)."""
    custom = custom_of(workspace, listing)
    with lock(workspace, listing):
        existing = None if sample is None else require_sample(workspace, listing, sample)
        photo_question = next((q.id for q in custom.questions if q.type == "photo"), None)
        kept = existing.answers.get(photo_question or "") if existing else None
        photo = None if photo is None else _servable(photo)
        photo_file = kept if photo is None else f"photo{_photo_suffix(photo)}"
        checked = _checked(custom, answers, has_photo=photo_file is not None)
        number = _number(existing.id) if existing else _next_number(workspace, listing)
        folder = workspace.listing_samples_dir(listing) / f"s{number}"
        folder.mkdir(parents=True, exist_ok=True)
        _replace_photo(folder, photo_file, photo)
        if photo_question is not None and photo_file is not None:
            checked[photo_question] = photo_file
        shutil.rmtree(folder / PROOFS_DIR, ignore_errors=True)
        record = Sample(
            id=f"s{number}",
            label=label.strip() or f"Sample {number}",
            answers=checked,
            saved_at=at,
        )
        write_json_atomic(folder / layout.SAMPLE_FILE, record.model_dump(mode="json"))
        return record


def _replace_photo(folder: Path, name: str | None, photo: bytes | None) -> None:
    if photo is None or name is None:
        return
    for old in folder.glob("photo.*"):
        old.unlink()
    (folder / name).write_bytes(photo)


def remove_sample(workspace: Workspace, listing: str, sample: str) -> None:
    with lock(workspace, listing):
        found = require_sample(workspace, listing, sample)
        shutil.rmtree(workspace.listing_samples_dir(listing) / found.id)


def _checked(custom: CustomListing, answers: dict[str, str], *, has_photo: bool) -> dict[str, str]:
    """The answers the questions allow, trimmed; a photo arrives as its file, not here."""
    questions = {q.id for q in custom.questions}
    if unknown := [qid for qid in answers if qid not in questions]:
        raise SampleRefusedError(f"the listing asks no question {unknown[0]!r}")
    given = {qid: value.strip() for qid, value in answers.items() if value.strip()}
    missing = [
        q.label
        for q in custom.questions
        if q.required and not (has_photo if q.type == "photo" else q.id in given)
    ]
    if missing:
        raise SampleRefusedError(f"answer the required question first: {'; '.join(missing)}")
    return {q.id: _allowed(q, given[q.id]) for q in custom.questions if q.id in given}


def _allowed(question: CustomQuestion, value: str) -> str:
    limit = question.text_limit
    if limit is not None and len(value) > limit:
        raise SampleRefusedError(f"{question.label!r} takes up to {limit} characters")
    if question.type == "choice" and value not in question.options:
        raise SampleRefusedError(f"{value!r} isn't one of the options for {question.label!r}")
    if question.type == "photo":
        raise SampleRefusedError(f"{question.label!r} takes a photo file, not text")
    return value


def _servable(photo: bytes) -> bytes:
    """A WebP photo as PNG: the listing's media routes serve PNG and JPEG only."""
    try:
        with Image.open(BytesIO(photo)) as image:
            if image.format != "WEBP":
                return photo
            converted = BytesIO()
            image.save(converted, "PNG")
            return converted.getvalue()
    except (UnidentifiedImageError, OSError, ValueError):
        return photo  # _photo_suffix refuses it with the reason


def _photo_suffix(photo: bytes) -> str:
    try:
        with Image.open(BytesIO(photo)) as probe:
            kind = probe.format
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise SampleRefusedError("the photo is not an image the app can read") from exc
    suffix = _PHOTO_SUFFIXES.get(kind or "")
    if suffix is None:
        raise SampleRefusedError(f"a sample photo must be a JPEG, PNG or WebP, not {kind}")
    return suffix


def _number(identifier: str) -> int:
    tail = identifier.rpartition("-")[2] if "-" in identifier else identifier[1:]
    return int(tail) if tail.isdigit() else 0


def _next_number(workspace: Workspace, listing: str) -> int:
    folder = workspace.listing_samples_dir(listing)
    taken = [_number(p.name) for p in folder.glob("s*") if p.is_dir()] if folder.is_dir() else []
    return max(taken, default=0) + 1


# --- runs -------------------------------------------------------------------------------


def is_samples_run(run_id: str) -> bool:
    return run_id.startswith(RUN_PREFIX)


def listing_of(run_id: str) -> str:
    listing, _, number = run_id.removeprefix(RUN_PREFIX).rpartition("-")
    if not (is_samples_run(run_id) and listing and number.isdigit()):
        raise RunMissingError(run_id)
    return listing


def run_dir(workspace: Workspace, run: SampleRun | str) -> Path:
    run_id = run if isinstance(run, str) else run.id
    return workspace.listing_samples_dir(listing_of(run_id)) / RUNS_DIR / run_id


def save_run(workspace: Workspace, record: SampleRun) -> None:
    with lock(workspace, record.listing):
        write_json_atomic(run_dir(workspace, record) / RUN_FILE, record.model_dump(mode="json"))


def load_run(workspace: Workspace, run_id: str) -> SampleRun:
    try:
        path = run_dir(workspace, run_id) / RUN_FILE
        return SampleRun.model_validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError) as exc:
        raise RunMissingError(run_id) from exc


def runs_of(workspace: Workspace, listing: str) -> list[SampleRun]:
    """The listing's samples runs, oldest first. A run whose id names another listing, left
    by a rename or a copied folder, is not this listing's: its folder resolves elsewhere."""
    folder = workspace.listing_samples_dir(listing) / RUNS_DIR
    found: list[SampleRun] = []
    for path in folder.glob(f"*/{RUN_FILE}"):
        try:
            record = SampleRun.model_validate_json(read_bytes_retrying(path))
        except (OSError, ValidationError):
            continue
        if record.id == f"{RUN_PREFIX}{listing}-{_number(record.id)}":
            found.append(record)
    return sorted(found, key=lambda record: _number(record.id))


def all_runs(workspace: Workspace) -> list[SampleRun]:
    """Every listing's samples runs, for the design-run queue."""
    return [r for name in workspace.listing_directory_names() for r in runs_of(workspace, name)]


def request_run(
    workspace: Workspace, listing: str, *, max_spend: Decimal | None, at: datetime
) -> SampleRun:
    """**Generate**: queue one run over every sample with the current proofs per order, capped
    at **max $** (the shop's ``custom_designs.budget.max_spend`` when absent). The
    ``design_runs`` job starts it."""
    with lock(workspace, listing):
        if held := [r for r in runs_of(workspace, listing) if r.state in _IN_HAND]:
            raise SamplesRunInHandError(held[-1])
        return new_run(workspace, listing, state="queued", max_spend=max_spend, at=at)


def new_run(  # noqa: PLR0913 -- the run's first state, its cap and the session's words
    workspace: Workspace,
    listing: str,
    *,
    state: RunState,
    max_spend: Decimal | None = None,
    at: datetime,
    session: str = "",
) -> SampleRun:
    """A run's folder: ``run.json``, the brief and the budget for every sample."""
    custom = custom_of(workspace, listing)
    with lock(workspace, listing):
        count = len(list_samples(workspace, listing))
        if count == 0:
            raise NoSamplesError
        number = max((_number(r.id) for r in runs_of(workspace, listing)), default=0) + 1
        record = SampleRun(id=f"{RUN_PREFIX}{listing}-{number}", listing=listing, queued_at=at)
        record = record.model_copy(update={"state": state})
        save_run(workspace, record)
        folder = run_dir(workspace, record)
        (folder / BRIEF_FILE).write_bytes(f"{brief(record)}{session}".encode())
        write_json_atomic(folder / BUDGET_FILE, _budget(workspace, custom, count, max_spend))
        return record


def brief(record: SampleRun) -> str:
    return (
        "Use the custom-order-design skill.\n"
        "Job: samples\n"
        f"Listing: {record.listing}\n"
        f"Run: {record.id}\n"
        f"Read the run with `etsy-listings design context {record.id}` and save each sample's "
        "proofs only through `etsy-listings design add-version --sample`.\n"
        "Notes: none\n"
    )


def _budget(
    workspace: Workspace, custom: CustomListing, samples: int, max_spend: Decimal | None
) -> dict[str, JsonValue]:
    """The order budget's generations for each sample, one version per proof per sample, and
    the run's spend cap."""
    shop = workspace.capture_settings().custom_designs
    budget = shop.budget
    allowed = list(dict.fromkeys(proof.model for proof in custom.proofs))
    return {
        "max_generations": budget.max_generations * samples,
        "max_spend": float(budget.max_spend if max_spend is None else max_spend),
        "max_versions": len(custom.proofs) * samples,
        "allowed_models": [*allowed],
        "model_costs": {m: float(PROOF_MODEL_COSTS[m]) for m in allowed if m in PROOF_MODEL_COSTS},
        # As an order's run: the order the skill tries providers in.
        "providers": [*shop.providers],
    }


def end_run(  # noqa: PLR0913 -- how the run ended
    workspace: Workspace,
    run_id: str,
    *,
    state: RunState,
    at: datetime,
    thread_id: str | None,
    link: str | None,
    summary: str | None,
    spend: float | None,
    error: str | None,
) -> SampleRun:
    """A samples run's end changes no status: the panel shows its proofs, summary and error."""
    record = load_run(workspace, run_id)
    with lock(workspace, record.listing):
        ended = load_run(workspace, run_id).model_copy(
            update={
                "state": state,
                "ended_at": at,
                "thread_id": thread_id,
                "link": link,
                "summary": summary,
                "spend": spend,
                "error": error,
            }
        )
        save_run(workspace, ended)
        return ended


def add_proof(  # noqa: PLR0913 -- the proof's fields
    workspace: Workspace,
    record: SampleRun,
    sample: str,
    image: bytes,
    *,
    model: str,
    verdict: str,
    warning: str | None,
    at: datetime,
) -> Version:
    """Save a proof for ``sample``; the first a run saves replaces the sample's older proofs.
    The caller holds the listing's lock and has checked the run's budget."""
    found = require_sample(workspace, record.listing, sample)
    if found.saved_at > (record.started_at or record.queued_at):
        raise SampleEditedError(record, found)
    folder = workspace.listing_samples_dir(record.listing) / found.id / PROOFS_DIR
    kept = found.proofs if found.run == record.id else []
    if not kept:
        shutil.rmtree(folder, ignore_errors=True)
    proof = Version(
        id=f"v{len(kept) + 1}", model=model, made_at=at, verdict=verdict, warning=warning
    )
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{proof.id}.png").write_bytes(image)
    updated = found.model_copy(update={"proofs": [*kept, proof], "run": record.id})
    write_json_atomic(folder.parent / layout.SAMPLE_FILE, updated.model_dump(mode="json"))
    versions = [*record.versions, f"{found.id}/{proof.id}"]
    save_run(workspace, record.model_copy(update={"versions": versions}))
    return proof


def add_log_line(workspace: Workspace, record: SampleRun, line: RunLogLine) -> None:
    save_run(workspace, record.model_copy(update={"log": [*record.log, line]}))


def context_samples(
    workspace: Workspace, listing: str, custom: CustomListing
) -> list[ContextSample]:
    photos = {q.id for q in custom.questions if q.type == "photo"}
    folder = workspace.listing_samples_dir(listing)
    return [
        ContextSample(
            id=sample.id,
            label=sample.label,
            answers={
                qid: str(folder / sample.id / value) if qid in photos else value
                for qid, value in sample.answers.items()
            },
        )
        for sample in list_samples(workspace, listing)
    ]


def context_paths(workspace: Workspace, record: SampleRun) -> dict[str, Path]:
    folder = run_dir(workspace, record)
    return {
        "samples": workspace.listing_samples_dir(record.listing),
        "run": folder,
        "ledger": folder / LEDGER_FILE,
    }
