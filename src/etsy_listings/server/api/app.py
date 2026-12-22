from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Concatenate, Protocol

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.middleware.gzip import GZipResponder, IdentityResponder
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from etsy_listings.core import connections
from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.ai.readiness import ProviderFactory
from etsy_listings.core.application.ai.t3_provider import t3_providers
from etsy_listings.core.application.backup_coordinator import BackupCoordinator, BackupEnvironment
from etsy_listings.core.application.common_media import SharedNameTakenError
from etsy_listings.core.application.dependencies import (
    DEFAULT_CLIENTS,
    ClientFactories,
    ContextFactory,
    TimedJobFactory,
)
from etsy_listings.core.application.deploy.deployments import Deployments
from etsy_listings.core.application.design_backdrops import wait_for_measuring
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.pinterest.jobs import PinterestPushes, pin_week_jobs
from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.application.preparation.coordinator import Preparations
from etsy_listings.core.application.preparation.dependencies import PreparationRuntime
from etsy_listings.core.application.push_jobs import push_jobs
from etsy_listings.core.application.scene_previews import RenderedScene
from etsy_listings.core.application.scene_warming import SceneWarmer, warm_scene, warm_version
from etsy_listings.core.application.scheduler import Scheduler, TimedJob
from etsy_listings.core.application.simulator.pin_week import RecordingT3, seed_pin_week
from etsy_listings.core.application.simulator.state import SimulatorState
from etsy_listings.core.application.state_import import ensure_state_imported
from etsy_listings.core.batches import BatchStore, StagingRefusedError, StagingStore
from etsy_listings.core.browser_extension import EXTENSION_ORIGIN, install_dir
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.sender import NoSender, PushSender
from etsy_listings.core.workspace.sqlite import close_all_dbs
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.airuns import router as ai_runs_router
from etsy_listings.server.api.app_state import Services
from etsy_listings.server.api.backup import router as backup_router
from etsy_listings.server.api.batches import router as batches_router
from etsy_listings.server.api.client_telemetry import router as client_telemetry_router
from etsy_listings.server.api.custom_listings import router as custom_listings_router
from etsy_listings.server.api.design_runs import router as design_runs_router
from etsy_listings.server.api.designs import router as designs_router
from etsy_listings.server.api.extension import VERSION_HEADER
from etsy_listings.server.api.extension import router as extension_router
from etsy_listings.server.api.files import router as files_router
from etsy_listings.server.api.follow_ups import router as follow_ups_router
from etsy_listings.server.api.graphic_components import router as graphic_components_router
from etsy_listings.server.api.layer_assets import router as layer_assets_router
from etsy_listings.server.api.layers import router as layers_router
from etsy_listings.server.api.listing_messages import router as listing_messages_router
from etsy_listings.server.api.listing_templates import router as listing_templates_router
from etsy_listings.server.api.listings import router as listings_router
from etsy_listings.server.api.listings import support_router as listings_support_router
from etsy_listings.server.api.media_files import router as media_files_router
from etsy_listings.server.api.message_files import router as message_files_router
from etsy_listings.server.api.mockup_previews import router as mockup_previews_router
from etsy_listings.server.api.order_list import router as order_list_router
from etsy_listings.server.api.orders import router as orders_router
from etsy_listings.server.api.pinterest import router as pinterest_router
from etsy_listings.server.api.pinterest_review import router as pinterest_review_router
from etsy_listings.server.api.pinterest_weeks import router as pinterest_weeks_router
from etsy_listings.server.api.preparation import router as preparation_router
from etsy_listings.server.api.push import router as push_router
from etsy_listings.server.api.refusal_status import REFUSAL_STATUS, NameTaken, StagingRefusal
from etsy_listings.server.api.request_timing import EVENT_STREAM, RequestTiming, UnclaimedRequests
from etsy_listings.server.api.runs import router as runs_router
from etsy_listings.server.api.samples import router as samples_router
from etsy_listings.server.api.scene_responses import warm_rendered_webp
from etsy_listings.server.api.seo import router as seo_router
from etsy_listings.server.api.shop import router as shop_router
from etsy_listings.server.api.simulator import SimulatorMode, add_pages
from etsy_listings.server.api.simulator import config_router as app_config_router
from etsy_listings.server.api.simulator import router as simulator_router
from etsy_listings.server.api.simulator_orders import router as simulator_orders_router
from etsy_listings.server.api.templates import router as templates_router
from etsy_listings.server.api.workspace_settings import router as workspace_settings_router


