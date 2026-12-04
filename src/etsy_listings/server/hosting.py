"""Serve the workspace's HTTP app in the foreground for ``etsy-listings ui``,
with uvicorn on the main thread, where it owns Ctrl-C.

Shutdown runs the ASGI lifespan with no timeout, so a queued run is cancelled,
a plan run stops at its next boundary and an apply run finishes its stage."""

from __future__ import annotations

import os

import uvicorn

from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.orders.t3_project import SERVER_VAR
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app


def serve(
    workspace: Workspace,
    *,
    host: str = "0.0.0.0",
    port: int = 8000,
) -> None:
    # Design runs' briefs name this server, so a run reaches the server that started it.
    os.environ[SERVER_VAR] = f"http://127.0.0.1:{port}"
    uvicorn.run(create_app(workspace, timed_jobs=custom_design_jobs), host=host, port=port)
