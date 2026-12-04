"""The app a verification run drives: `etsy-listings ui`'s FastAPI app and built SPA over the
run's throwaway workspace. A real run (the default) uses the real shop, T3 Code, Kittl, Kie and
Marigold behind ``real.py``'s guards; a ``--fake`` run puts a test double behind every service.

    serve.py STATE_JSON

Started by ``verify.py launch``, never by hand. It binds a free loopback port, writes
``ready.json`` (its own PID and the port) beside the state file, and serves until stopped.

What stands in for what in a fake run (a real run keeps the AI provider, model lists and
backup doubles):
- Etsy, Printify and the Etsy market: ``tests.support.clients.FakeClients`` (in memory).
- AI Mode's providers (Codex, Claude, Grok): ``tests.support.ai_runs.ChainProvider``.
- T3 Code: ``tests.support.t3.DesignAgent`` behind a scripted ``t3``: one thread per order
  (or listing's samples); each turn the app sends is taken a few seconds later, saves a
  version (or sample proofs) and ends with ``design finish``. The seeded Generating order's
  turn never ends.
- Deploy: a run context with no Printify or Etsy client, so only local renders run.
- Marigold preparation: ``tests.support.marigold.PreparationRuntime`` (fake predictions).
- Model lists: ``tests.support.ai_processes.ModelCli``'s canned answers.
- Backup: ``tests.support.restic.InMemoryRestic`` under the run's own home folder.
- The scheduler runs design runs and Etsy intake (fake receipts). Deadlines, print files and
  Printify order checks never run, so seeded statuses hold for the whole run.
"""

from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import real
import uvicorn
from runs import REPO, RunState, guard_port, guard_root
from seed import RECEIPTS

if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from etsy_listings.core.ai.discovery import (
    ModelDiscovery,
)
from etsy_listings.core.application.backup_coordinator import BackupEnvironment
from etsy_listings.core.application.custom_design_jobs import (
    RECEIPTS_JOB,
)
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    add_version,
)
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.orders.intake import take_in_receipts
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.printify.fakes import FakeCatalogClient
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.orders.runs import load_run
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.preparation.runtime import Runtime as MarigoldRuntime
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_processes import ModelCli
from tests.support.ai_runs import (
    ChainProvider,
    seed_prompts,
    seeded_market,
)
from tests.support.clients import FakeClients
from tests.support.marigold import PreparationRuntime
from tests.support.restic import InMemoryRestic
from tests.support.t3 import DesignAgent, Turn, key_design, turn_busy, turn_finished

AGENT_SECONDS = 4.0
"""How long a scripted turn works before it saves, so "working" states are visible. The
agent takes its turn inside the design-run job's ``thread show``, so this also holds that job."""
GENERATING_RECEIPT = str(RECEIPTS["Generating"])


def main() -> None:
    state_path = Path(sys.argv[1])
    state = RunState(**json.loads(state_path.read_bytes()))
    root = Path(state.workspace)
    guard_root(root)
    seed_prompts(root)
    workspace = Workspace.discover(root_override=root)
    listening = socket.socket()
    listening.bind(("127.0.0.1", 0))
    port: int = listening.getsockname()[1]
    guard_port(port)
    # Design runs' briefs name the server that started them (`--server`), as `etsy-listings ui`
    # does; without it the agent's `etsy-listings design` would default to localhost:8000, the
    # seller's live app.
    os.environ["ETSY_LISTINGS_SERVER"] = f"http://127.0.0.1:{port}"
    server = uvicorn.Server(uvicorn.Config(build_app(workspace, state), log_level="info"))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [listening]})
    thread.start()
    while not server.started:
        if not thread.is_alive():
            raise SystemExit("uvicorn stopped before it started")
        time.sleep(0.05)
    ready = state_path.with_name("ready.json")
    ready.write_bytes(json.dumps({"pid": os.getpid(), "port": port}).encode())
    thread.join()


def build_app(workspace: Workspace, state: RunState) -> Any:
    extension = Path(state.extension_dir) if state.extension_dir else Path(state.home) / "none"
    if state.mode == "real":
        return create_app(workspace, extension_dir=extension, **_real_services(state))
    fakes = FakeClients(etsy_market=seeded_market())
    return create_app(
        workspace,
        extension_dir=extension,
        seo_provider_factory=lambda _workspace, _settings: [ChainProvider()],
        model_discovery=ModelDiscovery(host=ModelCli().host),
        backup=BackupEnvironment(home=Path(state.home), restic=InMemoryRestic(_now)),
        context_factory=_local_only_context,
        clients=fakes.factories(),
        timed_jobs=_timed_jobs,
        preparation_runtime=PreparationRuntime(),
    )


