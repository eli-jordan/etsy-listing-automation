from __future__ import annotations

import hashlib
import sqlite3
import threading
import time
from collections import Counter
from collections.abc import Collection, Iterable, Iterator, Mapping
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import numpy as np
from PIL import Image

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.preparation.artifacts import (
    ArtifactError,
    PhotoIdentity,
    PlacementArtifact,
    PlacementInput,
    PreparationInputs,
    Record,
    StalePreparationError,
    arrays_of,
    descriptors,
    file_checksum,
    numerical_digest,
    read_maps,
)
from etsy_listings.core.preparation.evidence_reader import (
    CropEvidence,
    EvidenceReader,
    placement_key,
)
from etsy_listings.core.preparation.numerics import Placement, prepare
from etsy_listings.core.render.config import (
    AnyTemplate,
    BoundingBox,
    LayerBoxes,
    MarigoldInference,
    MultipleTemplate,
)
from etsy_listings.core.render.material import MaterialMaps
from etsy_listings.core.render.positions import PositionLimits, padded_box
from etsy_listings.core.telemetry import timed
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.calibration import CalibrationStore, json_bytes
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.template_state import template_state

_RECORD = "fit.json"
_ARCHIVE = "maps.npz"
_MAX_RECORD_BYTES = 1024 * 1024


class PositionCoverageError(ArtifactError):
    reason = "missing_maps"


class FitInputs(Record):
    template: str
    photo: PhotoIdentity
    placement: PlacementInput
    """The placement at the listing's posed quad, with the template's mask
    and the semantic digest of the evidence it is fitted from."""
    inference: MarigoldInference
    compatibility: Literal["material-v1"] = "material-v1"

    def key(self) -> str:
        return hashlib.sha256(json_bytes(self.model_dump(mode="json"))).hexdigest()


class FitRecord(Record):
    schema_version: Literal[1]
    inputs: FitInputs
    artifact: PlacementArtifact


@dataclass(frozen=True)
class FitRequest:
    inputs: FitInputs
    evidence: CropEvidence

    @property
    def key(self) -> str:
        return self.inputs.key()


@dataclass(frozen=True)
class PositionFit:
    maps: MaterialMaps
    digest: str
    """The fit's numerical content digest (:func:`numerical_digest`)."""


def scene_map_content(content_digest: str, fits: Mapping[str | None, PositionFit]) -> str:
    return scene_map_content_digests(content_digest, {key: fit.digest for key, fit in fits.items()})


def scene_map_content_digests(content_digest: str, fit_digests: Mapping[str | None, str]) -> str:
    if not fit_digests:
        return content_digest
    document = {
        "generation": content_digest,
        "fits": {placement_key(key): digest for key, digest in fit_digests.items()},
    }
    return hashlib.sha256(json_bytes(document)).hexdigest()


def template_boxes(config: AnyTemplate) -> dict[str | None, BoundingBox]:
    if isinstance(config, MultipleTemplate):
        return {p.id: p.bounding_box for p in config.placements}
    return {None: config.bounding_box}


def positioned_quads(config: AnyTemplate, boxes: LayerBoxes) -> dict[str | None, BoundingBox]:
    own = template_boxes(config)
    return {key: box for key, box in boxes.items() if key in own and box != own[key]}


def padded_quads(
    config: AnyTemplate, limits: PositionLimits
) -> dict[str | None, BoundingBox] | None:
    """Each layer's padded quad under ``limits`` (:func:`padded_box`): what
    its evidence must cover for any allowed position to be fitted. ``None``
    when one crosses the homography's horizon and no evidence ever can."""
    try:
        return {key: padded_box(box, limits) for key, box in template_boxes(config).items()}
    except ValueError:
        return None


def _quad(box: BoundingBox) -> tuple[tuple[float, float], ...]:
    return tuple((point.x, point.y) for point in box)


def _with_quads(
    inputs: PreparationInputs, quads: Mapping[str | None, BoundingBox]
) -> PreparationInputs:
    placements = tuple(
        p.model_copy(update={"quad": _quad(quads[p.id])})
        for p in inputs.placements
        if p.id in quads
    )
    return inputs.model_copy(update={"placements": placements})


_GUARD = threading.Lock()
_WRITING: set[str] = set()
_LEASED: Counter[str] = Counter()
_FITS: BoundedCache[tuple[Any, ...], PositionFit] = BoundedCache(
    256 * 1024 * 1024,
    size=lambda fit: sum(a.nbytes for a in arrays_of(fit.maps).values()),
)
_FIT_DIGESTS: BoundedCache[tuple[Any, ...], str] = BoundedCache(1024)


