from __future__ import annotations

import json
import os
import shutil
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from threading import Event
from typing import Any

import pytest
from PIL import Image

from etsy_listings.core.render.config import AnyTemplate, dump_template_config, load_template_config
from etsy_listings.core.workspace import PathEscapesWorkspaceError, Workspace
from etsy_listings.core.workspace.calibration import (
    AutomaticMask,
    Calibration,
    CalibrationChangedError,
    CalibrationRequestReusedError,
    CalibrationStore,
    MaskEdit,
    MaskEditRefusedError,
    MaskPhotoMismatchError,
    MaskUnavailableError,
    Reset,
    Stroke,
    Undo,
)
from etsy_listings.core.workspace.template_state import (
    CalibrationRepairRequiredError,
    template_state,
)

from tests.support.source_files import crlf, identity

BOX = [{"x": 0, "y": 0}, {"x": 32, "y": 0}, {"x": 32, "y": 32}, {"x": 0, "y": 32}]
STROKE = MaskEdit(operations=[Stroke(type="stroke", mode="mask", diameter_px=8, points=[(16, 16)])])
UNDO = MaskEdit(operations=[Undo(type="undo")])


def make_store(root: Path) -> CalibrationStore:
    workspace = Workspace.discover(root_override=root)
    directory = workspace.template_dir("example")
    directory.mkdir(parents=True)
    Image.new("RGB", (32, 32), "white").save(directory / "scene.png")
    CalibrationStore(workspace).write_config(
        "example",
        load_template_config(
            {"kind": "single", "bounding_box": BOX, "renderer": {"type": "marigold", "config": {}}}
        ),
    )
    return CalibrationStore(workspace)


@pytest.fixture
def store(workspace_root: Path) -> CalibrationStore:
    return make_store(workspace_root)


def _png(value: int = 255) -> bytes:
    buffer = BytesIO()
    Image.new("L", (32, 32), value).save(buffer, format="PNG")
    return buffer.getvalue()


def _centre(png: bytes) -> object:
    return Image.open(BytesIO(png)).getpixel((16, 16))


def _install(
    store: CalibrationStore,
    saved: Calibration | None = None,
    *,
    value: int = 255,
    version: str = "v1",
    placement_id: str | None = None,
    reset_for_photo: bool = False,
    fresh: bool = False,
) -> Calibration:
    """Install an automatic mask over ``saved`` (the current calibration by default)."""
    return store.install_automatic(
        "example",
        AutomaticMask(_png(value), algorithm_version=version, placement_id=placement_id),
        expected_revision=(saved or store.read("example")).revision,
        reset_for_photo=reset_for_photo,
        fresh=fresh,
    )


def _save(
    store: CalibrationStore,
    saved: Calibration,
    request_id: str,
    config: AnyTemplate | None = None,
    *edits: MaskEdit,
) -> Calibration:
    """Save ``config`` (``saved``'s by default) over ``saved``'s revision."""
    return store.save(
        "example",
        saved.config if config is None else config,
        expected_revision=saved.revision,
        request_id=request_id,
        mask_edits=list(edits) or None,
    )


def _photo_warp(saved: Calibration, **config: object) -> AnyTemplate:
    return load_template_config(
        {
            **saved.config.model_dump(mode="json"),
            "renderer": {"type": "photo-warp", "config": config},
        }
    )


@contextmanager
def _interrupted(target: Path | None, message: str) -> Iterator[None]:
    """Fail the block's ``os.replace`` onto ``target``, and expect that failure."""
    original = os.replace

    def replace(source: str | Path, destination: str | Path) -> None:
        if target is not None and Path(destination) == target:
            raise RuntimeError(message)
        original(source, destination)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(os, "replace", replace)
        with pytest.raises(RuntimeError, match=message):
            yield


def test_save_commits_config_and_returns_stable_revision(store: CalibrationStore) -> None:
    saved = store.read("example")
    assert _save(store, saved, "first").revision == saved.revision
    assert store.read("example").config == saved.config


def test_interrupted_save_rolls_forward_and_cli_refuses_mixed_state(
    store: CalibrationStore,
) -> None:
    saved = store.read("example")
    updated = _photo_warp(saved)
    with _interrupted(store.workspace.template_config_file("example"), "power lost"):
        _save(store, saved, "interrupted", updated)
    with pytest.raises(CalibrationRepairRequiredError, match="transaction"):
        template_state(store.workspace, "example").require()
    restarted = CalibrationStore(store.workspace)
    assert restarted.read("example").config == updated
    assert _save(restarted, saved, "interrupted", updated).config == updated


