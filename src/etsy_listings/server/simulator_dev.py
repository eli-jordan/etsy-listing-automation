"""Run the checkout's simulator frontend for the lifetime of its private API."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import uvicorn

from etsy_listings.core.ai.host import CliHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError, ProcessResult
from etsy_listings.core.errors import UserFacingError
from etsy_listings.server.api.simulator import PAGE_PATHS


def _node(host: CliHost) -> list[str]:
    if node := host.which("node"):
        return [node]
    if cygpath := host.which("cygpath"):
        shell = Path(cygpath).with_name("sh.exe")
        if shell.is_file():
            return [str(shell), "-c", 'exec node "$@"', "node"]
    raise UserFacingError("Install Node for hot reload or run simulator --static.")


def serve_development(config: uvicorn.Config, ui: Path, port: int, host: CliHost) -> None:
    node = _node(host)
    server = uvicorn.Server(config)
    stop = threading.Event()
    with config.bind_socket() as backend, ThreadPoolExecutor(max_workers=1) as pool:
        argv = [*node, "scripts/simulator/start.mjs", str(port), str(backend.getsockname()[1])]

        def run_frontend() -> ProcessResult | None:
            while not server.started:
                if stop.wait(0.05):
                    return None
            return host.run_managed(
                argv,
                cwd=ui,
                input_text=json.dumps(PAGE_PATHS),
                deadline=Deadline(float("inf")),
                cancel_event=stop,
            )

        frontend = pool.submit(run_frontend)

        def stop_api(_: object) -> None:
            server.should_exit = True

        frontend.add_done_callback(stop_api)
        try:
            server.run(sockets=[backend])
        finally:
            stop.set()
        try:
            result = frontend.result()
        except CliProcessError as exc:
            raise UserFacingError(f"Could not start Vite: {exc}") from exc
        if result is not None and not result.cancelled:
            raise UserFacingError(f"Simulator frontend stopped: {result.stderr.strip()}")
