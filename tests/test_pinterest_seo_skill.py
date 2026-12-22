"""The pinterest-seo skill's example: the command the CLI takes and its file, a set of variants
the app stores (technical design, *The agent skills*; plan, PR 12)."""

from __future__ import annotations

import json
import re
import shlex
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from typer.testing import CliRunner

from etsy_listings.cli import pinterest
from etsy_listings.cli.app import app
from etsy_listings.core.application.pinterest import seo
from etsy_listings.core.application.pinterest.seo import SeoVariants
from etsy_listings.core.workspace.workspace import Workspace

SKILL = Path(__file__).parents[1] / ".claude/skills/pinterest-seo/SKILL.md"
EXAMPLE = re.compile(r"^ *```(sh|json)\n(.*?)^ *```", re.MULTILINE | re.DOTALL)
runner = CliRunner()


def _examples() -> dict[str, str]:
    text = SKILL.read_text(encoding="utf-8")
    found = [(m.group(1), m.group(2).strip()) for m in EXAMPLE.finditer(text)]
    assert [kind for kind, _ in found] == ["sh", "json"]
    return dict(found)


def test_the_example_command_sends_its_file_to_the_seo_route(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    examples = _examples()
    argv = shlex.split(examples["sh"])
    monkeypatch.chdir(tmp_path)
    (tmp_path / argv[argv.index("--file") + 1]).write_bytes(examples["json"].encode("utf-8"))
    sent: list[tuple[str, str, Any]] = []

    def answer(request: httpx.Request) -> httpx.Response:
        sent.append((request.method, request.url.path, json.loads(request.content)))
        return httpx.Response(200, json={"ok": True, "listing": argv[4], "variants": []})

    monkeypatch.setattr(
        pinterest,
        "connect",
        lambda url: httpx.Client(base_url=url, transport=httpx.MockTransport(answer)),
    )

    result = runner.invoke(app, argv[1:])

    assert result.exit_code == 0, result.output
    [(method, path, body)] = sent
    assert (method, path) == ("PUT", "/api/pinterest/seo/take-a-hike")
    SeoVariants.model_validate(body)


def test_the_example_variants_are_ones_the_app_stores(workspace_root: Path) -> None:
    variants = SeoVariants.model_validate_json(_examples()["json"])
    workspace = Workspace.discover(root_override=workspace_root)

    answer = seo.replace(workspace, "take-a-hike", variants, now=datetime.now(UTC))

    assert (answer.ok, answer.errors) == (True, ())