def test_mask_strokes_undo_restart_and_reset_after_cache_deletion(
    store: CalibrationStore,
) -> None:
    saved = _install(store, version="test-v1")
    painted = _save(store, saved, "paint", None, STROKE)
    assert _centre(store.mask("example").edited) == 0
    restarted = CalibrationStore(store.workspace)
    undone = _save(restarted, painted, "undo", None, UNDO)
    assert restarted.mask("example").edited == _png()
    painted = _save(restarted, undone, "paint-again", None, STROKE)
    shutil.rmtree(store.workspace.cache("preparation"))
    assert restarted.mask("example").undo_count == 0
    with pytest.raises(MaskUnavailableError, match="Undo"):
        _save(restarted, painted, "lost-undo", None, UNDO)
    _save(restarted, painted, "reset", None, MaskEdit(operations=[Reset(type="reset")]))
    assert restarted.mask("example").edited == _png()


def test_duplicate_save_returns_exact_response_and_conflicts_cannot_overwrite(
    store: CalibrationStore,
) -> None:
    before = store.read("example")
    result = _save(store, before, "same")
    assert _save(store, before, "same") == result
    after = _save(store, result, "new", _photo_warp(before))
    # An old revision is stale; the last request ID with other content is a reuse.
    with pytest.raises(CalibrationChangedError):
        _save(store, before, "same")
    with pytest.raises(CalibrationRequestReusedError):
        _save(store, before, "new")
    assert store.read("example") == after


def test_mask_edits_no_mask_could_take_are_refused_and_write_nothing(
    store: CalibrationStore,
) -> None:
    saved = _install(store, version="test-v1")
    outside = MaskEdit(
        operations=[Stroke(type="stroke", mode="mask", diameter_px=8, points=[(64, 16)])]
    )
    for edits in ([outside], [STROKE, STROKE]):
        with pytest.raises(MaskEditRefusedError):
            _save(store, saved, "refused", None, *edits)
    assert store.read("example") == saved


def test_fresh_baseline_refresh_preserves_manual_corrections(store: CalibrationStore) -> None:
    saved = _install(store)
    saved = _install(store, saved, value=200, version="v2", fresh=True)
    assert store.mask("example").automatic == _png(200)
    saved = _save(store, saved, "brush", None, STROKE)
    edited = store.mask("example").edited
    _install(store, saved, version="v3", fresh=True)
    assert store.mask("example").automatic == _png(200)
    assert store.mask("example").edited == edited


def test_renderer_settings_roundtrip_is_durable_and_not_revision_identity(
    store: CalibrationStore,
) -> None:
    before = store.read("example")
    middle = _save(store, before, "photo", _photo_warp(before, shade={"opacity": 0.9}))
    _save(store, middle, "marigold", before.config)
    restarted = CalibrationStore(store.workspace)
    assert restarted.renderer_settings("example")["photo-warp"]["shade"]["opacity"] == 0.9
    assert restarted.read("example").revision == before.revision


def test_main_photo_change_refuses_mask_reuse_until_explicit_reset(
    store: CalibrationStore,
) -> None:
    saved = _install(store)
    Image.new("RGB", (32, 32), "black").save(
        store.workspace.template_main_photo("example", saved.config)
    )
    changed = store.read("example")
    assert changed.revision != saved.revision
    with pytest.raises(MaskPhotoMismatchError, match="Main photo changed"):
        store.mask("example")
    with pytest.raises(MaskUnavailableError):
        _install(store, changed)
    _install(store, changed, reset_for_photo=True)
    assert store.mask("example").edited == _png()


def test_multiple_masks_follow_stable_ids_through_reorder(store: CalibrationStore) -> None:
    config = load_template_config(
        {
            "kind": "multiple",
            "renderer": {"type": "marigold"},
            "placements": [
                {"id": "left-shirt", "colour": "Ivory", "bounding_box": BOX},
                {"id": "right-shirt", "colour": "Ivory", "bounding_box": BOX},
            ],
        }
    )
    CalibrationStore(store.workspace).write_config("example", config)
    saved = store.read("example")
    for placement_id, value in [("left-shirt", 100), ("right-shirt", 200)]:
        saved = _install(store, saved, value=value, placement_id=placement_id)
    dumped = config.model_dump(mode="json")
    _save(
        store,
        saved,
        "reorder",
        load_template_config({**dumped, "placements": list(reversed(dumped["placements"]))}),
    )
    assert _centre(store.mask("example", "left-shirt").edited) == 100
    with pytest.raises(MaskUnavailableError):
        store.mask("example")


def test_colour_matrix_main_photo_uses_ordinal_actual_filename(store: CalibrationStore) -> None:
    for filename in ["ivory.png", "Pepper.png", "amber.png"]:
        Image.new("RGB", (32, 32), "white").save(store.workspace.template_dir("example") / filename)
    config = load_template_config(
        {"kind": "colour-matrix", "bounding_box": BOX, "renderer": {"type": "marigold"}}
    )
    CalibrationStore(store.workspace).write_config("example", config)
    assert (
        store.workspace.template_main_photo("example", store.state("example").require()).name
        == "Pepper.png"
    )


