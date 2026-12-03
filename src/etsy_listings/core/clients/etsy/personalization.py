"""A listing's personalization questions, read and written whole.

What spike 8 measured (spike report, *Spike 8*): a write replaces every
question and gives each question and option a new id, so ids cannot be kept
across deploys; text comes back HTML-escaped; one photo needs
``unlabeled_upload``, since ``labeled_upload`` has two slots or more; and
Etsy refuses instructions with runs of capitals. A refusal lists its
problems as JSON inside Etsy's ``error`` string, decoded here into
:class:`PersonalizationRefusedError`.
"""

from __future__ import annotations

import html
import json
from collections.abc import Sequence
from typing import Any, NamedTuple, Protocol

from pydantic import BaseModel, ConfigDict, field_validator

from etsy_listings.core.clients.etsy.transport import EtsyApiError, Transport

MULTIPLE_QUESTIONS = {"supports_multiple_personalization_questions": "true"}
"""Etsy accepted two questions without it (spike 8); sent because the
reference requires it."""

HTTP_BAD_REQUEST = 400


def _unescape(value: object) -> object:
    return html.unescape(value) if isinstance(value, str) else value


class PersonalizationOption(BaseModel):
    """One upload slot of a ``labeled_upload`` question; its label is the
    ``formatted_name`` the receipt's answer carries."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    option_id: int | None = None
    label: str

    _label = field_validator("label", mode="before")(_unescape)


class PersonalizationQuestion(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    question_id: int | None = None
    """Etsy's, new on every write; ``None`` on a question still to be written."""
    question_type: str
    """``text_input``, ``unlabeled_upload`` or ``labeled_upload`` among others."""
    question_text: str
    instructions: str = ""
    required: bool = False
    max_allowed_characters: int | None = None
    max_allowed_files: int | None = None
    options: tuple[PersonalizationOption, ...] = ()

    _text = field_validator("question_text", "instructions", mode="before")(_unescape)

    @field_validator("options", mode="before")
    @classmethod
    def _null_is_none(cls, value: object) -> object:
        return () if value is None else value

    def body(self) -> dict[str, Any]:
        """The question as written: no ids, and no field Etsy reports as null."""
        body: dict[str, Any] = {
            "question_type": self.question_type,
            "question_text": self.question_text,
            "instructions": self.instructions,
            "required": self.required,
        }
        if self.max_allowed_characters is not None:
            body["max_allowed_characters"] = self.max_allowed_characters
        if self.max_allowed_files is not None:
            body["max_allowed_files"] = self.max_allowed_files
        if self.options:
            body["options"] = [{"label": option.label} for option in self.options]
        return body


class PersonalizationProblem(NamedTuple):
    question: int | None
    """Zero-based, in the order the questions were sent."""
    field: str
    message: str


class PersonalizationRefusedError(EtsyApiError):
    def __init__(
        self, status_code: int, *, error: str, problems: Sequence[PersonalizationProblem]
    ) -> None:
        self.problems = tuple(problems)
        described = "; ".join(_describe(problem) for problem in self.problems)
        super().__init__(
            status_code,
            error=error,
            message=f"Etsy refused the personalization questions: {described}",
        )

    @classmethod
    def decode(cls, exc: EtsyApiError) -> PersonalizationRefusedError | None:
        """The refusal ``exc`` carries, or ``None`` when its ``error`` is not
        Etsy's list of validation problems."""
        try:
            rows: Any = json.loads(exc.error)
        except ValueError:
            return None
        if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
            return None
        problems = [_problem(str(row.get("path", "")), str(row.get("message", ""))) for row in rows]
        return cls(exc.status_code, error=exc.error, problems=problems)

    @classmethod
    def from_problems(
        cls, status_code: int, rows: Sequence[tuple[str, str, str]]
    ) -> PersonalizationRefusedError:
        """The refusal Etsy sends for ``(path, type, message)`` problems, for the fake."""
        error = json.dumps(
            [
                {"path": path, "type": kind, "message": message, "transformed": False}
                for path, kind, message in rows
            ],
            separators=(",", ":"),
        )
        problems = [_problem(path, message) for path, _, message in rows]
        return cls(status_code, error=error, problems=problems)


def _problem(path: str, message: str) -> PersonalizationProblem:
    match path.strip("/").split("/"):
        case ["questions", index, *field] if index.isdigit():
            return PersonalizationProblem(int(index), "/".join(field), message)
        case parts:
            return PersonalizationProblem(None, "/".join(parts), message)


def _describe(problem: PersonalizationProblem) -> str:
    where = problem.field if problem.question is None else f"question {problem.question + 1}"
    if problem.question is not None and problem.field:
        where = f"{where} {problem.field}"
    return f"{where}: {problem.message}"


class EtsyPersonalizationClient(Protocol):
    def get_personalization(self, listing_id: int) -> tuple[PersonalizationQuestion, ...]: ...

    def update_personalization(
        self, shop_id: int, listing_id: int, questions: Sequence[PersonalizationQuestion]
    ) -> tuple[PersonalizationQuestion, ...]: ...


def questions_of(body: Any) -> tuple[PersonalizationQuestion, ...]:
    rows = body.get("personalization_questions") if isinstance(body, dict) else None
    return tuple(PersonalizationQuestion.model_validate(row) for row in rows or ())


class HttpEtsyPersonalizationClient:
    def __init__(self, transport: Transport) -> None:
        self._transport = transport

    def get_personalization(self, listing_id: int) -> tuple[PersonalizationQuestion, ...]:
        response = self._transport.get(f"/v3/application/listings/{listing_id}/personalization")
        return questions_of(response.json())

    def update_personalization(
        self, shop_id: int, listing_id: int, questions: Sequence[PersonalizationQuestion]
    ) -> tuple[PersonalizationQuestion, ...]:
        """Replace every question; the answer carries their new ids."""
        try:
            response = self._transport.post(
                f"/v3/application/shops/{shop_id}/listings/{listing_id}/personalization",
                params=MULTIPLE_QUESTIONS,
                json={"personalization_questions": [question.body() for question in questions]},
            )
        except EtsyApiError as exc:
            refusal = PersonalizationRefusedError.decode(exc)
            if exc.status_code != HTTP_BAD_REQUEST or refusal is None:
                raise
            raise refusal from exc
        return questions_of(response.json())
