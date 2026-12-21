"""Pinterest doubles: the render queue rendering on the caller's thread, so a test of the work
that queues a pin (``pin add``, fills, image changes) sees its image as soon as the call returns
(plan, PR 3); and the app options of a simulator with its seeded pin week, for browser tests
(plan, P5)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image

from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support.builders import set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.listings import applied

SHOP_ID = 67961328
HIKE = 4630158848
MOCKUP = ".cache/renders/take-a-hike/flat-lay-01/moss.png"


class SynchronousPinRenders(PinRenders):
    """Starts no thread: each submitted pin renders before ``submit`` returns."""

    def start(self) -> None:
        pass

    def submit(self, pin_id: str) -> None:
        self.render(pin_id)


def seeded_simulator_options(workspace_root: Path, tmp_path: Path) -> dict[str, Any]:
    """``create_app`` options for the simulator with its seeded, really rendered pin week
    (technical design, *Simulator and tests*)."""
    set_etsy_shop_id(workspace_root, SHOP_ID)
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    mockup = workspace_root / MOCKUP
    mockup.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (2048, 2048), (90, 110, 60)).save(mockup)
    page = tmp_path / "simulator.html"
    page.write_bytes(b"<!doctype html>")
    return {
        "clients": FakeClients(cli_host=ScriptedCliHost(installed={})).factories(),
        "simulator": SimulatorMode(base_url="http://localhost:8100", page=page, seed_pin_week=True),
        "pin_renders": SynchronousPinRenders(workspace),
    }
