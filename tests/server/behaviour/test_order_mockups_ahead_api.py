"""An order's mockups are drawn in the background, so the order page's own addresses for them
are answered without composing anything."""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.application import scene_previews
from etsy_listings.core.application.scene_warming import SceneWarmer
from etsy_listings.core.application.simulator.clients import simulator_clients
from etsy_listings.core.preparation import scenes
from etsy_listings.core.preparation.scene_cache import PIXEL_DIGESTS
from etsy_listings.core.render.positions import Pose, compose
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import scene_responses
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.app_state import Services
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support import orders
from tests.support.builders import FIXTURE_LISTING
from tests.support.clients import FakeClients
from tests.support.marigold import PreparationRuntime, marigold_template, prepare_template
from tests.support.scenes import expected_scene
from tests.support.simulator import deployed_custom_listing
from tests.support.t3 import key_design

DRAWN = 60.0


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return orders.seed_custom_orders(workspace_root)


def _app(workspace: Workspace) -> TestClient:
    clients = FakeClients().factories()
    return TestClient(
        create_app(workspace, clients=clients, preparation_runtime=PreparationRuntime())
    )


@pytest.fixture
def client(workspace: Workspace) -> Iterator[TestClient]:
    """The running app, which has drawn what it draws when it starts."""
    with _app(workspace) as client:
        _drawn(client)
        yield client


def _services(client: TestClient) -> Services:
    services: Services = client.app.state.services  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp
    return services


def _drawn(client: TestClient) -> None:
    warmer: SceneWarmer = _services(client).scene_warmer
    assert warmer.wait_idle(timeout=DRAWN)


def _save_version(client: TestClient, workspace: Workspace) -> str:
    run = orders.order_run(
        workspace, orders.PICK, job="edit", at=datetime.now(UTC), state="running"
    )
    response = client.post(
        f"/api/design-runs/{run.id}/versions",
        files={"image": ("design.png", key_design(), "image/png")},
        data={"model": "nano-banana-2.1", "verdict": "Likeness ok"},
    )
    assert response.status_code == 201, response.text
    saved: str = response.json()["id"]
    return saved


def _mockup_addresses(client: TestClient, receipt: int) -> list[dict[str, str]]:
    """Every mockup the order page asks for, as its ``versionUrls.ts`` builds each address:
    the picture on the page, then the one its lightbox opens."""
    custom: dict[str, Any] = client.get(f"/api/orders/{receipt}").json()["custom"]
    choice = custom["order"]["mockup"] or custom["listing_mockup"]
    found = []
    for version in custom["order"]["versions"]:
        address = {
            "design": f"orders/{receipt}/versions/{version['id']}.png",
            "template": choice["template"],
            "colour": custom["colour_slug"],
            "v": version["made_at"],
        }
        if choice["position"] is not None:
            address["position"] = json.dumps(choice["position"], separators=(",", ":"))
        found += [{**address, "scale": "editor"}, address]
    return found


def _refuse_to_compose(patch: pytest.MonkeyPatch) -> None:
    def refuse(*_args: object, **_options: object) -> None:
        raise AssertionError("composed a mockup that should have been drawn ahead")

    patch.setattr(scene_responses, "remembered_scene", refuse)
    patch.setattr(scene_responses, "saved_scene", refuse)


def _answered_as_drawn(
    client: TestClient, receipt: int, patch: pytest.MonkeyPatch
) -> dict[str, bytes]:
    """Each of the order's mockups at full size by its design, all answered from the cache."""
    full: dict[str, bytes] = {}
    with patch.context() as refusing:
        _refuse_to_compose(refusing)
        for address in _mockup_addresses(client, receipt):
            response = client.get("/api/mockup-preview", params=address)
            assert response.status_code == 200, response.text
            if "scale" not in address:
                full[address["design"]] = response.content
    return full


def _moved(workspace: Workspace, template: str) -> tuple[dict[str, object], Any]:
    box = compose(
        template_state(workspace, template).require().bounding_box,
        Pose(scale=0.9, offset_x=-0.06, rotation=10),
    )
    return {"bounding_box": [point.model_dump() for point in box]}, box


