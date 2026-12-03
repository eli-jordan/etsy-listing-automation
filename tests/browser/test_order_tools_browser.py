"""The order page's tools through the built SPA: the Design editor runs an edit against the
scripted T3 host and the new version becomes current. The `capture` journey only writes the
Design editor and Mockup review screenshots at 1280x800 (`CUSTOM_ORDERS_SCREENSHOT_DIR`), so
it is opt-in: `uv run pytest -m capture` runs it."""

from __future__ import annotations

import os
import threading
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.orders import BOARD, seed_custom_orders, use_folded_shirt_photos
from tests.support.t3 import LINK, T3_PATH, DesignAgent, key_design, t3_completed, t3_shown

pytestmark = pytest.mark.browser

AGENT_WAIT_SECONDS = 60


@pytest.fixture
def workspace_root(workspace_root: Path, request: pytest.FixtureRequest) -> Path:
    if request.node.get_closest_marker("capture"):
        use_folded_shirt_photos(workspace_root)
        seed_custom_orders(workspace_root, BOARD)
    else:
        seed_custom_orders(workspace_root)
    settings = workspace_root / "settings.yaml"
    document = (
        (yaml.safe_load(settings.read_text(encoding="utf-8")) or {}) if settings.exists() else {}
    )
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    settings.write_bytes(yaml.safe_dump(document).encode())
    return workspace_root


@pytest.fixture
def agent_may_finish() -> threading.Event:
    """Holds the scripted agent mid-run until the test has seen the editor working."""
    return threading.Event()


@pytest.fixture
def app_options(agent_may_finish: threading.Event) -> dict[str, Any]:
    """The design-run queue on a short interval, over a ``t3`` whose edit run saves one
    version through the agent API, as the skill would."""

    def timed_jobs(workspace: Workspace, _clients: ClientFactories) -> tuple[TimedJob, ...]:
        def edit(run: str) -> Any:
            agent_may_finish.wait(AGENT_WAIT_SECONDS)
            add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Greener"))
            return t3_completed({"summary": "Eyes greener; the rest kept.", "spend": 0.03})

        def untouched(_run: str) -> Any:
            """The seeded Generating order's run, which this test leaves alone."""
            return t3_completed({"summary": "Nothing saved."})

        agent = DesignAgent({"edit": edit, "generate": untouched})
        host = ScriptedCliHost(
            installed={"t3": T3_PATH},
            managed={("thread", "start"): agent},
            runs={("thread", "list"): agent.listed, ("thread", "show"): t3_shown()},
        )
        runs = DesignRuns(workspace, T3Client(host))
        return (TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),)

    return {"clients": FakeClients().factories(), "timed_jobs": timed_jobs}


def test_the_design_editor_runs_an_edit_and_its_version_becomes_current(
    page, calibrator_server: str, workspace_root: Path, agent_may_finish: threading.Event
) -> None:
    page.goto(f"{calibrator_server}/orders/{orders.REVISION}")
    page.get_by_role("heading", name=f"#{orders.REVISION}").wait_for()

    page.get_by_role("button", name="Edit design").click()
    editor = page.get_by_role("dialog", name="Design editor")
    notes = editor.get_by_label("Notes for the agent")
    assert notes.input_value() == "Can her eyes be greener like the photo?"
    editor.get_by_role("button", name="Run design agent").click()

    editor.get_by_role("status", name="Design agent working").wait_for()
    # The Next card behind the editor offers the running run's session once the app finds its
    # thread; the open dialog leaves the page inert, so it's found by CSS, not by role.
    session = page.locator(".ox-next a", has_text="Open agent session")
    session.wait_for(state="attached", timeout=20_000)
    assert session.get_attribute("href") == LINK
    agent_may_finish.set()

    editor.get_by_role("img", name="Revision 2", exact=True).wait_for()
    editor.get_by_role("button", name="Run design agent").wait_for()
    order = OrderStore(Workspace.discover(root_override=workspace_root)).require(orders.REVISION)
    assert (order.status, order.current_version) == ("awaiting_review", "v4")
    editor.get_by_role("button", name="Done").click()
    page.get_by_text("Eyes greener; the rest kept.", exact=False).wait_for()


@pytest.mark.capture
def test_capture_order_tool_dialogs(browser_type, calibrator_server: str, tmp_path: Path) -> None:
    destination = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    destination.mkdir(parents=True, exist_ok=True)
    # Reduced motion skips the dialog's opening fade, which would show the page through it.
    context = browser_type.new_context(
        viewport={"width": 1280, "height": 800}, reduced_motion="reduce"
    )
    page = context.new_page()
    for name, receipt, pill in (
        ("order-design-editor", orders.REVISION, "Edit design"),
        ("order-mockup", orders.PICK, "Edit mockup"),
    ):
        page.goto(f"{calibrator_server}/orders/{receipt}")
        page.get_by_role("heading", level=1).wait_for()
        page.get_by_role("button", name=pill).click()
        page.get_by_role("dialog").wait_for()
        # The order page holds its event stream open, so the network never goes idle.
        page.wait_for_function("[...document.images].every((image) => image.complete)")
        page.screenshot(path=str(destination / f"{name}.png"))
    context.close()
