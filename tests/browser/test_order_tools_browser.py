"""The order page's tools through the built SPA: the Design editor runs an edit against the
scripted T3 host and the new version becomes current."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.clients import FakeClients
from tests.support.orders import seed_custom_orders
from tests.support.print_files import FakeUpscaler
from tests.support.t3 import (
    LINK,
    JobAnswer,
    Turn,
    design_run_queue,
    key_design,
    name_t3_project,
    nothing_saved,
    turn_finished,
)

pytestmark = pytest.mark.browser

AGENT_WAIT_SECONDS = 60


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    seed_custom_orders(workspace_root)
    name_t3_project(workspace_root)
    return workspace_root


@pytest.fixture
def agent_may_finish() -> threading.Event:
    """Holds the scripted agent mid-run until the test has seen the editor working."""
    return threading.Event()


@pytest.fixture
def app_options(agent_may_finish: threading.Event) -> dict[str, Any]:
    """The design-run queue on a short interval, over a ``t3`` whose edit run saves one
    version through the agent API, as the skill would."""

    def jobs(workspace: Workspace) -> dict[str, JobAnswer]:
        def edit(run: str) -> Turn:
            agent_may_finish.wait(AGENT_WAIT_SECONDS)
            add_version(
                workspace,
                run,
                key_design(),
                AgentVersion("nano-banana-2.1", "Greener"),
                FakeUpscaler(),
            )
            return turn_finished({"summary": "Eyes greener; the rest kept.", "spend": 0.03})

        return {"edit": edit, "generate": nothing_saved}

    return {"clients": FakeClients().factories(), "timed_jobs": design_run_queue(jobs)}


def test_the_design_editor_runs_an_edit_and_its_version_becomes_current(
    page, calibrator_server: str, workspace_root: Path, agent_may_finish: threading.Event
) -> None:
    page.goto(f"{calibrator_server}/orders/{orders.REVISION}")
    page.get_by_role("heading", name=f"#{orders.REVISION}").wait_for()

    page.get_by_role("button", name="Refine Revision 1").click()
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
