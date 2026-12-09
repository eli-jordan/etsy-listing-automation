"""Text and YAML golden files, regenerated with ``--update-goldens`` after reading the diff.

A missing golden is written from the run and fails the test, so a new golden is always
reviewed before it is trusted."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml


def _wrote(golden: Path, text: str, *, update: bool) -> bool:
    """Writes ``golden`` when updating or when it is missing; answers whether it did."""
    if not update and golden.is_file():
        return False
    golden.parent.mkdir(parents=True, exist_ok=True)
    golden.write_bytes(text.encode("utf-8"))
    if not update:
        pytest.fail(f"no golden at {golden} -- wrote one. Review it, then re-run.")
    return True


def check_text(golden: Path, actual: str, *, update: bool) -> None:
    if not _wrote(golden, actual, update=update):
        assert actual == golden.read_text(encoding="utf-8")


def check_scenarios(golden: Path, actual: dict[str, Any], *, update: bool) -> None:
    """``actual`` maps each scenario's name to its JSON-ready output. A failure names the
    scenarios that changed and diffs only those."""
    text = yaml.safe_dump(actual, sort_keys=False, allow_unicode=True, width=100)
    if _wrote(golden, text, update=update):
        return
    expected: dict[str, Any] = yaml.safe_load(golden.read_text(encoding="utf-8"))
    changed = sorted(n for n in actual.keys() | expected.keys() if actual.get(n) != expected.get(n))
    assert {n: actual.get(n) for n in changed} == {n: expected.get(n) for n in changed}, (
        f"{golden.name}: {changed} changed. Run with --update-goldens and review the diff."
    )
