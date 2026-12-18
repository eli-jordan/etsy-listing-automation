"""A custom listing's samples: pretend orders the seller checks the setup on before deploying
(interactions, *Samples*; plan PR 19), and the ``samples`` design runs that make their proofs
(technical design, *Jobs*).

Each sample is ``listings/<name>/samples/<id>/``: ``sample.json`` with the answers keyed by
question id (a photo answer names its file in the folder) and one proof per model under
``proofs/``. A new proof from a model replaces the sample's proof from that model under the
same id, and the replaced one moves to ``proofs/history/`` (technical design, *Samples'
proofs*). A run is ``samples/runs/<run_id>/`` with the ``run.json``, ``brief.txt`` and
``budget.json`` an order's run has, so the design-run queue sends it into the listing's
thread like any other. Everything here is written under the listing's lock.
"""

from __future__ import annotations

import shutil
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Final

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, JsonValue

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
    SAMPLES_PREFIX,
    SAMPLES_RUNS_DIR,
    RunCaps,
    RunLogLine,
    RunRecord,
    RunState,
    listing_runs,
    next_run_id,
    run_dir,
    save_run,
    update_run,
)
from etsy_listings.core.orders.samples import PROOFS_DIR, Sample, list_samples, sample_number
from etsy_listings.core.workspace import layout, locks
from etsy_listings.core.workspace.atomic import write_json_atomic
from etsy_listings.core.workspace.listing_documents import Document, ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace

_PHOTO_SUFFIXES: Final = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}
_IN_HAND: Final[frozenset[RunState]] = frozenset({"queued", "running"})
"""A run in one of these holds Generate back. One that stopped to ask doesn't: nothing ends it
but the seller, who answers in the listing's thread."""
HISTORY_DIR: Final = "history"
"""Under a sample's ``proofs/``: the proofs newer ones replaced, each with its entry."""
_SESSION: Final = (
    "The seller is working on the samples with you in this thread: save each proof they ask "
    "for with `etsy-listings design add-version --sample`.\n"
)


class ContextSample(BaseModel):
    """A sample as ``design context`` shows it: a photo answer is the file's absolute path."""

    id: str
    label: str
    answers: dict[str, str]


def not_a_custom_listing(listing: str) -> ConflictError:
    return ConflictError(f"{listing} isn't a custom listing, so it has no samples")


class NoSamplesError(ConflictError):
    def __init__(self) -> None:
        super().__init__("add a sample first: Generate makes proofs for the listing's samples")


@contextmanager
def lock(workspace: Workspace, listing: str) -> Iterator[None]:
    with locks.hold(workspace, "listing", listing):
        yield


def custom_of(workspace: Workspace, listing: str) -> CustomListing:
    try:
        custom = workspace.load_listing(listing).custom
    except (OSError, ValueError) as exc:
        raise not_a_custom_listing(listing) from exc
    if custom is None:
        raise not_a_custom_listing(listing)
    return custom


