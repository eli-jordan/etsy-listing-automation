"""Controlled subprocess inference at the worker's model boundary."""

import json
import sys
from pathlib import Path

from etsy_listings.core.workspace.calibration import CalibrationStore, digest


def controlled_worker(
    tmp_path: Path, *, delay: float = 0.1, idle: float = 300, hold: bool = False
) -> list[str]:
    """A real worker process around a stub model. Each process appends its pid
    to ``worker-starts`` on start, so a test can tell a restarted process from
    the one before it.

    With ``hold``, the model call stays in progress until the worker has
    acknowledged a control (a cancel, or the shutdown on close) or the test
    creates ``infer-release`` -- so a cancel provably lands during the call
    rather than racing a fixed ``delay``. The hold is bounded."""
    repo = Path(__file__).parents[2]
    source = repo / "src/etsy_listings/core/preparation/distribution/src"
    script = tmp_path / "controlled_worker.py"
    script.write_text(
        f"""import sys, time, threading
sys.path.insert(0, {str(source)!r})
sys.path.insert(0, {str(repo)!r})
import numpy as np
from marigold_worker.protocol import Capabilities, InferenceMetadata
from marigold_worker.server import serve
from tests.support.marigold import capabilities_document, metadata_document
class Backend:
    def capabilities(self):
        if threading.current_thread() is not threading.main_thread():
            raise RuntimeError('Native model startup must finish before the control reader')
        return Capabilities.model_validate(capabilities_document())
    def infer(self, role, image, settings):
        if {hold!r}:
            deadline = time.monotonic() + 15
            while not (_exists('control-acknowledged') or _exists('infer-release')):
                if time.monotonic() > deadline:
                    raise RuntimeError('held model call was never released')
                time.sleep(0.01)
        else:
            time.sleep({delay!r})
        metadata = InferenceMetadata.model_validate(metadata_document(role, settings.model_dump()))
        return np.full((1,image.height,image.width,1), 0.5, dtype=np.float32), metadata
import os
def _exists(name):
    return os.path.exists(os.path.join({str(tmp_path)!r}, name))
def _mark(name):
    with open(os.path.join({str(tmp_path)!r}, name), 'a') as f:
        f.write(str(os.getpid()) + chr(10))
class _Acknowledgements:
    # Marks a control as acknowledged once the reader has recorded it.
    def __init__(self, stream):
        self._stream = stream
    def write(self, text):
        written = self._stream.write(text)
        if '"acknowledged":true' in text:
            _mark('control-acknowledged')
        return written
    def flush(self):
        self._stream.flush()
if {hold!r}:
    sys.stdout = _Acknowledgements(sys.stdout)
_mark('worker-starts')
serve(Backend(), cache_root={str(tmp_path)!r}, idle_seconds={idle!r})
""",
        encoding="utf-8",
    )
    return [sys.executable, str(script)]


def capabilities_document() -> dict:
    """What a stub engine reports: every field the protocol requires."""
    return {
        "engine_version": "1.0.0",
        "roles": ["normals", "lighting", "depth"],
        "cuda": True,
        "gpu": "Stub GPU",
        "cuda_version": "12.8",
        "model_ram_budget": 4 * 1024**3,
        "resident_models": 1,
        "installed_packages": {"etsy-marigold-worker": "1.0.0"},
        "packages": {},
    }


def metadata_document(role: str, settings: dict | None = None) -> dict:
    """Plain data, so the worker subprocess validates it with its own protocol copy."""
    return {
        **capabilities_document(),
        "checkpoint": "stub/" + role,
        "revision": "0" * 40,
        "role": role,
        "seed": 2026,
        "processing_resolution": 768,
        "settings": settings or {"num_inference_steps": 10, "ensemble_size": 3},
        "target_properties": {},
        "normal_frame": "x right, y up, z toward viewer; image rows down",
        "transforms": {
            "original_crop_hw": [1, 1],
            "processed_padded_hw": [768, 768],
            "padding": [0, 0, 0, 0],
            "output_pixel_centres": "integer pixel centres aligned to original crop",
        },
        "load_seconds": 0.0,
        "inference_seconds": 0.0,
        "warm_reuse": False,
        "resident_model_bytes": 0,
        "peak_allocated_bytes": 0,
        "peak_reserved_bytes": 0,
        "process_rss_bytes": 0,
    }


