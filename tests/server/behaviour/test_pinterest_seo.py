"""A listing's Pinterest SEO variants (plan, PR 12; technical design, *The CLI*, *Data model*;
spec, *Wording*): the ``pinterest-seo`` skill reads and replaces them through
``etsy-listings pinterest seo``, against the real API."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.pinterest.model import SeoVariant
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING
from tests.support.clients import FakeClients

THEN = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
runner = CliRunner()


@pytest.fixture
def workspace(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> Workspace:
    workspace = Workspace.discover(root_override=workspace_root)
    server = create_app(workspace, clients=FakeClients().factories())
    monkeypatch.setattr(pinterest_cli, "connect", lambda _url: TestClient(server))
    return workspace


def _variant(n: int, **fields: Any) -> dict[str, Any]:
    return {
        "title": f"Hiking Shirt for Trail Lovers {n}",
        "description": f"A retro mountain tee for hikers, take {n}.",
        "keywords": ["hiking shirt", "trail gift"],
        **fields,
    }


def _set(tmp_path: Path, variants: list[dict[str, Any]], listing: str = FIXTURE_LISTING) -> Any:
    file = tmp_path / "seo.json"
    file.write_bytes(json.dumps({"variants": variants}).encode("utf-8"))
    return runner.invoke(cli_app, ["pinterest", "seo", "set", listing, "--file", str(file)])


def _answer(result: Any) -> dict[str, Any]:
    body: dict[str, Any] = json.loads(result.stdout)
    return body


def test_seo_set_replaces_the_listing_s_variants_and_seo_show_reads_them(
    workspace: Workspace, tmp_path: Path
) -> None:
    store = PinterestStore(workspace)
    old = SeoVariant(id="old", title="Old", description="Old words", created_at=THEN, used_at=THEN)
    store.put_seo(FIXTURE_LISTING, (old,))

    result = _set(tmp_path, [_variant(1), _variant(2), _variant(3)])

    assert result.exit_code == 0, result.output
    answer = _answer(result)
    assert (answer["ok"], answer["errors"]) == (True, [])
    stored = store.seo(FIXTURE_LISTING)
    assert [v.title for v in stored] == [_variant(n)["title"] for n in (1, 2, 3)]
    assert all(v.used_at is None for v in stored)
    assert stored[0].keywords == ("hiking shirt", "trail gift")
    assert len({v.id for v in stored} | {"old"}) == 4  # fresh ids, never an old one again
    shown = runner.invoke(cli_app, ["pinterest", "seo", "show", FIXTURE_LISTING])
    assert shown.exit_code == 0, shown.output
    assert [v["id"] for v in _answer(shown)["variants"]] == [v.id for v in stored]


def test_seo_set_refuses_101_and_501_characters_and_keeps_the_old_variants(
    workspace: Workspace, tmp_path: Path
) -> None:
    store = PinterestStore(workspace)
    old = SeoVariant(id="old", title="Old", description="Old words", created_at=THEN)
    store.put_seo(FIXTURE_LISTING, (old,))
    fits = _variant(1, title="t" * 100, description="d" * 500)

    result = _set(
        tmp_path, [fits, _variant(2, title="t" * 101), _variant(3, description="d" * 501)]
    )

    assert result.exit_code == 1
    answer = _answer(result)
    assert answer["ok"] is False
    assert [error["field"] for error in answer["errors"]] == [
        "variants[2].title",
        "variants[3].description",
    ]
    assert "101" in answer["errors"][0]["message"]
    assert store.seo(FIXTURE_LISTING) == (old,)


def test_seo_set_takes_three_to_five_variants(workspace: Workspace, tmp_path: Path) -> None:
    two = _set(tmp_path, [_variant(1), _variant(2)])
    six = _set(tmp_path, [_variant(n) for n in range(1, 7)])
    blank = _set(tmp_path, [_variant(1, title=" "), _variant(2), _variant(3)])

    assert [error["field"] for error in _answer(two)["errors"]] == ["variants"]
    assert [error["field"] for error in _answer(six)["errors"]] == ["variants"]
    assert [error["field"] for error in _answer(blank)["errors"]] == ["variants[1].title"]
    assert PinterestStore(workspace).seo(FIXTURE_LISTING) == ()


def test_seo_refuses_a_listing_the_workspace_doesn_t_have(
    workspace: Workspace, tmp_path: Path
) -> None:
    shown = runner.invoke(cli_app, ["pinterest", "seo", "show", "no-such-listing"])
    set_ = _set(tmp_path, [_variant(1), _variant(2), _variant(3)], listing="no-such-listing")

    assert (shown.exit_code, set_.exit_code) == (1, 1)
    assert "no-such-listing" in shown.stderr