class PositionFits:
    def __init__(self, workspace: Workspace) -> None:
        self.workspace = workspace
        self.evidence = EvidenceReader(workspace)
        self.calibration = CalibrationStore(workspace)

    def requests(
        self, template: str, inputs: PreparationInputs, quads: Mapping[str | None, BoundingBox]
    ) -> dict[str | None, FitRequest]:
        if not quads:
            return {}
        posed = _with_quads(inputs, quads)
        selected = self.evidence.select(posed, self.evidence.current(template))
        requests = {}
        for placement in posed.placements:
            evidence = selected.get(placement_key(placement.id))
            if evidence is None:
                raise PositionCoverageError(
                    f"Mockup template '{template}' needs Marigold inference to cover listing "
                    "positions.\nSaving the position queues it in the background; plan "
                    "again once that preparation finishes."
                )
            requests[placement.id] = FitRequest(
                FitInputs(
                    template=template,
                    photo=inputs.photo,
                    placement=placement.model_copy(update={"evidence": evidence.semantic_digest()}),
                    inference=inputs.inference,
                ),
                evidence,
            )
        return requests

    def covers(
        self,
        template: str,
        inputs: PreparationInputs,
        quads: Mapping[str | None, BoundingBox],
        *,
        verify: bool = True,
    ) -> bool:
        """``verify=False`` takes the evidence files as sound, for a quick answer."""
        posed = _with_quads(inputs, quads)
        selected = self.evidence.select(posed, self.evidence.current(template), verify=verify)
        return len(selected) == len(posed.placements)

    @contextmanager
    def lease(self, keys: Iterable[str]) -> Iterator[None]:
        """Holds ``keys`` against :meth:`prune`, whether or not they exist yet."""
        held = list(keys)
        with _GUARD:
            _LEASED.update(held)
        try:
            yield
        finally:
            with _GUARD:
                _LEASED.subtract(held)
                for key in held:
                    if _LEASED[key] <= 0:
                        del _LEASED[key]

    def _fit_signature(self, request: FitRequest) -> tuple[Any, ...] | None:
        directory = self.workspace.position_fit(request.key)
        try:
            return (
                str(directory).casefold(),
                *file_version(directory / _RECORD),
                *file_version(directory / _ARCHIVE),
            )
        except OSError:
            return None

    def read(self, request: FitRequest) -> PositionFit | None:
        signature = self._fit_signature(request)
        if signature is None:
            return None
        cached = _FITS.get(signature)
        if cached is not None:
            return cached
        directory = self.workspace.position_fit(request.key)
        try:
            fit = self._load(directory, request.inputs)
        except (OSError, ValueError):
            return None
        _FITS.put(signature, fit)
        _FIT_DIGESTS.put(signature, fit.digest)
        _save_fit_digest(self.workspace, request.key, repr(signature), fit.digest)
        return fit

    def ensure_digest(self, request: FitRequest) -> str:
        """The validated numerical digest of ``request``'s fit without pinning its float32 maps."""
        signature = self._fit_signature(request)
        if signature is not None:
            cached = _FIT_DIGESTS.get(signature)
            if cached is not None:
                return cached
            saved = _load_fit_digest(self.workspace, request.key, repr(signature))
            if saved is not None:
                _FIT_DIGESTS.put(signature, saved)
                return saved
        fit = self.ensure(request)
        if (refreshed := self._fit_signature(request)) is not None:
            _FIT_DIGESTS.put(refreshed, fit.digest)
            _save_fit_digest(self.workspace, request.key, repr(refreshed), fit.digest)
        return fit.digest

    def ensure(self, request: FitRequest) -> PositionFit:
        key = request.key
        with keyed_lock(f"{str(self.workspace.root).casefold()}|position-fit|{key}"):
            found = self.read(request)
            if found is not None:
                return found
            self._store(request, self._fit(request))
            found = self.read(request)
            if found is None:
                raise ArtifactError("Position fit failed validation; prepare the template again")
            return found

    @timed("position.fit")
    def _fit(self, request: FitRequest) -> MaterialMaps:
        inputs = request.inputs
        placement = inputs.placement
        with self.calibration.lock(inputs.template):
            config = template_state(self.workspace, inputs.template).require()
            path = self.workspace.template_main_photo(inputs.template, config)
            with Image.open(path) as photo:
                base = np.array(photo.convert("RGB"), np.uint8)
            mask = self.calibration.mask(inputs.template, placement.id)
        if (
            hashlib.sha256(base.tobytes()).hexdigest() != inputs.photo.pixels
            or mask.checksum != placement.mask
        ):
            raise StalePreparationError("Template photo or mask changed; plan the listing again")
        with Image.open(BytesIO(mask.edited)) as image:
            visibility = np.array(image.convert("L"), np.float32) / np.float32(255)
        evidence = self.evidence.load(
            request.evidence,
            PreparationInputs(
                photo=inputs.photo, placements=(placement,), inference=inputs.inference
            ),
        )
        quad = np.array(placement.quad, np.float32)
        return prepare(base, Placement(quad, visibility), evidence).maps

    def _store(self, request: FitRequest, maps: MaterialMaps) -> None:
        key = request.key
        final = self.workspace.position_fit(key)
        staging = final.with_name(f".{key}-{uuid4().hex}")
        with _GUARD:
            _WRITING.add(staging.name)
        try:
            staging.mkdir(parents=True)
            archive = staging / _ARCHIVE
            with archive.open("wb") as stream:
                canonical: dict[str, Any] = {
                    name: np.ascontiguousarray(array) for name, array in arrays_of(maps).items()
                }
                np.savez(stream, **canonical)
            record = FitRecord(
                schema_version=1,
                inputs=request.inputs,
                artifact=PlacementArtifact(
                    id=request.inputs.placement.id,
                    checksum=file_checksum(archive),
                    extent=maps.extent,
                    arrays=descriptors(maps),
                ),
            )
            write_bytes_atomic(
                staging / _RECORD, json_bytes(record.model_dump(mode="json")), durable=True
            )
            if final.exists():
                self.workspace.remove_position_fit(key)
            with suppress(FileExistsError, PermissionError):
                staging.rename(final)  # another process stored the same fit first
        finally:
            if staging.exists():
                self.workspace.remove_position_fit(staging.name)
            with _GUARD:
                _WRITING.discard(staging.name)

    @staticmethod
    def _load(directory: Path, expected: FitInputs) -> PositionFit:
        path = directory / _RECORD
        if path.stat().st_size > _MAX_RECORD_BYTES:
            raise ArtifactError("Position fit record exceeds size limit")
        record = FitRecord.model_validate_json(path.read_bytes())
        if record.inputs != expected or record.inputs.key() != directory.name:
            raise ArtifactError("Position fit belongs to other inputs")
        photo = expected.photo
        maps = read_maps(directory / _ARCHIVE, record.artifact, (photo.width, photo.height))
        return PositionFit(maps, numerical_digest({record.artifact.id: maps}))

    def prune(self, keep: Collection[str], *, since: float | None = None) -> list[str]:
        removed = []
        for name in self.workspace.position_fits():
            with _GUARD:
                busy = name in _WRITING or name in _LEASED
            if name in keep or busy or self._modified_since(name, since):
                continue
            self.workspace.remove_position_fit(name)
            _delete_fit_digest(self.workspace, name)
            removed.append(name)
        return removed

    def _modified_since(self, name: str, since: float | None) -> bool:
        if since is None:
            return False
        try:
            return self.workspace.position_fit(name).stat().st_mtime >= since
        except OSError:
            return True


def _load_fit_digest(workspace: Workspace, fit_key: str, fit_stamp: str) -> str | None:
    def query(conn: sqlite3.Connection) -> str | None:
        row = conn.execute(
            "SELECT digest FROM fit_digests WHERE fit_key = ? AND fit_stamp = ?",
            (fit_key, fit_stamp),
        ).fetchone()
        return row[0] if row is not None and isinstance(row[0], str) else None

    with suppress(OSError, sqlite3.Error):
        return cache_db(workspace).read_with_recovery(query)
    return None


def _save_fit_digest(workspace: Workspace, fit_key: str, fit_stamp: str, digest: str) -> None:
    def persist(conn: sqlite3.Connection) -> None:
        conn.execute(
            "INSERT OR REPLACE INTO fit_digests (fit_key, fit_stamp, digest) VALUES (?, ?, ?)",
            (fit_key, fit_stamp, digest),
        )

    with suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(persist)


def _delete_fit_digest(workspace: Workspace, fit_key: str) -> None:
    def remove(conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM fit_digests WHERE fit_key = ?", (fit_key,))

    with suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(remove)


def scan_started() -> float:
    """A ``since`` for :meth:`PositionFits.prune`, taken before its ``keep``."""
    return time.time()