def inference_result(*, request_id: str, role: str, output: str, path: Path):
    """The reply a worker sends for the archive it wrote at ``path``."""
    import hashlib

    from etsy_listings.core.preparation.distribution.src.marigold_worker.protocol import (
        InferenceResult,
    )

    return InferenceResult.model_validate(
        {
            "request_id": request_id,
            "artifact": output,
            "checksum": hashlib.sha256(path.read_bytes()).hexdigest(),
            "cancelled": False,
            "metadata": metadata_document(role),
        }
    )


def worker_pids(tmp_path: Path) -> list[str]:
    """Pids of every worker process started, in start order."""
    path = tmp_path / "worker-starts"
    return path.read_text(encoding="utf-8").split() if path.is_file() else []


def wait_until(condition, what: str, *, timeout: float = 15.0) -> None:
    """Bounded poll for an observable condition; fails naming what never happened."""
    import time

    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError(f"{what} never happened within {timeout}s")
        time.sleep(0.01)


def material_maps(size: tuple[int, int] = (16, 16)):
    import numpy as np

    from etsy_listings.core.render.material import MaterialMaps

    width, height = size
    yy, xx = np.mgrid[:height, :width].astype(np.float32)
    return MaterialMaps(
        np.stack([xx / (width - 1), yy / (height - 1)], -1),
        np.ones((height, width), np.float32),
        np.full((height, width, 3), 0.5, np.float32),
        np.full((height, width, 3), 1.5, np.float32),
        np.full((height, width), 1.1, np.float32),
        np.full((height, width, 3), 0.03, np.float32),
        np.ones((height, width), np.int32),
    )


def preparation_inputs(ids=(None,), size=(16, 16)):
    from etsy_listings.core.preparation.artifacts import PreparationInputs

    return PreparationInputs.model_validate(
        {
            "photo": {
                "file": "scene.png",
                "width": size[0],
                "height": size[1],
                "pixels": "a" * 64,
                "conversion": "pillow-rgb-v1",
            },
            "placements": [
                {
                    "id": placement_id,
                    "quad": [[0, 0], [15, 0], [15, 15], [0, 15]],
                    "mask": "b" * 64,
                    "evidence": "c" * 64,
                }
                for placement_id in ids
            ],
            "inference": {"num_inference_steps": 10, "ensemble_size": 3},
            "compatibility": "material-v1",
        }
    )


def journal_job(identity, order, phase="queued", template="shirt"):
    """A preparation journal record that no worker will pick up."""
    from etsy_listings.core.application.preparation.models import Job

    return Job(
        id=identity,
        order=order,
        template=template,
        request_id=identity,
        request_digest="d" * 64,
        action="prepare",
        kind="prepare",
        config_revision="r" * 64,
        snapshot=preparation_inputs(),
        phase=phase,
        step=phase,
        created=1.0,
        updated=2.0,
    )


def rewrite_map_manifest(workspace, template, generation, document):
    """Corrupt or edit a fixture coherently, retaining the public pointer checksum."""
    import hashlib
    import json

    manifest = workspace.template_map_manifest(template, generation)
    data = json.dumps(document).encode("utf-8")
    manifest.write_bytes(data)
    path = workspace.template_map_current(template)
    pointer = json.loads(path.read_bytes())
    pointer["manifest_checksum"] = hashlib.sha256(data).hexdigest()
    path.write_text(json.dumps(pointer), encoding="utf-8")


