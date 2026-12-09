"""The order page's tools through the built SPA: the Design editor runs an edit against the
scripted T3 host and the new version becomes current."""

from __future__ import annotations

import itertools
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
from tests.support.clients import FakeClients
from tests.support.orders import seed_custom_orders
from tests.support.t3 import LINK, DesignAgent, key_design, turn_finished

pytestmark = pytest.mark.browser

AGENT_WAIT_SECONDS = 60


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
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
            return turn_finished({"summary": "Eyes greener; the rest kept.", "spend": 0.03})

        def untouched(_run: str) -> Any:
            """The seeded Generating order's run, which this test leaves alone."""
            return turn_finished({"summary": "Nothing saved."})

        agent = DesignAgent(workspace, {"edit": edit, "generate": untouched})
        runs = DesignRuns(
            workspace,
            T3Client(agent.host()),
            delays=lambda: itertools.repeat(0.05),
            idle_grace=0,
        )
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
    # The Next card behind the editor links the order's thread once the run's turn is in it;
    # the open dialog leaves the page inert, so it's found by CSS, not by role.
    session = page.locator(".ox-next a", has_text="Open agent session")
    session.wait_for(state="attached", timeout=20_000)
    assert session.get_attribute("href") == LINK
    agent_may_finish.set()

    editor.get_by_role("img", name="Revision 2", exact=True).wait_for()
    editor.get_by_role("button", name="Run design agent").wait_for()
    order = OrderStore(Workspace.discover(root_override=workspace_root)).require_custom(
        orders.REVISION
    )
    assert (order.status, order.current_version) == ("awaiting_review", "v4")
    editor.get_by_role("button", name="Done").click()
    page.get_by_text("Eyes greener; the rest kept.", exact=False).wait_for()
