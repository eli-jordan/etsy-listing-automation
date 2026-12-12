"""Run the checkout's simulator frontend for the lifetime of its private API."""

import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import uvicorn

from etsy_listings.core.ai.host import CliHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError
from etsy_listings.core.errors import UserFacingError


def serve_development(config: uvicorn.Config, ui: Path, port: int, host: CliHost) -> None:
    node = host.which("node")
    if not node:
        raise UserFacingError("Install Node for hot reload or run simulator --static.")
    server = uvicorn.Server(config)
    stop = threading.Event()
    with config.bind_socket() as backend, ThreadPoolExecutor(max_workers=1) as pool:
        argv = [node, "scripts/simulator/start.mjs", str(port), str(backend.getsockname()[1])]
        frontend = pool.submit(
            host.run_managed,
            argv,
            cwd=ui,
            input_text="",
            deadline=Deadline(float("inf")),
            cancel_event=stop,
        )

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
        if not result.cancelled:
            raise UserFacingError(f"Simulator frontend stopped: {result.stderr.strip()}")
