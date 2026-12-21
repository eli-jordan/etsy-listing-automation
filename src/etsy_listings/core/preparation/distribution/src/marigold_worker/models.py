"""Pinned models. Imported only inside the isolated inference process."""

from __future__ import annotations

import gc
import importlib.metadata
import platform
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from .protocol import (
    CHECKPOINT_REVISIONS,
    PROCESSING_RESOLUTION,
    SEED,
    Capabilities,
    Device,
    InferenceMetadata,
    InferenceSettings,
    Role,
    Transforms,
)

MODELS: dict[Role, tuple[str, str, str]] = {
    "normals": (
        "prs-eth/marigold-normals-v1-1",
        "MarigoldNormalsPipeline",
        CHECKPOINT_REVISIONS["normals"],
    ),
    "lighting": (
        "prs-eth/marigold-iid-lighting-v1-1",
        "MarigoldIntrinsicsPipeline",
        CHECKPOINT_REVISIONS["lighting"],
    ),
    "depth": (
        "prs-eth/marigold-depth-v1-1",
        "MarigoldDepthPipeline",
        CHECKPOINT_REVISIONS["depth"],
    ),
}
PACKAGES = (
    "torch",
    "diffusers",
    "transformers",
    "accelerate",
    "huggingface-hub",
    "numpy",
    "pillow",
    "safetensors",
    "scipy",
)
MODEL_RAM_BUDGET = 4 * 1024**3


class Models:
    def __init__(self, weights: Path) -> None:
        import diffusers  # noqa: PLC0415 -- heavy optional dependency: loaded on the model thread (comment below)
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        # Native SciPy BLAS DLL loading stalled after the control reader started.
        # Resolve pipeline dependencies on the model thread before the handshake.
        self.pipeline_classes = {
            role: getattr(diffusers, pipeline_class)
            for role, (_, pipeline_class, _) in MODELS.items()
        }

        self.device = _device()
        torch.set_num_threads(4)
        self.weights = weights
        self.pipe: Any = None
        self.role: Role | None = None
        self.model_bytes = 0

    def capabilities(self) -> Capabilities:
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        return Capabilities(
            engine_version=importlib.metadata.version("etsy-marigold-worker"),
            roles=list(MODELS),
            cuda=self.device == "cuda",
            device=self.device,
            gpu=torch.cuda.get_device_name() if self.device == "cuda" else _apple_chip(),
            cuda_version=torch.version.cuda,
            model_ram_budget=MODEL_RAM_BUDGET,
            resident_models=1,
            installed_packages={
                d.metadata["Name"].lower().replace("_", "-"): d.version
                for d in importlib.metadata.distributions()
                if d.metadata["Name"]
            },
            packages={p: importlib.metadata.version(p) for p in PACKAGES},
        )

    def infer(
        self, role: Role, image: Image.Image, settings: InferenceSettings
    ) -> tuple[NDArray[np.float32], InferenceMetadata]:
        import psutil  # noqa: PLC0415 -- optional dependency: worker environment only
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        checkpoint, _pipeline_class, revision = MODELS[role]
        started = time.perf_counter()
        reused = self.role == role
        if not reused:
            self._load(role)
        load_seconds = time.perf_counter() - started
        if self.device == "cuda":
            torch.cuda.reset_peak_memory_stats()
        started = time.perf_counter()
        with torch.inference_mode():
            result = self.pipe(
                image,
                generator=self._generator(),
                processing_resolution=PROCESSING_RESOLUTION,
                batch_size=1,
                output_uncertainty=False,
                match_input_resolution=True,
                resample_method_input="bilinear",
                resample_method_output="bilinear",
                **settings.model_dump(),
            )
        self._synchronize()
        elapsed = time.perf_counter() - started
        prediction = np.asarray(result.prediction, dtype=np.float32)
        properties = dict(getattr(self.pipe, "target_properties", {}))
        if role == "lighting":
            _check_intrinsic_properties(properties)
        processed, padding, original = self.pipe.image_processor.preprocess(
            image,
            processing_resolution=PROCESSING_RESOLUTION,
            resample_method_input="bilinear",
            device=torch.device("cpu"),
            dtype=torch.float32,
        )
        peak_allocated, peak_reserved = self._memory()
        metadata = InferenceMetadata(
            checkpoint=checkpoint,
            revision=revision,
            role=role,
            seed=SEED,
            processing_resolution=PROCESSING_RESOLUTION,
            settings=settings,
            target_properties=properties,
            normal_frame="x right, y up, z toward viewer; image rows down",
            transforms=Transforms(
                original_crop_hw=list(original),
                processed_padded_hw=list(processed.shape[-2:]),
                padding=list(padding),
                output_pixel_centres="integer pixel centres aligned to original crop",
            ),
            load_seconds=load_seconds,
            inference_seconds=elapsed,
            warm_reuse=reused,
            resident_model_bytes=self.model_bytes,
            peak_allocated_bytes=peak_allocated,
            peak_reserved_bytes=peak_reserved,
            process_rss_bytes=psutil.Process().memory_info().rss,
            **self.capabilities().model_dump(),
        )
        return prediction, metadata

    def _load(self, role: Role) -> None:
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        _, _, revision = MODELS[role]
        # Bound retained pipelines to one. On CUDA, components of only that
        # pipeline enter the GPU via accelerate's model_cpu_offload hooks; MPS
        # shares memory with the CPU, so the pipeline moves there whole (ADR-0054).
        self.pipe = None
        self.role = None
        gc.collect()
        if self.device == "cuda":
            torch.cuda.empty_cache()
        else:
            torch.mps.empty_cache()
        pipe = self.pipeline_classes[role].from_pretrained(
            str(self.weights / revision),
            variant="fp16",
            torch_dtype=torch.float16,
            local_files_only=True,
        )
        self.model_bytes = _resident_bytes(pipe)
        if self.model_bytes > MODEL_RAM_BUDGET:
            raise RuntimeError("Pinned pipeline exceeds the supported 4 GiB model RAM budget")
        if self.device == "cuda":
            pipe.enable_model_cpu_offload()
        else:
            pipe.to("mps")
            if role == "lighting":
                pipe.ensemble_intrinsics = _on_cpu(pipe.ensemble_intrinsics)
        pipe.vae.enable_tiling()
        pipe.set_progress_bar_config(disable=True)
        self.pipe, self.role = pipe, role

    def _generator(self) -> Any:
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        # diffusers refuses a generator on another accelerator than the
        # pipeline's, but draws on a CPU generator and moves the latents.
        return torch.Generator(device="cuda" if self.device == "cuda" else "cpu").manual_seed(SEED)

    def _synchronize(self) -> None:
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        if self.device == "cuda":
            torch.cuda.synchronize()
        else:
            torch.mps.synchronize()

    def _memory(self) -> tuple[int, int]:
        """Allocated and reserved bytes."""
        import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

        if self.device == "cuda":
            return torch.cuda.max_memory_allocated(), torch.cuda.max_memory_reserved()
        # MPS keeps no peak statistics; these are the levels after the call.
        return torch.mps.current_allocated_memory(), torch.mps.driver_allocated_memory()


