"""Kie.ai's file upload and market task API, served locally: every upload is kept, every task
succeeds at once with a design on the magenta key colour, and nothing is billed. The
custom-order-design skill's helper reaches it through ``KIE_BASE_URL``."""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

from tests.support.t3 import key_design

CREDITS = 1000


@dataclass
class KieRecord:
    """What the helper sent: each upload's bytes and each task's body."""

    uploads: list[bytes] = field(default_factory=list)
    tasks: list[dict[str, Any]] = field(default_factory=list)
    design: bytes = field(default_factory=key_design)


class _KieHandler(BaseHTTPRequestHandler):
    record: KieRecord
    base: str

    def log_message(self, *_: object) -> None:
        return

    def _answer(self, data: object) -> None:
        self._send(json.dumps({"code": 200, "msg": "success", "data": data}).encode())

    def _send(self, body: bytes, content_type: str = "application/json") -> None:
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        path = urlparse(self.path).path
        if path == "/api/file-stream-upload":
            self.record.uploads.append(body)
            self._answer({"downloadUrl": f"{self.base}/files/{len(self.record.uploads)}"})
        elif path == "/api/v1/jobs/createTask":
            self.record.tasks.append(json.loads(body))
            self._answer({"taskId": f"task-{len(self.record.tasks)}"})
        else:
            self.send_error(404)

    def do_GET(self) -> None:
        url = urlparse(self.path)
        if url.path == "/api/v1/jobs/recordInfo":
            task = parse_qs(url.query)["taskId"][0]
            result = json.dumps({"resultUrls": [f"{self.base}/results/{task}.png"]})
            self._answer({"taskId": task, "state": "success", "resultJson": result})
        elif url.path == "/api/v1/chat/credit":
            self._answer(CREDITS)
        elif url.path.startswith("/results/"):
            self._send(self.record.design, "image/png")
        else:
            self.send_error(404)


@contextmanager
def fake_kie() -> Iterator[tuple[str, KieRecord]]:
    """Serves on a free loopback port; yields the base URL and what it received."""
    record = KieRecord()
    handler = type("Handler", (_KieHandler,), {"record": record, "base": ""})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    handler.base = f"http://127.0.0.1:{server.server_address[1]}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield handler.base, record
    finally:
        server.shutdown()
        server.server_close()
