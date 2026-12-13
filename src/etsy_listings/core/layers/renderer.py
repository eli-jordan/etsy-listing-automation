"""The warm Node layer renderer (technical design, *The Node renderer*, *Protocol*): one
long-lived ``node render-<hash>.mjs`` per render run, JSON lines on stdin and stdout, like
Marigold's worker (``core/preparation/worker_client.py``).

The worker writes raw RGBA and Pillow encodes the PNG: napi-rs spends ~870 ms of a ~900 ms render
encoding PNG, raw pixels cost 11 ms (P6, the prototype's README, *Node backend comparison*).
A crash or a timeout is a :class:`LayerRenderError`; the next call starts a new worker.
"""

from __future__ import annotations

import json
import queue
import subprocess
import threading
import uuid
from collections import deque
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, Self

from PIL import Image

from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers.runtime import LayerRuntime, LayerRuntimeError

RENDER_TIMEOUT: Final = 120.0
"""A 2048 px render takes about a second warm; a cold start and many pictures get ample room."""
_STOP_TIMEOUT: Final = 5.0

Command = Callable[[], Sequence[str]]
"""The command line that starts a worker, asked for at each start."""


class LayerRenderError(UserFacingError):
    pass


@dataclass(frozen=True)
class FontFile:
    family: str
    weight: int
    file: Path


@dataclass(frozen=True)
class LayerScene:
    """An image's layers, the components they use and the layer context, as the core reads them."""

    layers: list[dict[str, Any]]
    components: list[dict[str, Any]]
    context: dict[str, Any]

    def request(self) -> dict[str, Any]:
        return {"layers": self.layers, "components": self.components, "context": self.context}


@dataclass(frozen=True)
class RenderJob:
    size: tuple[int, int]
    base: Path | None
    """The rendered mockup, drawn as the bottom layer."""
    scene: LayerScene
    assets: Mapping[str, Path] = field(default_factory=dict)
    """Each picture value the layers use, mapped to its file."""
    fonts: Sequence[FontFile] = ()


@dataclass(frozen=True)
class RenderResult:
    issues: list[dict[str, Any]]
    tree: list[dict[str, Any]] | None = None
    """The drawn Konva tree, when asked for (the parity test)."""


@dataclass(frozen=True)
class Inspection:
    """The worker's ``issues`` answer: what a scene needs drawn and the values it draws."""

    issues: list[dict[str, Any]]
    srcs: tuple[str, ...] = ()
    """Every picture value the resolved layers draw."""
    fonts: tuple[tuple[str, int], ...] = ()
    """Every ``(family, weight)`` the resolved texts use."""
    resolved: list[dict[str, Any]] = field(default_factory=list)
    """The resolved nodes: only the values references actually read, so the render stage
    hashes what is shown and nothing else."""

    @classmethod
    def of(cls, answer: Mapping[str, Any]) -> Inspection:
        needs = answer.get("needs") or {}
        return cls(
            issues=list(answer.get("issues", [])),
            srcs=tuple(needs.get("srcs", [])),
            fonts=tuple((f["family"], int(f["weight"])) for f in needs.get("fonts", [])),
            resolved=list(answer.get("resolved", [])),
        )

    def document(self) -> dict[str, Any]:
        return {
            "issues": self.issues,
            "needs": {
                "srcs": list(self.srcs),
                "fonts": [{"family": family, "weight": weight} for family, weight in self.fonts],
            },
            "resolved": self.resolved,
        }


def _installed_command() -> Sequence[str]:
    return LayerRuntime().ensure().command()


def _installed_identity() -> str:
    try:
        return LayerRuntime().identity()
    except LayerRuntimeError as exc:
        raise LayerRenderError(str(exc)) from exc


