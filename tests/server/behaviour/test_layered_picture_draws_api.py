"""How often a layered picture is drawn: once for what it shows, at either size, on every screen
and after a restart. Each draw is a render request to the fake worker (P6)."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from etsy_listings.core.layers.images import DrawableLayers
from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import copy_listing, edit_listing, write_design
from tests.support.clients import FakeClients
from tests.support.layer_doubles import INSPECTED, answer, calls

ENTRY = "flat-lay-01-ivory"
LEAD = {
    "id": ENTRY,
    "template": "flat-lay-01",
    "colour": "ivory",
    "layers": f"./layers/{ENTRY}.yaml",
}
TEXT = b"layers:\n- {id: el_1, type: text, text: Hi}\n"
BADGED = TEXT + b"- {id: inst_1, type: component, component: badge, x: 1, y: 1}\n"
DRAWN_FILES = {"srcs": ["common-media/paw.png"], "fonts": [{"family": "Caveat", "weight": 400}]}


def _write(root: Path, relative: str, data: bytes) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _layers(root: Path, data: bytes, listing: str = LISTING) -> None:
    _write(root, f"listings/{listing}/layers/{ENTRY}.yaml", data)


def _component(root: Path, name: str) -> None:
    badge = f"name: {name}\nsize: [400, 400]\nelements: []\n"
    _write(root, "graphic-components/badge.yaml", badge.encode())


def _field(root: Path, value: str) -> None:
    edit_listing(root, fields={"tagline": {"label": "Tagline", "kind": "text", "value": value}})


@pytest.fixture
def root(workspace_root: Path, fake_layers: Path) -> Path:
    """One image drawing a component, a picture and a font."""
    edit_listing(workspace_root, media=[LEAD])
    _field(workspace_root, "Hi")
    _layers(workspace_root, BADGED)
    _component(workspace_root, "Badge")
    _write(workspace_root, "common-media/paw.png", b"paw-1")
    _write(workspace_root, ".cache/fonts/Caveat-400.ttf", b"font-1")
    answer(fake_layers, "issues", {**INSPECTED, "needs": DRAWN_FILES})
    return workspace_root


def _ask(
    client: TestClient, *, listing: str = LISTING, held: str | None = None, **params: str
) -> Response:
    asked = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "layers": "1"}
    headers = {} if held is None else {"If-None-Match": held}
    return client.get(
        f"/api/listings/{listing}/scene-preview", params={**asked, **params}, headers=headers
    )


def _restarted(root: Path, fake_clients: FakeClients) -> TestClient:
    PIXEL_DIGESTS.clear()
    workspace = Workspace.discover(root_override=root)
    return TestClient(create_app(workspace, clients=fake_clients.factories()))


@pytest.mark.parametrize("scale", ["editor", "full"])
def test_a_browser_holding_the_picture_is_told_so_without_drawing_it(
    client: TestClient, root: Path, fake_layers: Path, scale: str
) -> None:
    shown = _ask(client, scale=scale)
    cache = Workspace.discover(root_override=root).scene_cache_dir()
    for kept in cache.glob("*.png"):
        kept.unlink()

    again = _ask(client, scale=scale, held=shown.headers["etag"])

    assert (again.status_code, again.content) == (304, b"")
    assert again.headers["etag"] == shown.headers["etag"]
    assert calls(fake_layers).count("render") == 1


def test_one_drawing_serves_both_sizes_every_request_and_a_restarted_server(
    client: TestClient, root: Path, fake_layers: Path, fake_clients: FakeClients
) -> None:
    full = _ask(client, scale="full")
    editor = _ask(client, scale="editor")

    assert editor.headers["etag"] != full.headers["etag"]
    assert editor.headers["content-type"] == "image/webp"
    assert _ask(client, scale="editor").content == editor.content
    restarted = _ask(_restarted(root, fake_clients), scale="full")
    assert restarted.headers["etag"] == full.headers["etag"]
    assert restarted.content == full.content
    assert calls(fake_layers).count("render") == 1


CHANGES: dict[str, Callable[[Path], object]] = {
    "the layer file": lambda root: _layers(root, BADGED.replace(b"Hi", b"Bye")),
    "a component": lambda root: _component(root, "Star"),
    "a picture": lambda root: _write(root, "common-media/paw.png", b"paw-2"),
    "a font": lambda root: _write(root, ".cache/fonts/Caveat-400.ttf", b"font-2"),
    "the design": lambda root: write_design(root, (40, 40)),
}


@pytest.mark.parametrize("changed", list(CHANGES))
def test_a_change_to_what_it_shows_draws_it_again_once(
    client: TestClient, root: Path, fake_layers: Path, changed: str
) -> None:
    before = _ask(client).headers["etag"]

    CHANGES[changed](root)

    after = _ask(client, held=before)
    assert after.status_code == 200
    assert after.headers["etag"] != before
    assert _ask(client).headers["etag"] == after.headers["etag"]
    assert calls(fake_layers).count("render") == 2


def test_an_answer_of_the_listing_that_the_layers_show_draws_it_again(
    client: TestClient, root: Path, fake_layers: Path
) -> None:
    """The worker resolves the answer into the layers, so each answer is inspected afresh."""
    shown = [{**INSPECTED, "echo": False, "resolved": [{"text": text}]} for text in ("Hi", "Bye")]
    answer(fake_layers, "issues", *shown)
    before = _ask(client).headers["etag"]
    assert _ask(client).headers["etag"] == before

    _field(root, "Bye")

    assert _ask(client, held=before).status_code == 200
    assert calls(fake_layers).count("render") == 2


def test_another_edit_to_the_listing_does_not(
    client: TestClient, root: Path, fake_layers: Path
) -> None:
    before = _ask(client).headers["etag"]

    edit_listing(root, brief="Another brief")

    assert _ask(client, held=before).status_code == 304
    assert calls(fake_layers).count("render") == 1


def test_a_picture_replaced_while_it_is_drawn_is_not_kept_under_the_old_ones_identity(
    client: TestClient, root: Path, fake_layers: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    draw = DrawableLayers.draw

    def replaced_meanwhile(self: DrawableLayers, base: Path, target: Path) -> None:
        _write(root, "common-media/paw.png", b"paw-2")
        draw(self, base, target)

    with monkeypatch.context() as patched:
        patched.setattr(DrawableLayers, "draw", replaced_meanwhile)
        refused = _ask(client)
    assert refused.status_code == 422, refused.text
    assert "changed while they were drawn" in refused.json()["detail"]

    _write(root, "common-media/paw.png", b"paw-1")
    assert _ask(client).status_code == 200
    assert calls(fake_layers).count("render") == 2


CARDS = [f"card-{n:02}" for n in range(1, 21)]


def test_twenty_cards_draw_once_each_and_then_only_the_changed_one(
    client: TestClient, workspace_root: Path, fake_layers: Path, fake_clients: FakeClients
) -> None:
    for name in CARDS:
        copy_listing(workspace_root, name, media=[LEAD])
        _layers(workspace_root, f"layers:\n- {{id: t, type: text, text: {name}}}\n".encode(), name)

    def visit(browser: dict[str, str], server: TestClient = client) -> tuple[int, list[int]]:
        """The draws one look at every card takes, and each picture's status."""
        drawn = calls(fake_layers).count("render")
        statuses = []
        for name in CARDS:
            answered = _ask(server, listing=name, scale="editor", held=browser.get(name))
            browser[name] = answered.headers["etag"]
            statuses.append(answered.status_code)
        return calls(fake_layers).count("render") - drawn, statuses

    browser: dict[str, str] = {}
    assert visit(browser) == (20, [200] * 20)
    assert visit(browser) == (0, [304] * 20)
    assert visit({}) == (0, [200] * 20), "a browser holding nothing"
    assert visit(browser, _restarted(workspace_root, fake_clients)) == (0, [304] * 20)
    _layers(workspace_root, b"layers:\n- {id: t, type: text, text: changed}\n", CARDS[6])
    assert visit(browser) == (1, [200 if name == CARDS[6] else 304 for name in CARDS])
