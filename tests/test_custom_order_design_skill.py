"""The custom-order-design skill's output examples, against the run output schema the app owns
and passes to ``t3 thread start --output-schema``."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from etsy_listings.core.application.orders.design_runs import SCHEMA_FILE

SKILL = Path(__file__).parents[1] / ".claude/skills/custom-order-design/SKILL.md"
EXAMPLE = re.compile(r"^```json\n(.*?)^```", re.MULTILINE | re.DOTALL)
JOBS = ("photo-check", "generate", "edit", "classify", "samples")


def validator() -> Draft202012Validator:
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def examples() -> dict[str, Any]:
    """Every ```json block in the skill, keyed by the job the line before it names."""
    text = SKILL.read_text(encoding="utf-8")
    found: dict[str, Any] = {}
    for match in EXAMPLE.finditer(text):
        heading = text[: match.start()].rstrip().rsplit("\n", 1)[-1]
        job = next((job for job in JOBS if f"`{job}`" in heading), heading)
        found[job] = json.loads(match.group(1))
    return found


def test_the_skill_shows_an_output_for_every_job() -> None:
    assert sorted(examples()) == sorted(JOBS)


@pytest.mark.parametrize("job", JOBS)
def test_each_example_is_an_output_the_app_accepts(job: str) -> None:
    errors = [error.message for error in validator().iter_errors(examples()[job])]
    assert errors == []


def test_a_classification_outside_the_four_is_refused() -> None:
    output = {"summary": "Asks about shipping.", "classification": "shipping"}
    assert not validator().is_valid(output)


def test_a_classify_example_carries_the_change_notes() -> None:
    classify = examples()["classify"]
    assert classify["classification"] == "changes"
    assert classify["change_notes"]