class _Worker:
    def __init__(self, command: Sequence[str]) -> None:
        self.answers: queue.Queue[str | None] = queue.Queue()
        self._stderr: deque[str] = deque(maxlen=64)
        try:
            self.process = subprocess.Popen(
                list(command),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
        except OSError as exc:
            raise LayerRenderError(
                f"The layer renderer could not start ({command[0]}): {exc}"
            ) from exc
        threading.Thread(target=self._read, daemon=True).start()
        self._errors = threading.Thread(target=self._read_errors, daemon=True)
        self._errors.start()

    def _read(self) -> None:
        assert self.process.stdout is not None
        for line in self.process.stdout:
            self.answers.put(line)
        self.answers.put(None)

    def _read_errors(self) -> None:
        assert self.process.stderr is not None
        for line in self.process.stderr:
            self._stderr.append(line)

    def diagnostics(self) -> str:
        self._errors.join(timeout=1.0)
        return "".join(self._stderr).strip()[-2000:]

    def send(self, request: dict[str, Any]) -> None:
        assert self.process.stdin is not None
        self.process.stdin.write(json.dumps(request) + "\n")
        self.process.stdin.flush()

    def stop(self) -> None:
        if self.process.poll() is None:
            if self.process.stdin is not None:
                self.process.stdin.close()
            try:
                self.process.wait(timeout=_STOP_TIMEOUT)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        for stream in (self.process.stdin, self.process.stdout, self.process.stderr):
            if stream is not None and not stream.closed:
                stream.close()

    def kill(self) -> None:
        self.process.kill()
        self.process.wait()
        self.stop()


class LayerRenderer:
    """Renders layer scenes through one warm worker, started on first use."""

    def __init__(
        self,
        command: Command | None = None,
        *,
        timeout: float = RENDER_TIMEOUT,
        identity: Callable[[], str] | None = None,
    ) -> None:
        self._command = command or _installed_command
        self.identity = identity or _installed_identity
        """The renderer's version for hashes, known without starting the worker."""
        self.timeout = timeout
        self._worker: _Worker | None = None
        self._lock = threading.Lock()

    @property
    def pid(self) -> int | None:
        return self._worker.process.pid if self._worker else None

    def render(self, job: RenderJob, out: Path, *, tree: bool = False) -> RenderResult:
        """Writes the PNG to ``out``; the answer's issues are the core's reference issues."""
        width, height = job.size
        raw = out.with_name(f".{out.name}.{uuid.uuid4().hex}.rgba")
        request = {
            "op": "render",
            "size": {"width": width, "height": height},
            "base": str(job.base) if job.base else None,
            **job.scene.request(),
            "assets": {src: str(path) for src, path in job.assets.items()},
            "fonts": [
                {"family": f.family, "weight": f.weight, "file": str(f.file)} for f in job.fonts
            ],
            "out": str(raw),
            "tree": tree,
        }
        try:
            answer = self._call(request)
            try:
                pixels = raw.read_bytes()
            except OSError as exc:
                raise LayerRenderError(f"The layer renderer wrote no pixels: {exc}") from exc
            if len(pixels) != width * height * 4:
                raise LayerRenderError(
                    f"The layer renderer wrote {len(pixels)} bytes, not {width} × {height} × 4."
                )
            Image.frombuffer("RGBA", job.size, pixels).save(out, format="PNG")
        finally:
            raw.unlink(missing_ok=True)
        return RenderResult(issues=answer.get("issues", []), tree=answer.get("tree"))

    def issues(self, scene: LayerScene) -> list[dict[str, Any]]:
        return self.inspect(scene).issues

    def inspect(self, scene: LayerScene) -> Inspection:
        return Inspection.of(self._call({"op": "issues", **scene.request()}))

    def version(self) -> dict[str, str]:
        answer = self._call({"op": "version"})
        return {key: str(value) for key, value in answer.items() if key != "ok"}

    def _call(self, request: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            worker = self._started()
            try:
                worker.send(request)
            except OSError:
                return self._failed(worker)
            try:
                line = worker.answers.get(timeout=self.timeout)
            except queue.Empty:
                self._worker = None
                worker.kill()
                raise LayerRenderError(
                    f"The layer renderer took longer than {self.timeout:.0f} s and was stopped; "
                    "the next render starts it again."
                ) from None
            if line is None:
                return self._failed(worker)
        answer: dict[str, Any] = json.loads(line)
        if not answer.get("ok"):
            raise LayerRenderError(f"The layer renderer refused: {answer.get('error', answer)}")
        return answer

    def _started(self) -> _Worker:
        if self._worker is None or self._worker.process.poll() is not None:
            try:
                command = self._command()
            except LayerRuntimeError as exc:
                raise LayerRenderError(str(exc)) from exc
            self._worker = _Worker(command)
        return self._worker

    def _failed(self, worker: _Worker) -> dict[str, Any]:
        self._worker = None
        worker.stop()
        why = worker.diagnostics() or f"exit code {worker.process.returncode}"
        raise LayerRenderError(
            f"The layer renderer stopped unexpectedly: {why}. The next render starts it again."
        )

    def close(self) -> None:
        with self._lock:
            if self._worker is not None:
                self._worker.stop()
                self._worker = None

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()


_shared: LayerRenderer | None = None
_shared_lock = threading.Lock()


def shared_renderer() -> LayerRenderer:
    """The process's one renderer, used by validation and the render stage alike. Making it
    starts nothing: its worker starts at the first scene that needs drawing or inspecting, so
    a listing without layers never starts Node."""
    global _shared  # noqa: PLW0603 -- one warm worker per process
    with _shared_lock:
        if _shared is None:
            _shared = LayerRenderer()
        return _shared


@contextmanager
def using_renderer(renderer: LayerRenderer) -> Iterator[LayerRenderer]:
    """Makes ``renderer`` the shared one for a block: tests give a fake worker (P6)."""
    global _shared  # noqa: PLW0603 -- swapped back on exit
    with _shared_lock:
        before, _shared = _shared, renderer
    try:
        yield renderer
    finally:
        with _shared_lock:
            _shared = before