def _on_cpu(ensemble: Callable[..., tuple[Any, Any]]) -> Callable[..., tuple[Any, Any]]:
    """MPS's sort kernel aborts the process on the 5-D tensor whose median the
    intrinsics pipeline takes, so that median runs on the CPU. A median picks
    one member, so the float32 round trip returns the fp16 value unchanged."""

    def ensemble_on_cpu(targets: Any, *args: Any, **kwargs: Any) -> tuple[Any, Any]:
        prediction, uncertainty = ensemble(targets.float().cpu(), *args, **kwargs)
        back = {"device": targets.device, "dtype": targets.dtype}
        return prediction.to(**back), None if uncertainty is None else uncertainty.to(**back)

    return ensemble_on_cpu


def _device() -> Device:
    import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

    if platform.system() == "Windows" and torch.cuda.is_available():
        return "cuda"
    if platform.system() == "Darwin" and torch.backends.mps.is_available():
        return "mps"
    raise RuntimeError(
        "Native Windows with CUDA, or macOS on Apple silicon, is required. On Windows, "
        "install a compatible NVIDIA driver, then run etsy-listings marigold setup."
    )


def _apple_chip() -> str:
    import subprocess  # noqa: PLC0415 -- only the macOS path asks sysctl

    try:
        return (
            subprocess.run(
                ["sysctl", "-n", "machdep.cpu.brand_string"],
                capture_output=True,
                text=True,
                check=True,
                timeout=5,
            ).stdout.strip()
            or "Apple GPU"
        )
    except (OSError, subprocess.SubprocessError):
        return "Apple GPU"


def _resident_bytes(pipe: Any) -> int:
    """Bytes held by the pipeline's module parameters and buffers, counting
    storage shared between components once."""
    import torch  # noqa: PLC0415 -- heavy optional dependency: torch loads on first model use, not on import

    tensors = {}
    for component in pipe.components.values():
        if isinstance(component, torch.nn.Module):
            for tensor in list(component.parameters()) + list(component.buffers()):
                tensors[tensor.data_ptr()] = tensor.nelement() * tensor.element_size()
    return sum(tensors.values())


def _check_intrinsic_properties(properties: dict[str, Any]) -> None:
    if properties.get("target_names") != ["albedo", "shading", "residual"] or any(
        properties[k]["prediction_space"] != "linear" for k in properties["target_names"]
    ):
        raise ValueError("Unsupported intrinsic property ordering or colour space")
