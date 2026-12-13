"""The layer renderer's warm worker (technical design, *The Node renderer*, *Protocol*), against
a fake worker replaying recorded answers (P6)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.layers.renderer import (
    FontFile,
    LayerRenderer,
    LayerRenderError,
    LayerScene,
    RenderJob,
    shared_renderer,
    using_renderer,
)

from tests.support import fake_layer_worker

FAKE = Path(fake_layer_worker.__file__)
SCENE = LayerScene(
    layers=[{"id": "t", "type": "text", "text": "Hi", "x": 4, "y": 4}],
    components=[],
    context={"listing": {"name": "demo"}},
)
ISSUE = {"level": "warning", "code": "missing", "path": "listing.field.x", "message": "No value"}


def _renderer(tmp_path: Path, answers: dict, *, timeout: float = 10.0) -> LayerRenderer:
    recorded = tmp_path / "answers.json"
    recorded.write_text(json.dumps(answers))
    return LayerRenderer(lambda: [sys.executable, str(FAKE), str(recorded)], timeout=timeout)


def _job(tmp_path: Path) -> RenderJob:
    return RenderJob(
        size=(3, 2),
        base=tmp_path / "scene.png",
        scene=SCENE,
        assets={"common-media/a.png": tmp_path / "a.png"},
        fonts=[FontFile("Pacifico", 400, tmp_path / "Pacifico.ttf")],
    )


def _requests(tmp_path: Path) -> list[str]:
    return (tmp_path / "answers.json.calls").read_text().split()


def test_render_writes_a_png_from_the_raw_pixels_and_returns_the_issues(tmp_path: Path) -> None:
    answers = {"render": [{"ok": True, "issues": [ISSUE], "fill": [10, 20, 30, 255]}]}
    out = tmp_path / "out" / "entry.png"
    out.parent.mkdir()

    with _renderer(tmp_path, answers) as renderer:
        result = renderer.render(_job(tmp_path), out)

    assert result.issues == [ISSUE]
    with Image.open(out) as png:
        assert png.format == "PNG"
        assert png.mode == "RGBA"
        assert png.size == (3, 2)
        assert png.getpixel((2, 1)) == (10, 20, 30, 255)
    assert [p.name for p in out.parent.iterdir()] == ["entry.png"]


def test_one_warm_process_answers_every_request(tmp_path: Path) -> None:
    answers = {
        "issues": [{"ok": True, "issues": [ISSUE]}],
        "version": [fake_layer_worker.RECORDED_VERSION],
    }
    with _renderer(tmp_path, answers) as renderer:
        assert renderer.issues(SCENE) == [ISSUE]
        assert renderer.version() == {
            "renderer": fake_layer_worker.RECORDED_VERSION["renderer"],
            "konva": "10.14.0",
            "canvas": "1.2.1",
        }
        first = renderer.pid
        assert renderer.issues(SCENE) == [ISSUE]
        assert renderer.pid == first


def test_a_refused_request_is_its_error_and_the_worker_stays_up(tmp_path: Path) -> None:
    answers = {
        "render": [{"ok": False, "error": "No file was given for the picture x.png"}],
        "issues": [{"ok": True, "issues": []}],
    }
    with _renderer(tmp_path, answers) as renderer:
        with pytest.raises(LayerRenderError, match=r"No file was given for the picture x\.png"):
            renderer.render(_job(tmp_path), tmp_path / "out.png")
        first = renderer.pid
        assert renderer.issues(SCENE) == []
        assert renderer.pid == first


def test_a_crashed_worker_is_a_clear_error_and_the_next_job_restarts_it(tmp_path: Path) -> None:
    answers = {
        "render": [
            {"crash": "Error: napi canvas exploded"},
            {"ok": True, "issues": [], "fill": [1, 2, 3, 4]},
        ]
    }
    with _renderer(tmp_path, answers) as renderer:
        with pytest.raises(LayerRenderError, match=r"stopped unexpectedly.*napi canvas exploded"):
            renderer.render(_job(tmp_path), tmp_path / "first.png")
        crashed = renderer.pid
        renderer.render(_job(tmp_path), tmp_path / "second.png")
        assert renderer.pid != crashed
    assert (tmp_path / "second.png").is_file()
    assert not (tmp_path / "first.png").exists()


def test_a_worker_that_times_out_is_stopped_and_the_next_job_restarts_it(tmp_path: Path) -> None:
    answers = {"issues": [{"hang": True}, {"ok": True, "issues": [ISSUE]}]}
    with _renderer(tmp_path, answers, timeout=1.0) as renderer:
        with pytest.raises(LayerRenderError, match="took longer than 1 s"):
            renderer.issues(SCENE)
        assert renderer.issues(SCENE) == [ISSUE]
    assert _requests(tmp_path) == ["issues", "issues"]


def test_a_worker_that_cannot_start_names_the_command(tmp_path: Path) -> None:
    renderer = LayerRenderer(lambda: [str(tmp_path / "no-such-node"), "render.mjs"])
    with pytest.raises(LayerRenderError, match="could not start"):
        renderer.version()


def test_a_missing_runtime_refuses_with_the_setup_hint(tmp_path: Path) -> None:
    from etsy_listings.core.layers.runtime import LayerRuntimeError

    def missing() -> list[str]:
        raise LayerRuntimeError(
            "Could not install the layer renderer: offline. Run `etsy-listings setup` to try again."
        )

    with pytest.raises(LayerRenderError, match="etsy-listings setup"):
        LayerRenderer(missing).issues(SCENE)


def test_the_request_carries_the_protocol_fields(tmp_path: Path) -> None:
    sent_file = tmp_path / "sent.json"
    echo = tmp_path / "echo.py"
    echo.write_text(
        "import json, pathlib, sys\n"
        "for line in sys.stdin:\n"
        f"    pathlib.Path({str(sent_file)!r}).write_text(line)\n"
        "    sys.stdout.write(json.dumps({'ok': False, 'error': 'echoed'}) + '\\n')\n"
        "    sys.stdout.flush()\n"
    )
    with (
        LayerRenderer(lambda: [sys.executable, str(echo)]) as renderer,
        pytest.raises(LayerRenderError, match="echoed"),
    ):
        renderer.render(_job(tmp_path), tmp_path / "out.png", tree=True)

    sent = json.loads(sent_file.read_text())
    assert sent["op"] == "render"
    assert sent["size"] == {"width": 3, "height": 2}
    assert sent["base"] == str(tmp_path / "scene.png")
    assert sent["layers"] == SCENE.layers
    assert sent["components"] == []
    assert sent["context"] == SCENE.context
    assert sent["assets"] == {"common-media/a.png": str(tmp_path / "a.png")}
    font = {"family": "Pacifico", "weight": 400, "file": str(tmp_path / "Pacifico.ttf")}
    assert sent["fonts"] == [font]
    assert sent["tree"] is True
    assert Path(sent["out"]).parent == tmp_path


def test_inspect_answers_issues_needs_and_resolved_values(tmp_path: Path) -> None:
    needs = {"srcs": ["designs/a.png"], "fonts": [{"family": "Pacifico", "weight": 700}]}
    resolved = [{"id": "t", "type": "text", "text": "Hi"}]
    answers = {"issues": [{"ok": True, "issues": [ISSUE], "needs": needs, "resolved": resolved}]}

    with _renderer(tmp_path, answers) as renderer:
        found = renderer.inspect(SCENE)

    assert found.issues == [ISSUE]
    assert found.srcs == ("designs/a.png",)
    assert found.fonts == (("Pacifico", 700),)
    assert found.resolved == resolved


def test_the_identity_is_given_or_read_from_the_runtime_without_starting_a_worker(
    tmp_path: Path,
) -> None:
    renderer = LayerRenderer(lambda: ["no-such-node"], identity=lambda: "bundle-1")

    assert renderer.identity() == "bundle-1"
    assert renderer.pid is None


def test_using_renderer_swaps_the_shared_renderer_for_a_block(tmp_path: Path) -> None:
    fake = _renderer(tmp_path, {})
    before = shared_renderer()

    with using_renderer(fake):
        assert shared_renderer() is fake

    assert shared_renderer() is before
