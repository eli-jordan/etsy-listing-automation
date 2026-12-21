"""A listing's Pinterest SEO variants (plan, PR 12; technical design, *The CLI*, *Data model*;
spec, *Wording*): the ``pinterest-seo`` skill reads and replaces them through
``etsy-listings pinterest seo``, against the real API."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.pinterest.model import MockupSource, Pin, PinStatus, PinWeek, SeoVariant
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING
from tests.support.clients import FakeClients

THEN = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
runner = CliRunner()


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    server = create_app(workspace, clients=FakeClients().factories())
    monkeypatch.setattr(pinterest_cli, "connect", lambda _url: TestClient(server))
    return TestClient(server)


@pytest.fixture(autouse=True)
def _cli(client: TestClient) -> None:
    """Every ``etsy-listings pinterest`` call reaches the test's app."""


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


def _pin(workspace: Workspace, n: int, status: PinStatus, variant: str) -> str:
    week = date(2026, 12, 28)
    store = PinterestStore(workspace)
    if store.week(week) is None:
        store.put_week(PinWeek(id=week, status="ready", created_at=THEN))
    pin = Pin(
        id=f"{week.isoformat()}-{n}",
        week_id=week,
        slot_at=datetime(2026, 12, 28, 20, 0, tzinfo=UTC) + timedelta(days=n - 1),
        listing_name=FIXTURE_LISTING,
        status=status,
        pattern="mockup",
        source=MockupSource(mockup="m.png"),
        title="t",
        description="d",
        variant_id=variant,
        board="Shirts",
    )
    store.put_pin(pin)
    return pin.id


def test_seo_set_refuses_while_a_pin_not_yet_uploaded_holds_a_variant(
    workspace: Workspace, tmp_path: Path
) -> None:
    """Replacing it would leave that pin no keywords and no checked version (plan, PR 12)."""
    store = PinterestStore(workspace)
    held = tuple(
        SeoVariant(id=f"v{n}", title="t", description="d", created_at=THEN) for n in (1, 2, 3)
    )
    store.put_seo(FIXTURE_LISTING, held)
    pending = _pin(workspace, 1, "pending", "v1")
    skipped = _pin(workspace, 2, "skipped", "v2")
    _pin(workspace, 3, "uploading", "v3")  # uploaded: its variant is used, free to replace
    _pin(workspace, 4, "removed", "v1")

    refused = _set(tmp_path, [_variant(1), _variant(2), _variant(3)])

    assert refused.exit_code == 1
    assert refused.stdout == ""
    assert pending in refused.stderr
    assert skipped in refused.stderr
    assert store.seo(FIXTURE_LISTING) == held


def test_seo_set_replaces_variants_only_uploaded_pins_hold(
    workspace: Workspace, tmp_path: Path, client: TestClient
) -> None:
    store = PinterestStore(workspace)
    used = SeoVariant(id="v1", title="t", description="d", created_at=THEN, used_at=THEN)
    store.put_seo(FIXTURE_LISTING, (used,))
    for n, status in enumerate(("uploading", "scheduled", "posted", "dropped"), start=1):
        _pin(workspace, n, status, "v1")

    result = _set(tmp_path, [_variant(1), _variant(2), _variant(3)])
    again = client.put(
        f"/api/pinterest/seo/{FIXTURE_LISTING}",
        json={"variants": [_variant(1), _variant(2), _variant(3)]},
    )

    assert result.exit_code == 0, result.output
    assert again.status_code == 200
    _pin(workspace, 5, "approved", store.seo(FIXTURE_LISTING)[0].id)
    held = client.put(
        f"/api/pinterest/seo/{FIXTURE_LISTING}",
        json={"variants": [_variant(1), _variant(2), _variant(3)]},
    )
    assert held.status_code == 409
    assert "2026-12-28-5" in held.json()["detail"]
