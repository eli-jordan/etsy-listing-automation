from __future__ import annotations

import os
import shutil
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import NoReturn

import pytest

from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import LayerRenderer, using_renderer
from etsy_listings.core.layers.runtime import LayerRuntime
from etsy_listings.core.workspace.sqlite import close_all_dbs, close_workspace_dbs

from tests.support import scripted as scripted_prompts
from tests.support.clients import FakeClients
from tests.support.google_fonts import refusing_client
from tests.support.layer_doubles import fake_renderer
from tests.support.shards import Shard
from tests.support.worker_budget import budget as worker_budget

FIXTURE_WORKSPACE = Path(__file__).parent / "fixtures" / "workspace"

REQUIRE_EVERY_LAYER_ENV_VAR = "ETSY_LISTINGS_REQUIRE_EVERY_LAYER"


@pytest.fixture(scope="session")
def prerequisite_missing() -> Callable[[str], NoReturn]:
    """Skip -- unless the environment insists every layer must run.

    The browser and e2e layers each skip themselves when a prerequisite is
    absent: chromium, a built SPA, a Printify token. That is right on a
    contributor's machine, and wrong in CI, where a layer that quietly runs
    nothing still reports a green tick for work it never did. Setting
    ``ETSY_LISTINGS_REQUIRE_EVERY_LAYER`` turns the skip into a failure
    naming the prerequisite that was missing.
    """

    def _missing(reason: str) -> NoReturn:
        if os.environ.get(REQUIRE_EVERY_LAYER_ENV_VAR):
            pytest.fail(reason, pytrace=False)
        pytest.skip(reason)

    return _missing


@pytest.fixture(scope="session")
def restic_binary(prerequisite_missing: Callable[[str], NoReturn]) -> Path:
    """The pinned restic for tests marked ``restic`` (workspace-backup plan,
    P3), named by ``ETSY_LISTINGS_RESTIC_BINARY``; skipped when it is absent."""
    named = os.environ.get("ETSY_LISTINGS_RESTIC_BINARY")
    if not named or not Path(named).is_file():
        prerequisite_missing("restic not found: set ETSY_LISTINGS_RESTIC_BINARY to restic 0.19.1")
    return Path(named)


LAYER_RENDERER_HOME_ENV_VAR = "ETSY_LISTINGS_LAYER_RENDERER_HOME"


@pytest.fixture(scope="session")
def layer_renderer(prerequisite_missing: Callable[[str], NoReturn]) -> Iterator[LayerRenderer]:
    """The real Node layer renderer for tests marked ``layers_node`` (P6), installed under
    ``ETSY_LISTINGS_LAYER_RENDERER_HOME`` by ``scripts/install_layer_renderer.py``; skipped when
    that is unset. A bundle rebuilt since is copied in beside the installed packages."""
    named = os.environ.get(LAYER_RENDERER_HOME_ENV_VAR)
    if not named:
        prerequisite_missing(
            f"no layer renderer: run scripts/install_layer_renderer.py <home> and set "
            f"{LAYER_RENDERER_HOME_ENV_VAR} to that home"
        )
    runtime = LayerRuntime(home=Path(named))
    with LayerRenderer(lambda: runtime.ensure().command()) as renderer:
        yield renderer


@pytest.fixture(autouse=True)
def fake_layers(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Path]:
    """Every test's shared layer renderer is the fake worker (P6), started only if a layered
    listing asks; the folder holds its answers (``tests/support/layer_doubles.py``). A test
    marked ``layers_node`` swaps in the real one with ``using_renderer``."""
    folder = tmp_path_factory.mktemp("layer-renderer")
    with fake_renderer(folder) as renderer, using_renderer(renderer):
        yield folder


@pytest.fixture(autouse=True)
def no_font_downloads() -> Iterator[None]:
    """No test reaches Google Fonts: every font download is refused unless a test swaps in
    ``tests/support/google_fonts.py``'s fake with ``using_font_client``."""
    with refusing_client() as client, using_font_client(client):
        yield


@pytest.fixture(autouse=True)
def upscaler_named(monkeypatch: pytest.MonkeyPatch) -> None:
    """Named, so a test that saves a design through a scripted host downloads nothing."""
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, "realesrgan-ncnn-vulkan")