@pytest.mark.parametrize(
    "checkpoint", ["intent", "settings", "edited", "metadata", "config", "receipt", "cleanup"]
)
def test_every_save_checkpoint_recovers_coherent_calibration(
    store: CalibrationStore, monkeypatch: pytest.MonkeyPatch, checkpoint: str
) -> None:
    before = _install(store)
    config = _photo_warp(before)
    workspace = store.workspace
    targets = {
        "intent": workspace.template_calibration_transaction("example") / "manifest.json",
        "settings": workspace.template_renderer_settings_file("example"),
        "edited": workspace.template_mask_file("example"),
        "metadata": workspace.template_mask_file("example", source="metadata"),
        "config": workspace.template_config_file("example"),
        "receipt": workspace.template_calibration_receipt("example"),
    }
    original_rmdir = os.rmdir

    def rmdir(path: str | Path, *, dir_fd: int | None = None) -> None:
        if Path(path) == workspace.template_calibration_transaction("example"):
            raise RuntimeError("interrupted checkpoint")
        original_rmdir(path, dir_fd=dir_fd)

    with (
        monkeypatch.context() as patch,
        _interrupted(targets.get(checkpoint), "interrupted checkpoint"),
    ):
        if checkpoint == "cleanup":
            patch.setattr(os, "rmdir", rmdir)
        _save(store, before, "recovery", config, STROKE)
    restarted = CalibrationStore(workspace)
    restored = restarted.read("example")
    if checkpoint == "intent":
        assert restored == before
        assert restarted.mask("example").edited == _png()
    else:
        assert restored.config == config
        assert _centre(restarted.mask("example").edited) == 0
        assert _save(restarted, before, "recovery", config, STROKE) == restored


@pytest.mark.parametrize("damage", ["payload", "last-payload", "manifest", "escaping-destination"])
def test_damaged_recovery_data_blocks_without_accepting_mixed_calibration(
    store: CalibrationStore, damage: str
) -> None:
    before = store.read("example")
    config_file = store.workspace.template_config_file("example")
    saved_config = config_file.read_bytes()
    with _interrupted(store.workspace.template_renderer_settings_file("example"), "interrupted"):
        _save(store, before, "damage", _photo_warp(before))
    transaction = store.workspace.template_calibration_transaction("example")
    manifest = transaction / "manifest.json"
    if damage == "payload":
        payload = json.loads(manifest.read_bytes())["files"][0]["payload"]
        (transaction / payload).write_bytes(b"corrupted")
    elif damage == "last-payload":
        payload = json.loads(manifest.read_bytes())["files"][-1]["payload"]
        (transaction / payload).write_bytes(b"corrupted")
    elif damage == "escaping-destination":
        document = json.loads(manifest.read_bytes())
        document["files"][-1]["destination"] = "../../escaped.json"
        manifest.write_bytes(json.dumps(document).encode())
    else:
        manifest.write_bytes(b"corrupted")
    with pytest.raises(CalibrationRepairRequiredError, match="repair"):
        CalibrationStore(store.workspace).read("example")
    assert not (store.workspace.root / "mockup-templates" / "escaped.json").exists()
    assert config_file.read_bytes() == saved_config


def test_damaged_brush_history_is_discarded_without_losing_mask(store: CalibrationStore) -> None:
    saved = _save(store, _install(store), "stroke", None, STROKE)
    painted = store.mask("example")
    store.workspace.template_brush_history("example").write_text(
        json.dumps({"checksum": painted.checksum, "strokes": [{}]}), encoding="utf-8"
    )
    assert store.mask("example").undo_count == 0
    with pytest.raises(MaskUnavailableError, match="Undo"):
        _save(store, saved, "undo-corrupt", None, UNDO)
    assert store.mask("example").edited == painted.edited


def test_concurrent_saves_share_one_template_lock_and_one_revision_wins(
    store: CalibrationStore,
) -> None:
    before = store.read("example")

    def save(opacity: float) -> str:
        config = _photo_warp(before, shade={"opacity": opacity})
        try:
            return _save(
                CalibrationStore(store.workspace), before, f"save-{opacity}", config
            ).revision
        except CalibrationChangedError:
            return "conflict"

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(save, [0.2, 0.8]))
    assert results.count("conflict") == 1
    assert store.read("example").revision in results