def _frontend_dist() -> Path:
    """The built SPA: an installed wheel carries it in `etsy_listings/server/static`
    (pyproject.toml's `assets-dir`, mapped by hatch_build.py); an editable
    checkout has none there and serves `src/ui/dist`, wherever npm last built it."""
    packaged = Path(__file__).parent.parent / "static"
    return packaged if packaged.is_dir() else Path(__file__).parents[3] / "ui" / "dist"


FRONTEND_DIST = _frontend_dist()
SIMULATOR_PAGE = FRONTEND_DIST / "simulator.html"


def _with_webp[**P](
    warm: Callable[Concatenate[Workspace, P], RenderedScene | None],
) -> Callable[Concatenate[Workspace, P], None]:
    """``warm``, then the smaller pictures the previews send."""

    def drawn(workspace: Workspace, /, *args: P.args, **options: P.kwargs) -> None:
        rendered = warm(workspace, *args, **options)
        if rendered is not None:
            warm_rendered_webp(rendered, workspace.cache("scene-previews"))

    return drawn


class _Starts(Protocol):
    def start(self) -> None: ...


def create_app(  # noqa: PLR0913 -- every argument after the workspace is a test seam with a default
    workspace: Workspace,
    *,
    context_factory: ContextFactory = connections.run_context,
    seo_provider_factory: ProviderFactory = t3_providers,
    preparation_runtime: PreparationRuntime | None = None,
    clients: ClientFactories = DEFAULT_CLIENTS,
    backup: BackupEnvironment | None = None,
    timed_jobs: TimedJobFactory | None = None,
    extension_dir: Path | None = None,
    simulator: SimulatorMode | None = None,
    push_sender: PushSender | None = None,
    pin_renders: PinRenders | None = None,
) -> FastAPI:
    """``push_sender`` defaults to one that sends nothing: only ``hosting`` reaches Apple. An app
    given both ``timed_jobs`` and a ``push_sender`` also runs the ``push`` job with them: the
    live server and the simulator, which checks with ``NoSender`` unless started with --push."""
    # One of each per app: the gate and stores lock in process, so a second
    # instance would not exclude the first. (`core/workspace/locks.py` keys the
    # listing and template locks by workspace root instead.)
    job_gate = JobGate()
    preparations = Preparations(workspace, runtime=preparation_runtime, gate=job_gate)
    proposal_store = ProposalStore(workspace)
    staging_store = StagingStore(workspace)
    batch_store = BatchStore(workspace)
    ai = AiCoordinator(
        workspace,
        proposals=proposal_store,
        batches=batch_store,
        providers=seo_provider_factory,
        market_client=clients.etsy_market,
        gate=job_gate,
    )
    deployments = Deployments(workspace, context_factory, ai=ai, gate=job_gate)
    scene_warmer = SceneWarmer(
        workspace,
        warm=_with_webp(warm_scene),
        warm_version=_with_webp(warm_version),
        gate=job_gate,
    )
    backups = BackupCoordinator(workspace, gate=job_gate, environment=backup)
    push_devices = DeviceStore(workspace)
    sender = NoSender() if push_sender is None else push_sender
    notifying = (
        ()
        if push_sender is None
        else push_jobs(workspace, push_devices, push_sender, backup=backups.overview)
    )
    pin_t3, pin_weeks = _pin_weeks(
        workspace, clients, PinterestPushes(push_devices, sender), simulator
    )
    scheduler = Scheduler(
        workspace,
        _timed_jobs(workspace, clients, timed_jobs, (*notifying, *pin_weeks)),
        gate=job_gate,
    )
    renders = PinRenders(workspace) if pin_renders is None else pin_renders

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        await run_in_threadpool(ensure_state_imported, workspace)
        await run_in_threadpool(preparations.start)
        staging_store.sweep(now=datetime.now(UTC))
        await run_in_threadpool(_seed_simulator, workspace, simulator, renders)
        started: tuple[_Starts, ...] = (deployments, ai, scene_warmer, backups, scheduler, renders)
        for worker in started:
            worker.start()
        try:
            yield
        finally:
            job_gate.stop()
            await run_in_threadpool(renders.stop)
            await run_in_threadpool(scheduler.stop)
            await run_in_threadpool(backups.stop)
            scene_warmer.stop()
            ai.stop()
            deployments.stop()
            await run_in_threadpool(preparations.close)
            await run_in_threadpool(wait_for_measuring)
            close_all_dbs()

    app = FastAPI(title="etsy-listings", version="0.1.0", lifespan=lifespan)
    unclaimed_requests = UnclaimedRequests()
    app.state.services = Services(
        preparations=preparations,
        workspace=workspace,
        deployments=deployments,
        job_gate=job_gate,
        backups=backups,
        context_factory=context_factory,
        clients=clients,
        ai=ai,
        staging_store=staging_store,
        batch_store=batch_store,
        proposal_store=proposal_store,
        scene_warmer=scene_warmer,
        scheduler=scheduler,
        extension_dir=install_dir() if extension_dir is None else extension_dir,
        simulator=simulator,
        push_devices=push_devices,
        push_sender=sender,
        unclaimed_requests=unclaimed_requests,
        pin_renders=renders,
        pin_t3=pin_t3,
    )

    register_refusals(app)
    app.add_middleware(_GZipResponses, minimum_size=1024, compresslevel=5)
    # ADR-0066: only the pinned extension calls from another origin (the SPA is same-origin).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[EXTENSION_ORIGIN],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", VERSION_HEADER],
    )
    app.add_middleware(RequestTiming, unclaimed=unclaimed_requests)

    for router in API_ROUTERS:
        app.include_router(router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "workspace": str(workspace.root)}

    if simulator is not None:
        add_pages(app, simulator)
    if FRONTEND_DIST.is_dir():
        _serve_frontend(app, FRONTEND_DIST)

    return app


