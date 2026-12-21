"""**Suggest sections and keywords** for an occasion: one T3 thread waited on for schema-shaped
output, the way the SEO ``T3Provider`` runs (technical design, *Occasions and matching*). The
shop's section names and a sample of its titles go in; ``{sections, keywords}`` comes out."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from pydantic import BaseModel, ValidationError

from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.application.pinterest.config import (
    read_pinterest,
    shop_listings,
    shop_sections,
)
from etsy_listings.core.clients.t3 import T3Client, ThreadStart, Wait
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.workspace.workspace import Workspace

SUGGEST_SECONDS: Final = 180.0
"""The seller waits on the form; a T3 turn that reads two lists answers well within this."""
SAMPLE_TITLES: Final = 60
"""Enough titles for the agent to see the shop's themes, few enough to keep the prompt short."""
MAX_KEYWORDS: Final = 8

SCHEMA: Final = {
    "type": "object",
    "properties": {
        "sections": {"type": "array", "items": {"type": "string"}},
        "keywords": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["sections", "keywords"],
    "additionalProperties": False,
}


class SuggestFailedError(UserFacingError):
    """The T3 turn failed, or answered something not shaped like :data:`SCHEMA`."""


class _Answer(BaseModel):
    sections: list[str]
    keywords: list[str]


@dataclass(frozen=True)
class Suggestion:
    sections: tuple[str, ...]
    """Only sections the shop has, in its spelling."""
    keywords: tuple[str, ...]
    """Trimmed, lower-case, once each."""


def suggest(workspace: Workspace, client: T3Client, name: str) -> Suggestion:
    listings = shop_listings(workspace)
    sections = shop_sections(listings)
    titles = [listing.title for listing in listings if listing.title][:SAMPLE_TITLES]
    agent = read_pinterest(workspace).model.agent
    start = ThreadStart(
        _project(workspace, agent.t3_project),
        _prompt(name, sections, titles),
        provider=agent.provider,
        model=agent.model,
        options=agent.options,
        title=f"Pinterest: sections and keywords for {name}",
    )
    run = client.start_and_wait(start, Wait(SCHEMA, Deadline.starting_now(seconds=SUGGEST_SECONDS)))
    if run.outcome != "completed":
        raise SuggestFailedError(f"Suggest didn't finish: {run.error or run.outcome}")
    try:
        answer = _Answer.model_validate(run.output)
    except ValidationError as exc:
        raise SuggestFailedError("Suggest answered something it can't use") from exc
    return Suggestion(_known(answer.sections, sections), _keywords(answer.keywords))


def _project(workspace: Workspace, project: str | None) -> str:
    """The pin weeks' T3 project, else the design agent's, else the workspace's own."""
    if project:
        return project
    settings = workspace.settings_if_readable(skipping="finding the T3 project for Suggest")
    designs = None if settings is None else settings.custom_designs.design_runs.t3_project
    return designs or str(workspace.root)


def _prompt(name: str, sections: list[str], titles: list[str]) -> str:
    return "\n".join(
        [
            "You are helping an Etsy t-shirt shop decide which of its listings to pin on",
            f"Pinterest ahead of an occasion: {name}.",
            "",
            "Pick the shop sections whose listings all suit the occasion (only from the list),",
            f"and up to {MAX_KEYWORDS} short keywords that a matching listing's title or tags",
            "would contain as whole words. Prefer words buyers search for; avoid words so common",
            "they would match unrelated listings.",
            "",
            "The shop's sections:",
            *(f"- {section}" for section in sections),
            "",
            "Some of the shop's listing titles:",
            *(f"- {title}" for title in titles),
            "",
            'Answer only with JSON: {"sections": [...], "keywords": [...]}.',
        ]
    )


def _known(suggested: list[str], sections: list[str]) -> tuple[str, ...]:
    spelling = {section.casefold(): section for section in sections}
    found = (spelling.get(section.strip().casefold()) for section in suggested)
    return tuple(dict.fromkeys(section for section in found if section is not None))


def _keywords(suggested: list[str]) -> tuple[str, ...]:
    cleaned = (keyword.strip().lower() for keyword in suggested)
    return tuple(dict.fromkeys(keyword for keyword in cleaned if keyword))[:MAX_KEYWORDS]