def test_switching_back_restores_last_saved_renderer_settings(store: CalibrationStore) -> None:
    original = store.read("example")
    configured = _photo_warp(original, shade={"opacity": 0.9})
    first = _save(store, original, "configure-photo", configured)
    marigold = store.select_renderer(
        "example", "marigold", expected_revision=first.revision, request_id="select-marigold"
    )
    photo = store.select_renderer(
        "example", "photo-warp", expected_revision=marigold.revision, request_id="select-photo"
    )
    assert photo.config == configured


def test_missing_automatic_baseline_does_not_overwrite_saved_edits(
    store: CalibrationStore,
) -> None:
    _save(store, _install(store), "stroke", None, STROKE)
    edited = store.mask("example").edited
    store.workspace.template_mask_file("example", source="automatic").unlink()
    with pytest.raises(CalibrationRepairRequiredError, match="baseline"):
        _install(store, version="v2")
    assert store.workspace.template_mask_file("example").read_bytes() == edited


def test_template_alias_saves_share_canonical_directory_lock(store: CalibrationStore) -> None:
    alias = store.workspace.template_dir("alias")
    alias.symlink_to(store.workspace.template_dir("example"), target_is_directory=True)
    before = store.read("example")
    config = _photo_warp(before)
    started, finished = Event(), Event()

    def save_alias() -> str:
        started.set()
        try:
            store.save("alias", config, expected_revision=before.revision, request_id="alias-save")
        except CalibrationChangedError:
            return "conflict"
        else:
            return "saved"
        finally:
            finished.set()

    with ThreadPoolExecutor(max_workers=1) as executor:
        with store.lock("example"):
            pending = executor.submit(save_alias)
            assert started.wait(2)
            assert not finished.wait(0.2)
            _save(store, before, "original-save", config)
        assert pending.result(timeout=5) == "conflict"
    assert store.read("alias").config == store.read("example").config


def test_template_alias_cannot_escape_workspace(store: CalibrationStore, tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    store.workspace.template_dir("escape").symlink_to(outside, target_is_directory=True)
    with pytest.raises(PathEscapesWorkspaceError):
        store.read("escape")
    assert list(outside.iterdir()) == []


@pytest.mark.parametrize("placement_id", [None, "unknown"])
def test_unavailable_mask_is_not_a_main_photo_mismatch(
    store: CalibrationStore, placement_id: str | None
) -> None:
    with pytest.raises(MaskUnavailableError) as refusal:
        store.mask("example", placement_id)
    assert type(refusal.value) is MaskUnavailableError
    assert not isinstance(refusal.value, MaskPhotoMismatchError)


def test_repeated_photo_identity_tracks_replaced_pixels(store: CalibrationStore) -> None:
    config = store.state("example").require()
    first = store.photo_identity("example", config)
    assert store.photo_identity("example", config) == first
    path = store.workspace.template_main_photo("example", config)
    Image.new("RGB", first.size, (21, 37, 83)).save(path)
    second = store.photo_identity("example", config)
    assert second.pixels != first.pixels
    assert store.photo_identity("example", config) == second


HAND_CALIBRATED = """\
# Front-on flat lay, calibrated by hand.
kind: single
bounding_box:   # corners, clockwise
  - {x: 0, y: 0}
  - {x: 32, y: 0}
  - {x: 32, y: 32}
  - {x: 0, y: 32}
renderer:
  type: marigold
  config:
    appearance:
      fabric_texture: 0.25   # subtle
"""


def _hand_calibrated(store: CalibrationStore) -> Path:
    path = store.workspace.template_config_file("example")
    path.write_bytes(crlf(HAND_CALIBRATED).encode("utf-8"))
    return path


def _with_texture(store: CalibrationStore, texture: float) -> AnyTemplate:
    dumped: dict[str, Any] = dump_template_config(store.read("example").config)
    dumped["renderer"]["config"]["appearance"]["fabric_texture"] = texture
    return load_template_config(dumped)


@pytest.mark.parametrize("writer", ["save", "write_config"])
def test_a_save_edits_only_the_changed_value_in_template_yaml(
    store: CalibrationStore, writer: str
) -> None:
    """ADR-0055: a model dump carries every default and reads `0` as `0.0`,
    but the file changes only where the calibration did."""
    path = _hand_calibrated(store)
    updated = _with_texture(store, 0.5)

    if writer == "save":
        _save(store, store.read("example"), "texture", updated)
    else:
        CalibrationStore(store.workspace).write_config("example", updated)

    expected = HAND_CALIBRATED.replace("fabric_texture: 0.25", "fabric_texture: 0.5")
    assert path.read_bytes() == crlf(expected).encode("utf-8")
    assert store.read("example").config == updated


def test_an_unchanged_save_leaves_template_yaml_alone(store: CalibrationStore) -> None:
    path = _hand_calibrated(store)
    before = identity(path)

    _save(store, store.read("example"), "same")

    assert identity(path) == before