def require_sample(workspace: Workspace, listing: str, sample: str) -> Sample:
    for found in list_samples(workspace, listing):
        if found.id == sample:
            return found
    raise MissingError(f"{listing} has no sample {sample!r}")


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
    Not run until its next proof, so an edit moves its proofs to the history (interactions,
    *Samples*)."""
    custom = custom_of(workspace, listing)
    with lock(workspace, listing):
        existing = None if sample is None else require_sample(workspace, listing, sample)
        photo_question = next((q.id for q in custom.questions if q.type == "photo"), None)
        kept = existing.answers.get(photo_question or "") if existing else None
        photo = None if photo is None else _servable(photo)
        photo_file = kept if photo is None else f"photo{_photo_suffix(photo)}"
        checked = _checked(custom, answers, has_photo=photo_file is not None)
        number = sample_number(existing.id) if existing else _next_number(workspace, listing)
        folder = workspace.listing_samples_dir(listing) / f"s{number}"
        folder.mkdir(parents=True, exist_ok=True)
        _replace_photo(folder, photo_file, photo)
        if photo_question is not None and photo_file is not None:
            checked[photo_question] = photo_file
        _retire_edited(folder, existing, at)
        record = Sample(
            id=f"s{number}",
            label=label.strip() or f"Sample {number}",
            answers=checked,
            saved_at=at,
        )
        write_json_atomic(folder / layout.SAMPLE_FILE, record.model_dump(mode="json"))
        return record


def _retire_edited(folder: Path, existing: Sample | None, at: datetime) -> None:
    if existing is not None:
        _retire(folder, existing.proofs, at=at, run=None)


def _replace_photo(folder: Path, name: str | None, photo: bytes | None) -> None:
    if photo is None or name is None:
        return
    for old in folder.glob("photo.*"):
        old.unlink()
    (folder / name).write_bytes(photo)


def prefer_proof(workspace: Workspace, listing: str, sample: str, proof: str) -> Sample:
    """**Preferred**: the one of ``sample``'s proofs that mockups and the layer editor print.
    Every gallery image that prints the sample moves to it in the same lock, so no page's copy
    of the gallery, however old, decides which proof an image prints."""
    custom_of(workspace, listing)
    with lock(workspace, listing):
        found = require_sample(workspace, listing, sample)
        if not any(made.id == proof for made in found.proofs):
            raise MissingError(f"sample {found.id} has no proof {proof!r}")
        preferred = found.model_copy(update={"preferred": proof})
        _write_sample(workspace.listing_samples_dir(listing) / found.id, preferred)
        ListingDocuments(workspace).edit(listing, lambda doc: _follow(doc, sample, proof))
        return preferred


def _follow(document: Document, sample: str, proof: str) -> Document | None:
    """``document`` with each gallery image of ``sample`` printing ``proof``, or ``None`` when
    none has to move."""
    media = document.get("media")
    if not isinstance(media, list):
        return None
    moved = [_moved(entry, sample, proof) for entry in media]
    return None if moved == media else {**document, "media": moved}


def _moved(entry: object, sample: str, proof: str) -> object:
    if not isinstance(entry, dict):
        return entry
    chosen = entry.get("sample")
    if not isinstance(chosen, dict) or chosen.get("id") != sample:
        return entry
    return {**entry, "sample": {**chosen, "proof": proof}}


def remove_sample(workspace: Workspace, listing: str, sample: str) -> None:
    with lock(workspace, listing):
        found = require_sample(workspace, listing, sample)
        shutil.rmtree(workspace.listing_samples_dir(listing) / found.id)


def _checked(custom: CustomListing, answers: dict[str, str], *, has_photo: bool) -> dict[str, str]:
    """The answers the questions allow, trimmed; a photo arrives as its file, not here."""
    questions = {q.id for q in custom.questions}
    if unknown := [qid for qid in answers if qid not in questions]:
        raise RefusedError(f"the listing asks no question {unknown[0]!r}")
    given = {qid: value.strip() for qid, value in answers.items() if value.strip()}
    missing = [
        q.label
        for q in custom.questions
        if q.required and not (has_photo if q.type == "photo" else q.id in given)
    ]
    if missing:
        raise RefusedError(f"answer the required question first: {'; '.join(missing)}")
    return {q.id: _allowed(q, given[q.id]) for q in custom.questions if q.id in given}


def _allowed(question: CustomQuestion, value: str) -> str:
    limit = question.text_limit
    if limit is not None and len(value) > limit:
        raise RefusedError(f"{question.label!r} takes up to {limit} characters")
    if question.type == "choice" and value not in question.options:
        raise RefusedError(f"{value!r} isn't one of the options for {question.label!r}")
    if question.type == "photo":
        raise RefusedError(f"{question.label!r} takes a photo file, not text")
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
        raise RefusedError("the photo is not an image the app can read") from exc
    suffix = _PHOTO_SUFFIXES.get(kind or "")
    if suffix is None:
        raise RefusedError(f"a sample photo must be a JPEG, PNG or WebP, not {kind}")
    return suffix


def _next_number(workspace: Workspace, listing: str) -> int:
    folder = workspace.listing_samples_dir(listing)
    taken = (
        [sample_number(p.name) for p in folder.glob("s*") if p.is_dir()] if folder.is_dir() else []
    )
    return max(taken, default=0) + 1


# --- runs -------------------------------------------------------------------------------


def request_run(
    workspace: Workspace, listing: str, *, max_spend: Decimal | None, at: datetime
) -> RunRecord:
    """**Generate**: queue one run over every sample with the current proofs per order, capped
    at **max $** (the shop's ``custom_designs.budget.max_spend`` when absent). Proofs from
    models no longer on the listing's proof rows move to the history. The ``design_runs`` job
    sends it into the listing's thread."""
    custom = custom_of(workspace, listing)
    with lock(workspace, listing):
        if held := [r for r in listing_runs(workspace, listing) if r.state in _IN_HAND]:
            raise ConflictError(
                f"samples run {held[-1].id} is still {held[-1].state}; wait for it to end"
            )
        record = new_run(workspace, listing, state="queued", max_spend=max_spend, at=at)
        _retire_dropped_models(workspace, listing, custom, record, at)
        return record


def _retire_dropped_models(
    workspace: Workspace, listing: str, custom: CustomListing, record: RunRecord, at: datetime
) -> None:
    models = {proof.model for proof in custom.proofs}
    for sample in list_samples(workspace, listing):
        folder = workspace.listing_samples_dir(listing) / sample.id
        _keep_models(folder, sample, models, at=at, run=record.id)


def _keep_models(folder: Path, sample: Sample, models: set[str], *, at: datetime, run: str) -> None:
    dropped = [p for p in sample.proofs if p.model not in models]
    if dropped:
        _retire(folder, dropped, at=at, run=run)
        kept = [p for p in sample.proofs if p.model in models]
        _write_sample(folder, sample.model_copy(update={"proofs": kept}))


def new_run(  # noqa: PLR0913 -- the run's first state, its cap, and whether it's a session
    workspace: Workspace,
    listing: str,
    *,
    state: RunState,
    max_spend: Decimal | None = None,
    at: datetime,
    session: bool = False,
    thread: tuple[str | None, str | None] = (None, None),
) -> RunRecord:
    """A run's folder: ``run.json``, the brief and the budget for every sample. A seller
    session (``interactive``) has the shop's spend cap and no version cap, and starts in the
    listing's ``thread``."""
    custom = custom_of(workspace, listing)
    with lock(workspace, listing):
        count = len(list_samples(workspace, listing))
        if count == 0:
            raise NoSamplesError
        folder = workspace.listing_samples_dir(listing) / SAMPLES_RUNS_DIR
        budget = _budget(workspace, custom, count, max_spend)
        if session:
            budget["max_versions"] = None
        thread_id, link = thread
        record = RunRecord(
            id=next_run_id(folder, f"{SAMPLES_PREFIX}{listing}-"),
            job="samples",
            listing=listing,
            queued_at=at,
            started_at=at if session else None,
            state=state,
            caps=RunCaps.of(budget),
            thread_id=thread_id,
            link=link,
        )
        save_run(workspace, record)
        folder = run_dir(workspace, record)
        words = _SESSION if session else ""
        (folder / BRIEF_FILE).write_bytes(f"{brief(record)}{words}".encode())
        write_json_atomic(folder / BUDGET_FILE, budget)
        return record


def brief(record: RunRecord) -> str:
    return (
        "Use the custom-order-design skill.\n"
        "Job: samples\n"
        f"Listing: {record.listing}\n"
        f"Run: {record.id}\n"
        f"Read the run with `etsy-listings design context {record.id}` and save each sample's "
        "proofs only through `etsy-listings design add-version --sample`.\n"
        f"End this turn with `etsy-listings design finish {record.id}`.\n"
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
        "kittl_reserve_per_day": shop.kittl_reserve_per_day,
    }


def end_run(  # noqa: PLR0913 -- how the run ended
    workspace: Workspace,
    run_id: str,
    *,
    state: RunState,
    at: datetime,
    summary: str | None,
    spend: float | None,
    error: str | None,
    ending: frozenset[RunState] = frozenset({"running", "asking"}),
) -> RunRecord:
    """A samples run's end changes no status: the panel shows its proofs, summary and error.
    A run no longer in one of ``ending`` has ended already and is left as it is."""
    ended = {"state": state, "ended_at": at, "summary": summary, "spend": spend, "error": error}

    def end(record: RunRecord) -> RunRecord:
        return record.model_copy(update=ended) if record.state in ending else record

    return update_run(workspace, run_id, end)


def add_proof(  # noqa: PLR0913 -- the proof's fields
    workspace: Workspace,
    record: RunRecord,
    sample: str,
    image: bytes,
    *,
    model: str,
    verdict: str,
    warning: str | None,
    at: datetime,
) -> Version:
    """Save a proof for ``sample``: it replaces the sample's proof from the same model under
    the same id, which moves to the history, or takes the next id. The caller holds the
    listing's lock and has checked the run's budget."""
    listing = record.listing or ""
    found = require_sample(workspace, listing, sample)
    if found.saved_at > (record.context_read_at or record.started_at or record.queued_at):
        raise ConflictError(
            f"sample {found.id} was saved again after samples run {record.id} last read it, "
            f"so a proof would show its old inputs; read `etsy-listings design context "
            f"{record.id}` again first"
        )
    folder = workspace.listing_samples_dir(listing) / found.id
    replaced = [p for p in found.proofs if p.model == model]
    _retire(folder, replaced, at=at, run=record.id)
    proof_id = replaced[0].id if replaced else _next_proof_id(folder, found)
    proof = Version(id=proof_id, model=model, made_at=at, verdict=verdict, warning=warning)
    (folder / PROOFS_DIR).mkdir(parents=True, exist_ok=True)
    (folder / PROOFS_DIR / f"{proof.id}.png").write_bytes(image)
    proofs = [p for p in found.proofs if p.model != model] + [proof]
    proofs.sort(key=lambda p: sample_number(p.id))
    _write_sample(folder, found.model_copy(update={"proofs": proofs, "run": record.id}))
    versions = [*record.versions, f"{found.id}/{proof.id}"]
    save_run(workspace, record.model_copy(update={"versions": versions, "written_at": at}))
    return proof


def _next_proof_id(folder: Path, sample: Sample) -> str:
    """After every id the sample's proofs and their history used, so a mockup that named a
    retired proof never prints another model's."""
    history = folder / PROOFS_DIR / HISTORY_DIR
    used = [sample_number(p.id) for p in sample.proofs]
    used += [sample_number(path.stem.partition("-")[0]) for path in history.glob("v*.json")]
    return f"v{max(used, default=0) + 1}"


def _retire(folder: Path, proofs: list[Version], *, at: datetime, run: str | None) -> None:
    """Move each proof's image and entry from the sample ``folder``'s ``proofs/`` to its
    history, saying when and which run replaced it (``None``: its inputs were edited)."""
    history = folder / PROOFS_DIR / HISTORY_DIR
    for proof in proofs:
        history.mkdir(parents=True, exist_ok=True)
        name = f"{proof.id}-{at:%Y%m%dT%H%M%S%f}"
        image = folder / PROOFS_DIR / f"{proof.id}.png"
        if image.is_file():
            image.replace(history / f"{name}.png")
        replaced = {"replaced_at": at.isoformat(), "replaced_by": run}
        write_json_atomic(history / f"{name}.json", proof.model_dump(mode="json") | replaced)


def _write_sample(folder: Path, sample: Sample) -> None:
    write_json_atomic(folder / layout.SAMPLE_FILE, sample.model_dump(mode="json"))


def add_log_line(workspace: Workspace, record: RunRecord, line: RunLogLine) -> None:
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


def context_paths(workspace: Workspace, record: RunRecord) -> dict[str, Path]:
    folder = run_dir(workspace, record)
    return {
        "samples": workspace.listing_samples_dir(record.listing or ""),
        "run": folder,
        "ledger": folder / LEDGER_FILE,
    }