def _real_services(state: RunState) -> dict[str, Any]:
    """The real shop, T3 Code, Kittl, Kie, Marigold, AI copy providers and restic, behind
    ``real.py``'s guards. Scheduled: design runs, and placing finishing orders (refused at the
    create by the order guard). Never: intake of real receipts, upscaling every approved
    order, Printify status checks or deadlines."""
    real.never_refresh_sign_in()
    ledger = real.Ledger(Path(state.evidence))
    clients = real.guarded_clients(Path(state.workspace), ledger)

    def jobs(workspace: Workspace, factories: ClientFactories) -> tuple[TimedJob, ...]:
        runs = DesignRuns(workspace, T3Client(factories.cli_host))
        place = real.finishing_orders_job(workspace, factories)
        return (
            TimedJob("design_runs", timedelta(seconds=2), runs.tick, label="Design runs"),
            TimedJob("place_orders", timedelta(seconds=5), place, label="Placing orders"),
        )

    return {
        "context_factory": real.guarded_context(ledger),
        "clients": clients,
        "timed_jobs": jobs,
        "preparation_runtime": MarigoldRuntime(home=Path(state.real_home)),
        "backup": BackupEnvironment(home=Path(state.home)),
    }


def _local_only_context(workspace: Workspace, on_event: Any = None) -> RunContext:
    """Printify and Etsy stages report themselves blocked; render runs for real."""
    kwargs = {"on_event": on_event} if on_event is not None else {}
    return RunContext(
        workspace=workspace,
        catalog=FakeCatalogClient([], {}, {}),
        printify=None,
        etsy=None,
        **kwargs,
    )


def _timed_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    runs = DesignRuns(workspace, T3Client(_design_agent(workspace).host()))
    receipts = clients.etsy_receipts(workspace.root)

    def etsy_receipts() -> None:
        take_in_receipts(workspace, receipts, fetch_photo=clients.etsy_upload, now=_now)

    return (
        TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),
        TimedJob(RECEIPTS_JOB, timedelta(hours=1), etsy_receipts, label="Checking Etsy"),
    )


def _now() -> datetime:
    return datetime.now(UTC)


def _allowed_model(workspace: Workspace, run: str) -> str:
    """The first model the run may use, as the custom-order-design skill would pick."""
    caps = load_run(workspace, run).caps
    return caps.allowed_models[0] if caps and caps.allowed_models else "nano-banana-2.1"


def _design_agent(workspace: Workspace) -> DesignAgent:
    """The custom-order-design skill behind a scripted ``t3``: each turn the app sends into an
    order's (or listing's) thread is taken and ended with ``design finish``, as the skill does.
    The seeded Generating order's turn never ends, so that order stays Generating."""

    def version(run: str) -> Turn:
        if run.startswith(f"{GENERATING_RECEIPT}-"):
            return turn_busy()
        time.sleep(AGENT_SECONDS)
        said = AgentVersion(_allowed_model(workspace, run), "Scripted")
        add_version(workspace, run, key_design(), said)
        return turn_finished(
            {"summary": "Scripted design agent: one version saved.", "spend": 0.03}
        )

    def samples(run: str) -> Turn:
        time.sleep(AGENT_SECONDS)
        listing = run.removeprefix("samples-").rsplit("-", 1)[0]
        for sample in list_samples(workspace, listing):
            for model in ("nano-banana-2.1", "gpt-image-2"):
                said = AgentVersion(model, "Scripted")
                add_version(workspace, run, key_design(), said, sample=sample.id)
        return turn_finished({"summary": "Scripted design agent: sample proofs.", "spend": 0.08})

    def nothing(_run: str) -> Turn:
        return turn_finished({"summary": "Scripted design agent: nothing to do."})

    jobs = {"generate": version, "edit": version, "samples": samples}
    return DesignAgent(
        workspace,
        {**jobs, "photo-check": nothing, "classify": nothing, "print-file": nothing},
    )


if __name__ == "__main__":
    main()
