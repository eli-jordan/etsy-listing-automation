"""The ``etsy_personalization`` stage: a custom listing's buyer questions,
written with ``updateListingPersonalization`` (ADR-0064).

Etsy gives every question a new id on each write (spike 8), and a receipt's
answer names only that id's text. So each deploy adds the ids it was given
and their text to ``generated.yaml``, keeping the old ones: intake matches an
order placed before a rewording by the text the buyer saw."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Final, override

import yaml
from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.personalization import (
    PersonalizationOption,
    PersonalizationQuestion,
)
from etsy_listings.core.config.custom_listing import CustomQuestion
from etsy_listings.core.engine.change import Drift, FieldChange, Verdict, scalar
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages import etsy_target
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

NO_SHOP_CONSEQUENCE = "this custom listing's questions will not be set on Etsy"

NO_CUSTOM_BLOCK = Blocked(
    "this custom listing has no questions to ask: it has no custom: block.\n"
    "Add one on the Customisation tab, or set kind: stock."
)

ETSY_TYPES: Final = {"photo": "unlabeled_upload", "text": "text_input", "choice": "dropdown"}
"""One photo is ``unlabeled_upload``: ``labeled_upload`` needs two slots or
more (spike 8). ``dropdown`` was not measured by the spike."""

PHOTO_FILES: Final = 1
"""One upload slot per photo question. Etsy refuses an upload question with no
``max_allowed_files`` ("validations: cannot be less than 2 items"), as the first
real custom deploy measured on 2026-12-03."""

GENERATED_KEY: Final = "personalization"


class AppliedQuestion(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    id: str
    type: str
    """Etsy's question type."""
    text: str
    required: bool
    max_length: int | None = None
    max_files: int | None = None
    options: tuple[str, ...] = ()