class PreparationWorker:
    """Controlled model predictions, leaving queue, fitting and publication real."""

    def __init__(self, root):
        import threading

        self.root = root
        self.calls = []
        self.entered = threading.Event()
        self.dispatch_entered = threading.Event()
        self.dispatch_release = threading.Event()
        self.dispatch_release.set()
        self.release = threading.Event()
        self.release.set()
        self.cancelled = []
        self.closed = False
        self.failure = None

    def infer(self, call, **options):
        from contextlib import nullcontext

        import numpy as np

        request_id, role, output, size = call.request_id, call.role, call.output, call.size
        self.dispatch_entered.set()
        assert self.dispatch_release.wait(20)
        guard = options.pop("dispatch_guard", nullcontext)
        settings = {
            "num_inference_steps": call.num_inference_steps,
            "ensemble_size": call.ensemble_size,
            **options,
        }
        with guard():
            self.calls.append((role, call.input, settings))
            self.entered.set()
        assert self.release.wait(20)
        if self.failure:
            raise self.failure
        w, h = size
        array = np.full(
            (3 if role == "lighting" else 1, h, w, 1 if role == "depth" else 3), 0.5, np.float32
        )
        if role == "normals":
            array[:] = 0
            array[..., 2] = 1
        path = self.root / output
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, prediction=array)
        return inference_result(request_id=request_id, role=role, output=output, path=path)

    def cancel(self, request_id):
        self.cancelled.append(request_id)

    def close(self):
        self.closed = True


class PreparationRuntime:
    def __init__(self):
        from etsy_listings.core.preparation.runtime import Capability

        self.capability = Capability(True, None, "1.0.0", installation_id="test")
        self.workers = []
        self.factory = PreparationWorker
        self.inspections = 0

    def inspect(self):
        self.inspections += 1
        return self.capability

    def selection(self, version, *, installation_id):
        from dataclasses import replace

        return replace(self.capability, engine_version=version, installation_id=installation_id)

    def worker(self, selected, *, cache_root):
        worker = self.factory(cache_root)
        self.workers.append(worker)
        return worker


def marigold_template(workspace_root, kind="single", name="shirt", renderer="marigold"):
    """Small deterministic garment photo for public HTTP/browser workflows."""
    from PIL import Image, ImageDraw

    from etsy_listings.core.render import load_template_config
    from etsy_listings.core.workspace import Workspace

    workspace = Workspace.discover(root_override=workspace_root)
    workspace.template_dir(name).mkdir()
    photo = Image.new("RGB", (64, 64), "white")
    ImageDraw.Draw(photo).rectangle((8, 8, 55, 55), fill="navy")
    photo.save(
        workspace.template_dir(name) / ("navy.png" if kind == "colour-matrix" else "scene.png")
    )
    if kind == "colour-matrix":
        second = Image.new("RGB", (64, 64), "white")
        ImageDraw.Draw(second).rectangle((8, 8, 55, 55), fill="ivory")
        second.save(workspace.template_dir(name) / "ivory.png")
    box = [{"x": x, "y": y} for x, y in [(12, 12), (51, 12), (51, 51), (12, 51)]]
    config = {"kind": kind, "renderer": {"type": renderer, "config": {}}}
    if kind == "multiple":
        config["placements"] = [
            {"id": identity, "colour": "Navy", "bounding_box": box}
            for identity in ["left-shirt", "right-shirt"]
        ]
    else:
        config["bounding_box"] = box
    CalibrationStore(workspace).write_config(name, load_template_config(config))
    return workspace


def interrupted_save(workspace, name="shirt") -> Path:
    """What a save leaves if the process dies after durable commit intent: a
    whole transaction, which any reader must treat as maybe still live."""
    payload = workspace.template_config_file(name).read_bytes()
    transaction = workspace.template_calibration_transaction(name)
    transaction.mkdir(parents=True)
    (transaction / "payload-0").write_bytes(payload)
    staged = {
        "destination": "template.yaml",
        "payload": "payload-0",
        "checksum": digest(payload),
        "backup": "backup-0",
    }
    (transaction / "manifest.json").write_text(
        json.dumps({"schema_version": 1, "commit_intent": True, "files": [staged]}),
        encoding="utf-8",
    )
    return transaction


