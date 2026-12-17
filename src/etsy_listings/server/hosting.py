"""Serve the workspace's HTTP app in the foreground for ``etsy-listings ui``,
with uvicorn on the main thread, where it owns Ctrl-C.

Shutdown runs the ASGI lifespan with no timeout, so a queued run is cancelled,
a plan run stops at its next boundary and an apply run finishes its stage."""

from __future__ import annotations

import os
from contextlib import AbstractContextManager, nullcontext
from pathlib import Path
from subprocess import SubprocessError

import uvicorn

from etsy_listings import __about__
from etsy_listings.core.ai.host import LOCAL_CLI_HOST, CliHost
from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.orders.t3_project import SERVER_VAR
from etsy_listings.core.application.simulator.clients import local_only_context, simulator_clients
from etsy_listings.core.push.sender import NoSender, WebPushSender
from etsy_listings.core.telemetry import Recorder, recording
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import SIMULATOR_PAGE, create_app
from etsy_listings.server.api.simulator import SimulatorMode
from etsy_listings.server.simulator_dev import serve_development

SIMULATOR_HOST = "127.0.0.1"
TELEMETRY_VAR = "ETSY_LISTINGS_TELEMETRY"
"""``off`` records no timings (ADR-0076)."""


def timings(
    workspace: Workspace, app: str, *, host: CliHost = LOCAL_CLI_HOST
) -> AbstractContextManager[object]:
    if os.environ.get(TELEMETRY_VAR, "").lower() == "off":
        return nullcontext()
    return recording(Recorder(workspace.telemetry_file(), app=app, version=_version(host)))


def _version(host: CliHost) -> str:
    """The checkout's commit, so timings can be compared across changes."""
    checkout = str(Path(__file__).parent)
    try:
        described = host.run(
            ["git", "-C", checkout, "describe", "--always", "--dirty", "--exclude=*"], timeout=10
        )
    except (OSError, SubprocessError):
        return __about__.VERSION
    return described.stdout.strip() or __about__.VERSION


def serve(
    workspace: Workspace,
    *,
    host: str = "0.0.0.0",
    port: int = 8000,
) -> None:
    # Design runs' briefs name this server, so a run reaches the server that started it.
    os.environ[SERVER_VAR] = f"http://127.0.0.1:{port}"
    app = create_app(workspace, timed_jobs=server_jobs, push_sender=WebPushSender(workspace))
    with timings(workspace, "server"):
        uvicorn.run(app, host=host, port=port)


def serve_simulator(
    workspace: Workspace,
    *,
    port: int,
    host: str = SIMULATOR_HOST,
    push: bool = False,
    static: bool = False,
) -> None:
    """The buyer simulator: this machine only unless ``host`` says otherwise (``0.0.0.0`` for
    a phone on the network), fake Etsy and Printify kept in ``workspace``, the real timed jobs,
    and deploys that never reach the shop. With ``push`` it sends real pushes to its own devices
    (its workspace has its own VAPID key and none of the live devices; plan, P5), for trying
    them on the phone through the simulator's own HTTPS port."""
    base_url = f"http://localhost:{port}"
    os.environ[SERVER_VAR] = f"http://{SIMULATOR_HOST}:{port}"
    app = create_app(
        workspace,
        clients=simulator_clients(workspace.root, base_url),
        context_factory=local_only_context,
        timed_jobs=server_jobs,
        simulator=SimulatorMode(base_url=base_url, page=SIMULATOR_PAGE),
        push_sender=WebPushSender(workspace) if push else NoSender(),
    )
    ui = SIMULATOR_PAGE.parents[1]
    with timings(workspace, "simulator"):
        if (
            not static
            and host in {SIMULATOR_HOST, "localhost"}
            and (ui / "scripts/simulator/start.mjs").is_file()
        ):
            serve_development(
                uvicorn.Config(app, host=SIMULATOR_HOST, port=0), ui, port, LOCAL_CLI_HOST
            )
        else:
            uvicorn.run(app, host=host, port=port)
