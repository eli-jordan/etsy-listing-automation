"""The custom-order-design skill's ``design finish`` examples: each is a command the CLI takes
and sends as a request the server's ``/finish`` route accepts (technical design, *Threads
and turns*)."""

from __future__ import annotations

import json
import re
import shlex
from pathlib import Path
from typing import Any

import httpx
import pytest
from typer.testing import CliRunner

from etsy_listings.cli import design
from etsy_listings.cli.app import app
from etsy_listings.server.api.schemas import DesignRunFinishRequest

SKILL = Path(__file__).parents[1] / ".claude/skills/custom-order-design/SKILL.md"
EXAMPLE = re.compile(r"^```sh\n(.*?)^```", re.MULTILINE | re.DOTALL)
JOBS = ("photo-check", "generate", "edit", "classify", "samples", "print-file")
runner = CliRunner()


def finishes() -> dict[str, str]:
    """Every ``design finish`` example in the skill, keyed by the job the line before it
    names (``asking`` for the question)."""
    text = SKILL.read_text(encoding="utf-8")
    found: dict[str, str] = {}
    for match in EXAMPLE.finditer(text):
        command = match.group(1).strip()
        if not command.startswith("etsy-listings design finish"):
            continue
        heading = text[: match.start()].rstrip().rsplit("\n", 1)[-1]
        job = next((job for job in JOBS if f"`{job}`" in heading), None)
        found[job or ("asking" if "--asking" in command else heading)] = command
    return found


def sent(command: str, monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """The JSON body the CLI posts for ``command``."""
    bodies: list[dict[str, Any]] = []

    def answer(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/design-runs/4270811257-1/finish"
        bodies.append(json.loads(request.content))
        return httpx.Response(204)

    transport = httpx.MockTransport(answer)
    monkeypatch.setattr(
        design, "connect", lambda url: httpx.Client(base_url=url, transport=transport)
    )
    args = shlex.split(command.replace("RUN", "4270811257-1"))[1:]
    result = runner.invoke(app, args)
    assert result.exit_code == 0, result.output
    [body] = bodies
    return body


def test_the_skill_shows_how_every_job_ends_its_turn_and_how_to_ask() -> None:
    assert sorted(finishes()) == sorted([*JOBS, "asking"])


@pytest.mark.parametrize("job", [*JOBS, "asking"])
def test_each_example_sends_a_request_the_server_accepts(
    job: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    body = sent(finishes()[job], monkeypatch)

    said = DesignRunFinishRequest.model_validate(body)
    assert said.asking if job == "asking" else said.summary


def test_the_classify_example_carries_its_classification_and_change_notes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = sent(finishes()["classify"], monkeypatch)

    assert body["classification"] == "changes"
    assert body["change_notes"]


def test_a_classification_outside_the_four_is_refused() -> None:
    with pytest.raises(ValueError, match="classification"):
        DesignRunFinishRequest.model_validate({"summary": "x", "classification": "shipping"})


def test_the_skill_names_the_session_command() -> None:
    text = SKILL.read_text(encoding="utf-8")

    assert "etsy-listings design session RECEIPT" in text
    assert "design context RUN` at the start of every turn" in text