def listing_with_marigold(workspace_root, *, prepare=False):
    """The fixture listing showing a single Marigold template, ``shirt``,
    optionally with a published synthetic generation it can render from."""
    from etsy_listings.core.preparation.artifacts import Artifacts
    from etsy_listings.core.workspace.listing_documents import ListingDocuments

    from tests.support.builders import FIXTURE_LISTING

    workspace = marigold_template(workspace_root)
    ListingDocuments(workspace).edit(
        FIXTURE_LISTING, lambda document: {**document, "media": [{"template": "shirt"}]}
    )
    if prepare:
        artifacts = Artifacts(workspace)
        inputs = artifacts.saved_inputs("shirt", evidence={None: "a" * 64})
        artifacts.publish(
            "shirt", inputs, {None: material_maps((64, 64))}, current_inputs=lambda: inputs
        )
    return workspace, workspace.load_listing(FIXTURE_LISTING)


def prepare_template(workspace, name="shirt", *, runtime=None):
    """Run ``name``'s explicit preparation with the controlled predictor and
    wait for it: real crops, retained evidence, fitting and publication."""
    import time

    from etsy_listings.core.application.preparation.coordinator import (
        PreparationRequest,
        Preparations,
    )
    from etsy_listings.core.workspace.calibration import CalibrationStore

    coordinator = Preparations(workspace, runtime=runtime or PreparationRuntime())
    coordinator.start()
    try:
        revision = CalibrationStore(workspace).read(name).revision
        job = coordinator.submit(
            name, PreparationRequest(config_revision=revision, request_id=f"prepare-{name}")
        )
        deadline = time.monotonic() + 60
        while coordinator.status(job.id).phase not in {"completed", "failed", "cancelled"}:
            assert time.monotonic() < deadline, "preparation did not finish"
            coordinator.events(
                job.id, after=coordinator.status(job.id).last_event_sequence, wait=0.2
            )
        finished = coordinator.status(job.id)
        assert finished.phase == "completed", finished.error
        return finished
    finally:
        coordinator.close()


def listing_with_prepared_marigold(workspace_root):
    """:func:`listing_with_marigold`'s listing, its ``shirt`` template prepared
    through the real queue, so it has evidence a position fit can use. The
    64px photo's crop is the whole photo: every padded quad is covered."""
    workspace, _ = listing_with_marigold(workspace_root)
    prepare_template(workspace)
    return workspace


def small_print(workspace_root, name="tee"):
    """A 128px photo whose 32px box's own crop stops well short of the
    padded quad, so positions need coverage inference."""
    from PIL import Image, ImageDraw

    from etsy_listings.core.render import load_template_config
    from etsy_listings.core.workspace import Workspace

    workspace = Workspace.discover(root_override=workspace_root)
    workspace.template_dir(name).mkdir()
    photo = Image.new("RGB", (128, 128), "white")
    ImageDraw.Draw(photo).rectangle((24, 24, 103, 103), fill="navy")
    photo.save(workspace.template_scene_image(name))
    box = [{"x": x, "y": y} for x, y in [(48, 48), (80, 48), (80, 80), (48, 80)]]
    config = {"kind": "single", "bounding_box": box, "renderer": {"type": "marigold"}}
    CalibrationStore(workspace).write_config(name, load_template_config(config))
    return workspace


def covered_small_print(workspace_root, name="tee"):
    """:func:`small_print`, prepared and covered at the default limits through
    the real queue: any wider limit leaves its padded quad short."""
    import time

    from etsy_listings.core.application.preparation.coordinator import Preparations
    from etsy_listings.core.config.settings import TemplatePositionLimits

    workspace = small_print(workspace_root, name)
    prepare_template(workspace, name)
    coordinator = Preparations(workspace, runtime=PreparationRuntime())
    coordinator.start()
    try:
        job = coordinator.cover(name, TemplatePositionLimits())
        assert job is not None
        deadline = time.monotonic() + 60
        while coordinator.status(job.id).phase not in {"completed", "failed", "cancelled"}:
            assert time.monotonic() < deadline, "coverage did not finish"
            coordinator.events(
                job.id, after=coordinator.status(job.id).last_event_sequence, wait=0.2
            )
        assert coordinator.status(job.id).phase == "completed"
    finally:
        coordinator.close()
    return workspace
