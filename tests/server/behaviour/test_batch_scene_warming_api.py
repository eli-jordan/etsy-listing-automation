"""A batch's pictures are drawn before the seller goes from listing to listing."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application import scene_previews
from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app as app_module
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batch_review import LISTING_TEMPLATE, PLAIN, seed_review_batch
from tests.support.batches import png
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    seed_prompts(workspace_root)
    return seed_review_batch(workspace_root)


@pytest.fixture
def workspace(workspace_root: Path, batch: Batch) -> Workspace:
    """Opened after ``batch`` has rewritten its settings, which a workspace reads once."""
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace) -> Iterator[TestClient]:
    """Without its lifespan, so of the background workers only the warmer runs."""
    app = create_app(
        workspace,
        seo_provider_factory=lambda _workspace, _ai: [ChainProvider()],
        clients=FakeClients(etsy_market=seeded_market()).factories(),
    )
    app.state.services.scene_warmer.start()
    yield TestClient(app)
    app.state.services.scene_warmer.stop()


def _warmed(client: TestClient) -> None:
    assert client.app.state.services.scene_warmer.wait_idle(timeout=60)  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp


def _mockups(client: TestClient, name: str) -> list[dict[str, str]]:
    """Each gallery mockup's address parameters."""
    media = client.get(f"/api/listings/{name}").json()["media"]
    asked = ("id", "template", "colour")
    return [
        {key: entry[key] for key in asked if entry[key] is not None}
        for entry in media
        if isinstance(entry, dict)
    ]


def _ask_for_every_picture(
    client: TestClient, names: list[str], monkeypatch: pytest.MonkeyPatch
) -> int:
    """How many there were. Composing any of them now fails."""

    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("composed a scene the warmer had not drawn")

    monkeypatch.setattr(scene_previews, "compose_preview", refuse)
    pictures = [
        (name, {**mockup, "scale": scale})
        for name in names
        for mockup in _mockups(client, name)
        for scale in ("tile", "editor", "full")
    ]
    for name, picture in pictures:
        shown = client.get(f"/api/listings/{name}/scene-preview", params=picture)
        assert shown.status_code == 200, shown.text
    return len(pictures)


def test_a_confirmed_batchs_pictures_are_drawn_before_they_are_asked_for(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    size = PLAIN.design("").size
    files = [("files", (f"new-{n}.png", png(n, size=size), "image/png")) for n in range(2)]
    staged = client.post(
        "/api/staging", data={"listing_template": LISTING_TEMPLATE}, files=files
    ).json()
    made: dict[str, Any] = client.post(f"/api/staging/{staged['id']}/confirm").json()
    _warmed(client)

    names = [row["name"] for row in made["rows"]]
    assert names == ["new-0", "new-1"]
    assert _ask_for_every_picture(client, names, monkeypatch) == 2 * 12 * 3


def test_a_retried_rows_pictures_are_drawn_too(
    client: TestClient, workspace: Workspace, batch: Batch, monkeypatch: pytest.MonkeyPatch
) -> None:
    batch.rows[4].ai = "failed"
    BatchStore(workspace).save(batch)

    retried = client.post(f"/api/batches/{batch.id}/rows/{batch.rows[4].id}/retry")
    assert retried.status_code == 200, retried.text
    _warmed(client)

    assert _ask_for_every_picture(client, [batch.rows[4].name], monkeypatch) == 12 * 3


@pytest.fixture
def drawn(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, ...]]:
    """Each scene the warmer draws, by its listing, template and colour."""
    scenes: list[tuple[str, ...]] = []
    monkeypatch.setattr(app_module, "warm_scene", lambda _w, *scene: scenes.append(scene[:3]))
    return scenes


def _read_the_review(client: TestClient, batch: Batch) -> None:
    assert client.get(f"/api/batches/{batch.id}/review").status_code == 200
    _warmed(client)


def test_opening_the_review_draws_the_waiting_listings_first(
    client: TestClient, batch: Batch, drawn: list[tuple[str, ...]]
) -> None:
    _read_the_review(client, batch)

    names = [row.name for row in batch.rows]
    assert list(dict.fromkeys(name for name, *_ in drawn)) == [*names[3:], *names[:3]]


def test_reading_the_review_again_draws_only_the_listing_whose_pictures_changed(
    client: TestClient, workspace_root: Path, batch: Batch, drawn: list[tuple[str, ...]]
) -> None:
    _read_the_review(client, batch)
    assert len(drawn) == len(set(drawn)) == 9 * 12 + 17
    _read_the_review(client, batch)
    assert len(drawn) == 9 * 12 + 17
    drawn.clear()

    box = [{"x": x, "y": y} for x, y in ((10, 10), (40, 10), (40, 46), (10, 46))]
    moved = {"woman-at-a-cafe": {"bounding_box": box}}
    edit_listing(workspace_root, "lake-days", template_positions=moved)
    _read_the_review(client, batch)

    assert {name for name, *_ in drawn} == {"lake-days"}
