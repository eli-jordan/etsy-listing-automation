"""`scripts/export_openapi.py`: the committed contract (ADR-0011) is what the
app exports, whether or not this checkout has a built SPA."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest
from scripts.export_openapi import CONTRACT, build_schema, render_schema

from etsy_listings.server.api import app as app_module


def _built_spa(root: Path) -> Path:
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<html></html>", encoding="utf-8")
    return root


def test_export_is_identical_with_or_without_a_built_spa(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(app_module, "FRONTEND_DIST", _built_spa(tmp_path / "dist"))
    with_spa = build_schema()
    monkeypatch.setattr(app_module, "FRONTEND_DIST", tmp_path / "absent")
    without_spa = build_schema()

    assert with_spa == without_spa
    assert not any("full_path" in path for path in with_spa["paths"])


def test_the_committed_contract_is_the_current_export() -> None:
    assert CONTRACT.read_bytes() == render_schema(), (
        "docs/openapi.json is stale: run `uv run python scripts/export_openapi.py`, "
        "then `npm run gen:api` in src/ui"
    )


def test_the_export_uses_lf_on_every_platform() -> None:
    exported = render_schema()

    assert exported.endswith(b"\n")
    assert b"\r" not in exported


@pytest.mark.parametrize("autocrlf", ["true", "false"])
def test_a_fresh_checkout_preserves_the_lf_contract(autocrlf: str) -> None:
    checked_out = subprocess.check_output(
        [
            "git",
            "-c",
            f"core.autocrlf={autocrlf}",
            "cat-file",
            "--filters",
            "--path=docs/openapi.json",
            "HEAD:docs/openapi.json",
        ],
        cwd=CONTRACT.parent.parent,
    )

    assert b"\r" not in checked_out