def _drain_backdrop_measurer() -> None:
    """Wait for any queued backdrop write without eagerly importing numpy at conftest load."""
    module = sys.modules.get("etsy_listings.core.application.design_backdrops")
    if module is not None:
        module.wait_for_measuring()


@pytest.fixture(autouse=True)
def close_sqlite_dbs(tmp_path: Path) -> Iterator[None]:
    """Close open SQLite handles before tmp_path cleanup on Windows (ADR-0078, P3)."""
    yield
    _drain_backdrop_measurer()
    close_all_dbs()


@pytest.fixture
def workspace_root(tmp_path: Path) -> Iterator[Path]:
    """A writable copy of the fixture workspace, so tests can write lockfiles and
    caches into it without mutating the checked-in fixtures."""
    dest = tmp_path / "workspace"
    shutil.copytree(FIXTURE_WORKSPACE, dest)
    try:
        yield dest
    finally:
        _drain_backdrop_measurer()
        close_workspace_dbs(dest)


@pytest.fixture
def fake_clients() -> FakeClients:
    """The in-memory Etsy and Printify clients for a test's app: pass
    ``fake_clients.factories()`` as ``create_app(clients=...)``, then set a
    field to change what that vendor reports, before or after the app is
    built."""
    return FakeClients()


@pytest.fixture
def scripted(
    monkeypatch: pytest.MonkeyPatch,
) -> Callable[[scripted_prompts.Answers], scripted_prompts.Scripted]:
    """Answer an interactive command's questions by their text.

    Shared by `setup`'s and `new`'s tests: both are wizards, and neither
    should have its tests pinned to the order it happens to ask in. See
    ``tests/support/scripted.py``.
    """

    def install(answers: scripted_prompts.Answers) -> scripted_prompts.Scripted:
        return scripted_prompts.install(monkeypatch, answers)

    return install


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--update-goldens",
        action="store_true",
        default=False,
        help="Regenerate golden render fixtures instead of comparing against them.",
    )
    parser.addoption(
        "--shard",
        default=None,
        metavar="INDEX/COUNT",
        help="Run only this CI shard's share of the selection, e.g. 2/3 (tests/support/shards.py).",
    )


@pytest.hookimpl(optionalhook=True)
def pytest_xdist_auto_num_workers(config: pytest.Config) -> int:
    """`-n auto` starts as many workers as the machine can spare right now,
    not one per core, so concurrent `poe check` runs do not swamp it
    (tests/support/worker_budget.py). The header reports the choice."""
    chosen = worker_budget()
    config.stash[_WORKER_BUDGET] = chosen.reason
    return chosen.workers


_WORKER_BUDGET = pytest.StashKey[str]()


def pytest_report_header(config: pytest.Config) -> str | None:
    reason = config.stash.get(_WORKER_BUDGET, None)
    return f"xdist workers: {reason}" if reason else None


@pytest.fixture
def update_goldens(request: pytest.FixtureRequest) -> bool:
    value: bool = request.config.getoption("--update-goldens")
    return value


OPT_IN_MARKERS = ("capture", "speed")


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    """Leave each opt-in test out unless `-m` names its marker, then keep only this run's
    `--shard`, when one is given.

    Both are browser tests by location, so a plain `-m browser` would otherwise run them. The
    style snapshot only records, and the speed check's times mean something on one quiet
    machine only.
    """
    asked = config.getoption("markexpr") or ""
    for marker in OPT_IN_MARKERS:
        if marker not in asked:
            _keep(config, items, lambda item, m=marker: item.get_closest_marker(m) is None)
    shard_option = config.getoption("--shard")
    if shard_option:
        shard = Shard.parse(shard_option)
        _keep(config, items, lambda item: shard.owns(item.nodeid))


def _keep(
    config: pytest.Config, items: list[pytest.Item], wanted: Callable[[pytest.Item], bool]
) -> None:
    kept = [item for item in items if wanted(item)]
    if len(kept) != len(items):
        config.hook.pytest_deselected(items=[i for i in items if not wanted(i)])
        items[:] = kept
