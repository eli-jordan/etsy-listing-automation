"""Template swatches persist in `.cache/cache.db` across restarts without writing `.cache/swatches/`
files and invalidate when the photo's file_version or template bounding box changes."""

from __future__ import annotations

import pytest
import yaml
from PIL import Image

from etsy_listings.core.render.io import load_template_base
from etsy_listings.core.workspace import template_swatch as swatch_mod
from etsy_listings.core.workspace.template_swatch import template_swatch, template_swatches
from etsy_listings.core.workspace.workspace import Workspace


def test_swatch_persists_in_cache_db_across_restarts_without_swatch_files(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base)
    assert first.startswith("#")
    assert len(first) == 7
    assert not workspace.cache("swatches").exists()

    swatch_mod._SWATCH_CACHE.clear()

    def refuse_sample(*_args: object, **_kwargs: object) -> str:
        raise AssertionError("re-sampled photo instead of reading template_swatches from cache.db")

    monkeypatch.setattr(swatch_mod, "_sample_hex", refuse_sample)

    assert template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base) == first


def test_swatch_invalidates_when_photo_file_version_changes(workspace: Workspace) -> None:
    first = template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base)
    photo_path = workspace.scene_photo("flat-lay-01", "black").path
    with Image.open(photo_path) as existing:
        size = existing.size
    Image.new("RGB", size, (220, 10, 20)).save(photo_path)
    swatch_mod._SWATCH_CACHE.clear()

    refreshed = template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base)

    assert refreshed != first
    assert refreshed == "#dc0a14"


def test_swatch_invalidates_when_bounding_box_changes(workspace: Workspace) -> None:
    photo_path = workspace.scene_photo("flat-lay-01", "black").path
    image = Image.new("RGB", (200, 200), (20, 40, 200))
    image.paste((220, 30, 30), (0, 0, 100, 100))
    image.save(photo_path)

    config_path = workspace.template_config_file("flat-lay-01")
    doc = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    doc["bounding_box"] = [
        {"x": 10, "y": 10},
        {"x": 80, "y": 10},
        {"x": 80, "y": 80},
        {"x": 10, "y": 80},
    ]
    config_path.write_text(yaml.safe_dump(doc), encoding="utf-8")
    swatch_mod._SWATCH_CACHE.clear()

    top_left = template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base)
    assert top_left == "#dc1e1e"

    doc["bounding_box"] = [
        {"x": 110, "y": 110},
        {"x": 180, "y": 110},
        {"x": 180, "y": 180},
        {"x": 110, "y": 180},
    ]
    config_path.write_text(yaml.safe_dump(doc), encoding="utf-8")
    swatch_mod._SWATCH_CACHE.clear()

    bottom_right = template_swatch(workspace, "flat-lay-01", "black", photo=load_template_base)
    assert bottom_right == "#1428c8"


def test_batch_swatches_match_the_single_colour_answers(workspace: Workspace) -> None:
    singles = {
        colour: template_swatch(workspace, "flat-lay-01", colour)
        for colour in workspace.template_colours("flat-lay-01")
    }
    swatch_mod._SWATCH_CACHE.clear()

    assert template_swatches(workspace, "flat-lay-01") == singles


def test_batch_swatches_read_persisted_shades_without_resampling(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = template_swatches(workspace, "flat-lay-01", ["black", "ivory"])
    swatch_mod._SWATCH_CACHE.clear()

    def refuse_sample(*_args: object, **_kwargs: object) -> str:
        raise AssertionError("re-sampled photo instead of reading template_swatches from cache.db")

    monkeypatch.setattr(swatch_mod, "_sample_hex", refuse_sample)

    assert template_swatches(workspace, "flat-lay-01", ["black", "ivory"]) == first


def test_batch_swatches_leave_out_missing_and_unreadable_photos(workspace: Workspace) -> None:
    workspace.template_base_image("flat-lay-01", "ivory").write_bytes(b"not a png")

    found = template_swatches(workspace, "flat-lay-01", ["black", "ivory", "nope", "../x"])

    assert set(found) == {"black"}


def test_photos_never_sampled_are_saved_in_one_write(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    for colour, shade in {"black": (10, 10, 10), "ivory": (240, 230, 200)}.items():
        photo = workspace.scene_photo("flat-lay-01", colour).path
        with Image.open(photo) as existing:
            size = existing.size
        Image.new("RGB", size, shade).save(photo)
    saves: list[int] = []
    real = swatch_mod._save_swatches

    def counting(workspace: Workspace, rows: list[tuple[str, str, str]]) -> None:
        saves.append(len(rows))
        real(workspace, rows)

    monkeypatch.setattr(swatch_mod, "_save_swatches", counting)

    found = template_swatches(workspace, "flat-lay-01", ["black", "ivory"])

    assert found == {"black": "#0a0a0a", "ivory": "#f0e6c8"}
    assert saves == [2]
    swatch_mod._SWATCH_CACHE.clear()
    monkeypatch.setattr(swatch_mod, "_sample_hex", None)
    assert template_swatches(workspace, "flat-lay-01", ["black", "ivory"]) == found
