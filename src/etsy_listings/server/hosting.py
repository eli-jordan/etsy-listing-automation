"""Serve the workspace's HTTP app in the foreground for ``etsy-listings ui``,
with uvicorn on the main thread, where it owns Ctrl-C.

Shutdown runs the ASGI lifespan with no timeout, so a queued run is cancelled,
a plan run stops at its next boundary and an apply run finishes its stage."""

from __future__ import annotations

import logging
import os
import threading
from contextlib import AbstractContextManager, nullcontext
from pathlib import Path
from subprocess import SubprocessError

import uvicorn

from etsy_listings import __about__
from etsy_listings.core.ai.host import LOCAL_CLI_HOST, CliHost
from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.listing_reads import listing_scenes
from etsy_listings.core.application.orders.t3_project import SERVER_VAR
from etsy_listings.core.application.scene_previews import (
    SceneLayers,
    peek_cached_scene,
    photo_warp_preview_identity,
    remembered_scene,
)
from etsy_listings.core.application.simulator.clients import local_only_context, simulator_clients
from etsy_listings.core.batches import BatchStore
from etsy_listings.core.push.sender import NoSender, WebPushSender
from etsy_listings.core.telemetry import Recorder, recording
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import SIMULATOR_PAGE, create_app
from etsy_listings.server.api.imagecache import PREVIEW_IMAGES
from etsy_listings.server.api.scene_responses import (
    cached_webp_response,
    scene_response,
    warm_cached_webp,
)
from etsy_listings.server.api.simulator import SimulatorMode
from etsy_listings.server.simulator_dev import serve_development

SIMULATOR_HOST = "127.0.0.1"
TELEMETRY_VAR = "ETSY_LISTINGS_TELEMETRY"
"""``off`` records no timings (ADR-0076)."""
SHUTDOWN_GRACE_SECONDS = 3
"""How long Ctrl-C waits for open requests before closing them. An open page's
live-update stream never ends by itself, so without a limit the lifespan
shutdown never ran and the service manager killed the server mid-stop
(a backup started in that window could not even launch restic). Pages
reconnect their streams once the server is back."""
_WARM_BATCH_LIMIT = 5
_WARM_HERO_PER_BATCH = 3
logger = logging.getLogger(__name__)


def _warm_hero_scene(workspace: Workspace, listing_name: str, preview_dir: Path) -> None:
    ls = listing_scenes(workspace, listing_name)
    if not ls.entries:
        return
    entry = ls.entries[0]
    layers = SceneLayers(entry.colour, ls.artwork(entry.sample), ls.boxes(entry.template))
    cached = peek_cached_scene(workspace, entry.template, layers, remembered=True)
    if cached is not None:
        warm_cached_webp(cached, preview_dir)
        return
    preview_id = photo_warp_preview_identity(workspace, entry.template, layers)
    if preview_id is None:
        return
    if cached_webp_response(preview_id, scale="tile", cache_dir=preview_dir) is not None:
        return
    picture = remembered_scene(
        workspace, entry.template, layers, size="editor", images=PREVIEW_IMAGES
    )
    scene_response(picture, scale="tile", cache_dir=preview_dir, frame_identity=preview_id)


def _warm_recent_batch_heroes(workspace: Workspace) -> None:
    batches = sorted(BatchStore(workspace).all(), key=lambda b: b.created_at, reverse=True)
    preview_dir = workspace.cache("scene-previews")
    for batch in batches[:_WARM_BATCH_LIMIT]:
        open_rows = [r for r in batch.rows if r.creation == "created" and not r.deleted]
        for row in open_rows[:_WARM_HERO_PER_BATCH]:
            try:
                _warm_hero_scene(workspace, row.name, preview_dir)
            except Exception:
                logger.debug("background hero warmup failed for %s", row.name, exc_info=True)


def _warm_workspace(workspace: Workspace) -> None:
    try:
        WorkspaceFacts.gather(workspace)
        _warm_recent_batch_heroes(workspace)
    except Exception:
        logger.debug("background workspace warmup failed", exc_info=True)


def _start_workspace_warmup(workspace: Workspace) -> None:
    threading.Thread(
        target=_warm_workspace, args=(workspace,), name="workspace-warm", daemon=True
    ).start()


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
    _start_workspace_warmup(workspace)
    app = create_app(workspace, timed_jobs=server_jobs, push_sender=WebPushSender(workspace))
    with timings(workspace, "server"):
        uvicorn.run(app, host=host, port=port, timeout_graceful_shutdown=SHUTDOWN_GRACE_SECONDS)


def serve_simulator(  # noqa: PLR0913 -- each argument is one of the command's options
    workspace: Workspace,
    *,
    port: int,
    host: str = SIMULATOR_HOST,
    push: bool = False,
    static: bool = False,
    pin_agent: bool = False,
) -> None:
    """The buyer simulator: this machine only unless ``host`` says otherwise (``0.0.0.0`` for
    a phone on the network), fake Etsy and Printify kept in ``workspace``, the real timed jobs,
    and deploys that never reach the shop. With ``push`` it sends real pushes to its own devices
    (its workspace has its own VAPID key and none of the live devices; plan, P5), for trying
    them on the phone through the simulator's own HTTPS port."""
    base_url = f"http://localhost:{port}"
    os.environ[SERVER_VAR] = f"http://{SIMULATOR_HOST}:{port}"
    _start_workspace_warmup(workspace)
    app = create_app(
        workspace,
        clients=simulator_clients(workspace.root, base_url),
        context_factory=local_only_context,
        timed_jobs=server_jobs,
        simulator=SimulatorMode(
            base_url=base_url,
            page=SIMULATOR_PAGE,
            seed_pin_week=not pin_agent,
            pin_agent=pin_agent,
        ),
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
                uvicorn.Config(
                    app,
                    host=SIMULATOR_HOST,
                    port=0,
                    timeout_graceful_shutdown=SHUTDOWN_GRACE_SECONDS,
                ),
                ui,
                port,
                LOCAL_CLI_HOST,
            )
        else:
            uvicorn.run(app, host=host, port=port, timeout_graceful_shutdown=SHUTDOWN_GRACE_SECONDS)