def _set_mockup(client: TestClient, receipt: int, mockup: dict[str, object]) -> None:
    response = client.put(f"/api/orders/{receipt}/mockup", json=mockup)
    assert response.status_code == 200, response.text


def test_a_saved_versions_mockup_is_drawn_before_the_page_asks(
    client: TestClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    version = _save_version(client, workspace)
    _drawn(client)

    pictures = _answered_as_drawn(client, orders.PICK, monkeypatch)

    design = f"orders/{orders.PICK}/versions/{version}.png"
    assert pictures[design] == expected_scene(
        workspace.root, orders.TEMPLATE, "ivory", {"ivory": design}
    )


def test_saving_a_version_does_not_wait_for_its_drawing(
    client: TestClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The version is stored and answered while the drawing waits behind a backup."""
    gate = _services(client).job_gate
    gate.pause()
    _save_version(client, workspace)
    assert not _services(client).scene_warmer.wait_idle(timeout=0.2)

    gate.resume()
    _drawn(client)

    assert len(_answered_as_drawn(client, orders.PICK, monkeypatch)) == 3


def test_the_simulators_stand_in_design_is_drawn_ahead_like_an_agents(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A purchase that skips its design is answered while the drawing waits behind a backup."""
    address = "http://localhost:8100"
    app = create_app(
        deployed_custom_listing(workspace_root),
        clients=simulator_clients(workspace_root, address),
        simulator=SimulatorMode(base_url=address, page=workspace_root / "simulator.html"),
    )
    form = {"listing": FIXTURE_LISTING, "buyer": "Sam", "country": "US", "size": "M"}
    with TestClient(app) as client:
        _drawn(client)
        gate = _services(client).job_gate
        gate.pause()
        bought = client.post(
            "/api/simulator/purchases", data={**form, "colour": "Black", "skip_design": "true"}
        )
        assert bought.status_code == 200, bought.text
        assert not _services(client).scene_warmer.wait_idle(timeout=0.2)

        gate.resume()
        _drawn(client)

        assert len(_answered_as_drawn(client, bought.json()["receipt"], monkeypatch)) == 1


def test_a_moved_mockup_is_drawn_again_where_it_was_moved_to(
    client: TestClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    position, box = _moved(workspace, orders.TEMPLATE)

    _set_mockup(client, orders.PICK, {"template": orders.TEMPLATE, "position": position})
    _drawn(client)

    design = f"orders/{orders.PICK}/versions/v2.png"
    assert _answered_as_drawn(client, orders.PICK, monkeypatch)[design] == expected_scene(
        workspace.root, orders.TEMPLATE, "ivory", {"ivory": design}, boxes={None: box}
    )


def test_a_mockup_reset_to_the_listings_is_drawn_again(
    client: TestClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    _set_mockup(client, orders.PICK, {"template": "colour-chart-01"})
    version = _save_version(client, workspace)
    _drawn(client)

    assert client.delete(f"/api/orders/{orders.PICK}/mockup").status_code == 200
    _drawn(client)

    assert f"orders/{orders.PICK}/versions/{version}.png" in _answered_as_drawn(
        client, orders.PICK, monkeypatch
    )


def test_a_moved_mockup_on_a_prepared_template_keeps_the_fit_it_was_drawn_with(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The warmer removes the fits nothing uses once it has drawn; without its fit the page's
    picture would be fitted again."""
    marigold_template(workspace.root)
    prepare_template(workspace)
    position, _ = _moved(workspace, "shirt")
    with _app(workspace) as client:
        _set_mockup(client, orders.PICK, {"template": "shirt", "position": position})
        _drawn(client)

        assert len(_answered_as_drawn(client, orders.PICK, monkeypatch)) == 2


def _restarted() -> None:
    """What a process forgets."""
    PIXEL_DIGESTS.clear()
    scene_responses._WEBP_CACHE.clear()


def test_a_version_not_drawn_before_a_restart_is_drawn_after_it(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _app(workspace) as stopped:
        _services(stopped).job_gate.pause()
        _save_version(stopped, workspace)
    _restarted()

    with _app(workspace) as client:
        _drawn(client)

        assert len(_answered_as_drawn(client, orders.PICK, monkeypatch)) == 3


def test_a_start_draws_only_orders_that_need_the_seller(workspace: Workspace) -> None:
    """The order whose proof is with the buyer waits for its page to be opened."""
    with _app(workspace) as client:
        _drawn(client)

    drawn = {path.read_bytes() for path in workspace.scene_cache_dir().rglob("*") if path.is_file()}
    assert drawn == {
        expected_scene(workspace.root, orders.TEMPLATE, "ivory", {"ivory": design})
        for design in (f"orders/{orders.PICK}/versions/{n}.png" for n in ("v1", "v2"))
    }


def test_a_start_reads_no_design_it_has_already_drawn(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    with _app(workspace) as client:
        _drawn(client)
    _restarted()
    read: list[Path] = []
    decode = PIXEL_DIGESTS.decode_design
    monkeypatch.setattr(
        PIXEL_DIGESTS, "decode_design", lambda path, *load: read.append(path) or decode(path, *load)
    )

    with _app(workspace) as client:
        _drawn(client)

    assert [path for path in read if path.parent.parent.name == str(orders.PICK)] == []


@pytest.fixture
def large_photo(workspace: Workspace) -> None:
    """A shirt's photo larger than the page shows it, as a seller's are."""
    path = workspace.scene_photo(orders.TEMPLATE, "ivory").path
    with Image.open(path) as photo:
        larger = photo.resize((photo.width * 3, photo.height * 3))
    larger.save(path)


class Drawings:
    """Every mockup composed, by its design and size. The first after ``hold_the_next``
    stays unfinished until ``release``."""

    def __init__(self, patch: pytest.MonkeyPatch) -> None:
        self.made: list[tuple[str, str]] = []
        self.held = threading.Event()
        self.another = threading.Event()
        self.release = threading.Event()
        self._hold = self._then_fail = False
        self._compose = scene_previews.compose_preview
        patch.setattr(scene_previews, "compose_preview", self._draw)

    def hold_the_next(self, *, then_fail: bool = False) -> None:
        self.made.clear()
        self._hold, self._then_fail = True, then_fail

    def of(self, version: str) -> list[str]:
        return [size for name, size in self.made if name == version]

    def _draw(self, scene: Any, *, scale: float, **parts: Any) -> Any:
        self.made.append((scene.designs[0].stem, "page" if scale < 1 else "full"))
        if self._hold:
            self._hold = False
            self.held.set()
            assert self.release.wait(DRAWN)
            if self._then_fail:
                raise OSError("the first drawing broke")
        elif self.held.is_set():
            self.another.set()
        return self._compose(scene, scale=scale, **parts)


@pytest.fixture
def drawings(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[Drawings]:
    drawings = Drawings(monkeypatch)
    yield drawings
    drawings.release.set()


@pytest.fixture
def page() -> Iterator[ThreadPoolExecutor]:
    """The open order's own requests, beside the test's."""
    with ThreadPoolExecutor() as pool:
        yield pool


def _on_page(client: TestClient, version: str) -> dict[str, str]:
    """The address of the version's picture as the open order shows it."""
    design = f"orders/{orders.PICK}/versions/{version}.png"
    addresses = _mockup_addresses(client, orders.PICK)
    return next(a for a in addresses if a["design"] == design and "scale" in a)


def _asked(page: ThreadPoolExecutor, client: TestClient, address: dict[str, str]) -> Future[Any]:
    return page.submit(client.get, "/api/mockup-preview", params=address)


A_MOMENT = 0.5
"""Long enough for a second drawing to begin, if one is going to."""


@pytest.mark.usefixtures("large_photo")
@pytest.mark.parametrize("first", ["the app", "the page"])
def test_a_page_and_the_app_drawing_the_same_mockup_at_once_draw_it_once(
    client: TestClient,
    workspace: Workspace,
    drawings: Drawings,
    page: ThreadPoolExecutor,
    first: str,
) -> None:
    gate = _services(client).job_gate
    gate.pause()
    version = _save_version(client, workspace)
    address = _on_page(client, version)
    drawings.hold_the_next()

    if first == "the app":
        gate.resume()
        assert drawings.held.wait(DRAWN)
        asked = _asked(page, client, address)
    else:
        asked = _asked(page, client, address)
        assert drawings.held.wait(DRAWN)
        gate.resume()
    drawings.another.wait(A_MOMENT)
    assert drawings.of(version) == ["page"]
    assert not asked.done()
    drawings.release.set()

    assert asked.result(DRAWN).status_code == 200
    _drawn(client)
    assert drawings.of(version) == ["page", "full"]
    assert client.get("/api/mockup-preview", params=address).content == asked.result().content


@pytest.mark.usefixtures("large_photo")
def test_a_page_waiting_for_a_drawing_that_breaks_draws_its_own(
    client: TestClient, workspace: Workspace, drawings: Drawings, page: ThreadPoolExecutor
) -> None:
    gate = _services(client).job_gate
    gate.pause()
    version = _save_version(client, workspace)
    address = _on_page(client, version)
    drawings.hold_the_next(then_fail=True)
    gate.resume()
    assert drawings.held.wait(DRAWN)

    asked = _asked(page, client, address)
    drawings.another.wait(A_MOMENT)
    assert not asked.done()
    drawings.release.set()

    assert asked.result(DRAWN).status_code == 200
    assert drawings.of(version) == ["page", "page"]


@pytest.mark.usefixtures("large_photo")
def test_a_page_does_not_wait_for_the_other_mockups_the_app_has_to_draw(
    client: TestClient, workspace: Workspace, drawings: Drawings, page: ThreadPoolExecutor
) -> None:
    gate = _services(client).job_gate
    gate.pause()
    first, second = (_save_version(client, workspace) for _ in range(2))
    address = _on_page(client, second)
    drawings.hold_the_next()
    gate.resume()
    assert drawings.held.wait(DRAWN)
    assert drawings.made == [(first, "page")]

    assert _asked(page, client, address).result(DRAWN).status_code == 200

    assert drawings.made == [(first, "page"), (second, "page")]


@pytest.mark.usefixtures("large_photo")
def test_a_page_does_not_wait_for_the_large_picture_of_its_own_mockup(
    client: TestClient, workspace: Workspace, drawings: Drawings, page: ThreadPoolExecutor
) -> None:
    """The app draws the one the lightbox opens after the one on the page."""
    gate = _services(client).job_gate
    gate.pause()
    version = _save_version(client, workspace)
    address = _on_page(client, version)
    shown = client.get("/api/mockup-preview", params=address)
    drawings.hold_the_next()
    gate.resume()
    assert drawings.held.wait(DRAWN)

    again = _asked(page, client, address).result(DRAWN)

    assert again.content == shown.content
    assert drawings.of(version) == ["full"]


def test_a_page_and_the_app_draw_a_mockup_on_a_prepared_template_once(
    workspace: Workspace, page: ThreadPoolExecutor, monkeypatch: pytest.MonkeyPatch
) -> None:
    """There the picture on the page is made from the full one."""
    marigold_template(workspace.root)
    prepare_template(workspace)
    render = scenes.render_marigold_scene
    held, another, release = threading.Event(), threading.Event(), threading.Event()
    drawn: list[int] = []

    def drawing(*args: Any, **options: Any) -> Any:
        drawn.append(1)
        (another if held.is_set() else held).set()
        assert release.wait(DRAWN)
        return render(*args, **options)

    with _app(workspace) as client:
        _set_mockup(client, orders.PICK, {"template": "shirt"})
        _drawn(client)
        gate = _services(client).job_gate
        gate.pause()
        address = _on_page(client, _save_version(client, workspace))
        monkeypatch.setattr(scenes, "render_marigold_scene", drawing)
        gate.resume()
        assert held.wait(DRAWN)
        asked = _asked(page, client, address)
        another.wait(A_MOMENT)
        release.set()

        assert asked.result(DRAWN).status_code == 200
        _drawn(client)

    assert len(drawn) == 1