class AppliedPersonalization(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    questions: tuple[AppliedQuestion, ...]


@dataclass(frozen=True)
class EtsyPersonalizationDesired:
    listing: str
    """Where ``generated.yaml`` is: ``apply`` is not told the listing."""
    personalization: AppliedPersonalization

    def questions(self) -> tuple[PersonalizationQuestion, ...]:
        return tuple(
            PersonalizationQuestion(
                question_type=question.type,
                question_text=question.text,
                required=question.required,
                max_allowed_characters=question.max_length,
                max_allowed_files=question.max_files,
                options=tuple(PersonalizationOption(label=label) for label in question.options),
            )
            for question in self.personalization.questions
        )


class EtsyPersonalizationStage(
    Stage[EtsyPersonalizationDesired, AppliedPersonalization, tuple[PersonalizationQuestion, ...]]
):
    name = "etsy_personalization"
    local = False
    group: str | None = None
    applied_model = AppliedPersonalization

    @override
    def desired(
        self, ctx: RunContext, listing: str, applied: AppliedPersonalization | None
    ) -> EtsyPersonalizationDesired | Blocked:
        del applied
        blocked = etsy_target.check_etsy_shop(ctx, consequence=NO_SHOP_CONSEQUENCE)
        if blocked is not None:
            return blocked
        custom = ctx.workspace.load_listing(listing).custom
        if custom is None:
            return NO_CUSTOM_BLOCK
        return EtsyPersonalizationDesired(
            listing, AppliedPersonalization(questions=tuple(_question(q) for q in custom.questions))
        )

    @override
    def read_live(
        self,
        ctx: RunContext,
        listing: str,
        lock: Lockfile,
        applied: AppliedPersonalization | None,
    ) -> tuple[PersonalizationQuestion, ...] | None:
        del listing, applied
        listing_id = etsy_target.etsy_listing_id(lock)
        if listing_id is None:
            return None
        return ctx.require_etsy().get_personalization(listing_id)

    @override
    def plan(
        self,
        desired: EtsyPersonalizationDesired,
        applied: AppliedPersonalization | None,
        live: tuple[PersonalizationQuestion, ...] | None,
    ) -> Verdict:
        if applied is None:
            return Verdict.work("writing the custom listing's questions for the buyer")
        wanted = desired.personalization
        if wanted != applied:
            change = scalar("questions", _texts(wanted), _texts(applied)) or FieldChange(
                path="question settings", before="as last written", after="changed"
            )
            return Verdict.work("the custom listing's questions changed", changes=(change,))
        if live is not None and _live_texts(live) != _texts(applied):
            gone = Drift(path="questions", last_applied=_texts(applied), live=_live_texts(live))
            return Verdict.work("Etsy's questions differ from what was written", drift=(gone,))
        return Verdict.no_work()

    @override
    def apply(
        self,
        ctx: RunContext,
        desired: EtsyPersonalizationDesired,
        applied: AppliedPersonalization | None,
        live: tuple[PersonalizationQuestion, ...] | None,
        lock: Lockfile,
    ) -> StageApplyResult:
        del applied, live
        listing_id = etsy_target.require_etsy_listing_id(
            lock, to="write the custom listing's questions"
        )
        shop_id = ctx.workspace.defaults.etsy.require_shop_id()
        ctx.emit(f"writing the buyer questions of Etsy listing {listing_id}")
        written = ctx.require_etsy().update_personalization(
            shop_id, listing_id, desired.questions()
        )
        record_question_texts(
            ctx.workspace, desired.listing, desired.personalization.questions, written
        )
        return StageApplyResult(applied=desired.personalization.model_dump(mode="json"))


def _question(question: CustomQuestion) -> AppliedQuestion:
    return AppliedQuestion(
        id=question.id,
        type=ETSY_TYPES[question.type],
        text=question.label,
        required=question.required,
        max_length=question.text_limit,
        max_files=PHOTO_FILES if question.type == "photo" else None,
        options=tuple(question.options),
    )


def _texts(personalization: AppliedPersonalization) -> list[str]:
    return [question.text for question in personalization.questions]


def _live_texts(live: Sequence[PersonalizationQuestion]) -> list[str]:
    return [question.question_text for question in live]


@dataclass(frozen=True)
class RecordedQuestion:
    """One question as a deploy wrote it: our id and the text the buyer saw."""

    question: str
    text: str


def recorded_questions(workspace: Workspace, listing: str) -> dict[int, RecordedQuestion]:
    """Every Etsy question id a deploy of ``listing`` was given, old ones included."""
    path = workspace.generated_file(listing)
    if not path.is_file():
        return {}
    try:
        document = yaml.safe_load(path.read_bytes()) or {}
    except (OSError, yaml.YAMLError) as exc:
        # Intake reads every custom listing's record: one bad file mustn't stop it for all.
        _log.warning("%s: its question record doesn't read: %s", listing, exc)
        return {}
    recorded = document.get(GENERATED_KEY) if isinstance(document, dict) else None
    if not isinstance(recorded, dict):
        return {}
    return {
        int(etsy_id): RecordedQuestion(str(entry["question"]), str(entry["text"]))
        for etsy_id, entry in recorded.items()
        if isinstance(entry, dict) and "question" in entry and "text" in entry
    }


def record_question_texts(
    workspace: Workspace,
    listing: str,
    questions: Sequence[AppliedQuestion],
    written: Sequence[PersonalizationQuestion],
) -> None:
    """Etsy answers with the questions in the order they were sent."""
    path = workspace.generated_file(listing)
    document: dict[str, Any] = {}
    if path.is_file():
        document = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    recorded = dict(document.get(GENERATED_KEY) or {})
    for question, answer in zip(questions, written, strict=True):
        if answer.question_id is not None:
            recorded[answer.question_id] = {"question": question.id, "text": question.text}
    document[GENERATED_KEY] = recorded
    # Etsy has just replaced every question id, so this is the only map from the new ones.
    write_bytes_atomic(path, yaml.safe_dump(document, sort_keys=False, allow_unicode=True).encode())