def _pin_weeks(
    workspace: Workspace,
    clients: ClientFactories,
    pushes: PinterestPushes,
    simulator: SimulatorMode | None,
) -> tuple[T3Client, tuple[TimedJob, ...]]:
    """The pin weeks' T3 Code, for their jobs and the remake route; the simulator's records
    their turns instead of starting T3 threads (plan, P5), unless it runs the real agent."""
    simulated = simulator is not None and not simulator.pin_agent
    t3 = RecordingT3(SimulatorState(workspace.root)) if simulated else T3Client(clients.cli_host)
    return t3, pin_week_jobs(workspace, clients, pushes, t3=t3)


def _seed_simulator(
    workspace: Workspace, simulator: SimulatorMode | None, renders: PinRenders
) -> None:
    if simulator is not None and simulator.seed_pin_week:
        seed_pin_week(workspace, renders, now=datetime.now(UTC))


def _timed_jobs(
    workspace: Workspace,
    clients: ClientFactories,
    timed_jobs: TimedJobFactory | None,
    app_jobs: tuple[TimedJob, ...],
) -> tuple[TimedJob, ...]:
    """The host's jobs and those that push with the app's sender (``push``, the pin weeks'),
    or none when the host runs no timed jobs."""
    if timed_jobs is None:
        return ()
    return (*timed_jobs(workspace, clients), *app_jobs)


API_ROUTERS = (
    preparation_router,
    templates_router,
    designs_router,
    listings_router,
    listings_support_router,
    custom_listings_router,
    listing_messages_router,
    message_files_router,
    samples_router,
    layers_router,
    graphic_components_router,
    layer_assets_router,
    listing_templates_router,
    batches_router,
    media_files_router,
    files_router,
    mockup_previews_router,
    runs_router,
    ai_runs_router,
    seo_router,
    shop_router,
    workspace_settings_router,
    pinterest_router,
    pinterest_weeks_router,
    pinterest_review_router,
    backup_router,
    design_runs_router,
    order_list_router,
    orders_router,
    follow_ups_router,
    push_router,
    extension_router,
    simulator_router,
    simulator_orders_router,
    app_config_router,
    client_telemetry_router,
)


