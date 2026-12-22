"""An order's mockups are drawn in the background, so the order page's own addresses for them
are answered without composing anything."""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.scene_warming import SceneWarmer
from etsy_listings.core.application.simulator.clients import simulator_clients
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
