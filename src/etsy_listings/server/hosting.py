"""Serve the workspace's HTTP app in the foreground for ``etsy-listings ui``,
with uvicorn on the main thread, where it owns Ctrl-C.

Shutdown runs the ASGI lifespan with no timeout, so a queued run is cancelled,
a plan run stops at its next boundary and an apply run finishes its stage."""

from __future__ import annotations

import os

import uvicorn

from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.orders.t3_project import SERVER_VAR
from etsy_listings.core.application.simulator.clients import local_only_context, simulator_clients
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import SIMULATOR_PAGE, create_app
from etsy_listings.server.api.simulator import SimulatorMode

SIMULATOR_HOST = "127.0.0.1"


def serve(
    workspace: Workspace,
    *,
    host: str = "0.0.0.0",
    port: int = 8000,
) -> None:
    # Design runs' briefs name this server, so a run reaches the server that started it.
    os.environ[SERVER_VAR] = f"http://127.0.0.1:{port}"
    uvicorn.run(create_app(workspace, timed_jobs=server_jobs), host=host, port=port)


def serve_simulator(workspace: Workspace, *, port: int, host: str = SIMULATOR_HOST) -> None:
    """The buyer simulator: this machine only unless ``host`` says otherwise (``0.0.0.0`` for
    a phone on the network), fake Etsy and Printify kept in ``workspace``, the real timed jobs,
    and deploys that never reach the shop."""
    base_url = f"http://localhost:{port}"
    os.environ[SERVER_VAR] = f"http://{SIMULATOR_HOST}:{port}"
    app = create_app(
        workspace,
        clients=simulator_clients(workspace.root, base_url),
        context_factory=local_only_context,
        timed_jobs=server_jobs,
        simulator=SimulatorMode(base_url=base_url, page=SIMULATOR_PAGE),
    )
    uvicorn.run(app, host=host, port=port)