def register_refusals(app: FastAPI) -> None:
    for category, status in REFUSAL_STATUS.items():
        app.add_exception_handler(category, _refusal_handler(status))
    app.add_exception_handler(StagingRefusedError, _staging_refusal)
    app.add_exception_handler(SharedNameTakenError, _name_taken)


def _refusal_handler(status: int) -> Callable[[Request, Exception], Awaitable[Response]]:
    async def answer(_request: Request, exc: Exception) -> Response:
        return JSONResponse(status_code=status, content={"detail": str(exc)})

    return answer


async def _staging_refusal(_request: Request, exc: Exception) -> Response:
    """An upload refused before staging: its sentence and, beside it, the remedy."""
    assert isinstance(exc, StagingRefusedError)
    refusal = StagingRefusal(detail=exc.message, remedy=exc.remedy)
    return JSONResponse(status_code=422, content=refusal.model_dump())


async def _name_taken(_request: Request, exc: Exception) -> Response:
    assert isinstance(exc, SharedNameTakenError)
    refusal = NameTaken(
        detail=str(exc),
        name=exc.name,
        suggestion=exc.suggestion,
        used_by=exc.used_by,
        components=exc.components,
    )
    return JSONResponse(status_code=409, content=refusal.model_dump())


_ROOT_FILE_TYPES = {".webmanifest": "application/manifest+json", ".js": "text/javascript"}
_REVALIDATED = {"sw.js"}
"""The service worker: a phone revalidates it on every load, so a new one reaches it at once
(technical design, *Service worker*)."""


class _HashedAssets(StaticFiles):
    """Vite names every file under ``dist/assets`` by its content hash, so one never changes."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code in (200, 304):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


def _serve_frontend(app: FastAPI, dist: Path) -> None:
    """Built assets under /assets; the files Vite copies from public/ (the web
    app manifest, the Home Screen icons) at the root; everything else falls back
    to index.html so client-side routing survives a hard refresh. Needs
    `npm run build`. Root HTML pages are never served by name: index.html is the
    fallback, and simulator.html belongs to the simulator alone."""
    app.mount("/assets", _HashedAssets(directory=dist / "assets"), name="assets")
    root_files = {
        path.name: path for path in dist.iterdir() if path.is_file() and path.suffix != ".html"
    }

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str) -> Response:
        if full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "not found"})
        if (root_file := root_files.get(full_path)) is not None:
            headers = {"Cache-Control": "no-cache"} if full_path in _REVALIDATED else None
            return FileResponse(
                root_file, media_type=_ROOT_FILE_TYPES.get(root_file.suffix), headers=headers
            )
        return FileResponse(dist / "index.html")


def _is_event_stream(message: Message) -> bool:
    media_type = Headers(raw=message["headers"]).get("content-type", "").partition(";")[0]
    return media_type.strip().lower() == EVENT_STREAM


class _GZipResponses:
    """Compresses eligible HTTP responses without holding ``text/event-stream`` headers.

    Starlette's ``GZipMiddleware`` buffers ``http.response.start`` until the first body
    chunk even for excluded media types, which stalls SSE streams and keeps
    ``RequestTiming`` counting an open stream as an active request."""

    def __init__(self, app: ASGIApp, *, minimum_size: int = 1024, compresslevel: int = 5) -> None:
        self._app = app
        self._minimum_size = minimum_size
        self._compresslevel = compresslevel

    def _responder(self, scope: Scope, send: Send) -> IdentityResponder:
        headers = Headers(scope=scope)
        responder = (
            GZipResponder(self._app, self._minimum_size, compresslevel=self._compresslevel)
            if "gzip" in headers.get("Accept-Encoding", "")
            else IdentityResponder(self._app, self._minimum_size)
        )
        responder.send = send
        return responder

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        responder: IdentityResponder | None = None

        async def _send(message: Message) -> None:
            nonlocal responder
            if message["type"] == "http.response.start" and not _is_event_stream(message):
                responder = self._responder(scope, send)
            if responder is None:
                await send(message)
                return
            await responder.send_with_compression(message)

        await self._app(scope, receive, _send)
