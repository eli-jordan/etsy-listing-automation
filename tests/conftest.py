from __future__ import annotations

import os
import shutil
from collections.abc import Callable
from pathlib import Path
from typing import NoReturn

import pytest

from etsy_listings.core.workspace.workspace import Workspace

from tests.support import scripted as scripted_prompts
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.shards import Shard
from tests.support.worker_budget import budget as worker_budget

FIXTURE_WORKSPACE = Path(__file__).parent / "fixtures" / "workspace"

REQUIRE_EVERY_LAYER_ENV_VAR = "ETSY_LISTINGS_REQUIRE_EVERY_LAYER"

PROOF_MODEL = "nano-banana-2.1"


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


@pytest.fixture
def workspace_root(tmp_path: Path) -> Path:
    """A writable copy of the fixture workspace, so tests can write lockfiles and
    caches into it without mutating the checked-in fixtures."""
    dest = tmp_path / "workspace"
    shutil.copytree(FIXTURE_WORKSPACE, dest)
    return dest


@pytest.fixture
def workspace(workspace_root: Path, request: pytest.FixtureRequest) -> Workspace:
    """The fixture workspace's copy, discovered; under the ``custom_listing`` mark its listing
    is a custom listing proofed with one model. A test module that needs more in it overrides
    this fixture."""
    if request.node.get_closest_marker("custom_listing"):
        edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": PROOF_MODEL}]})
    return Workspace.discover(root_override=workspace_root)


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


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    """Leave the opt-in `capture` style snapshot out unless `-m` asks for it, then
    keep only this run's `--shard`, when one is given.

    The snapshot is a browser test by location, so a plain `-m browser` would
    otherwise run it; but it only records computed styles and asserts nothing
    a regression could break. Naming the marker -- `-m capture` -- is the one way in.
    """
    if "capture" not in (config.getoption("markexpr") or ""):
        _keep(config, items, lambda item: item.get_closest_marker("capture") is None)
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


@pytest.fixture(autouse=True)
def advisory_models_in_host_tests(
    request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Host tests replace external discovery processes, leaving the owner's
    lifecycle real. A server/browser test must never probe signed-in CLIs."""
    if not {"server", "browser"}.intersection(request.path.parts):
        return
    from tests.support.ai_processes import ModelCli

    # Process-wide on purpose: every app a host test builds constructs its own
    # `ModelDiscovery()`, which reads this default when it is constructed.
    monkeypatch.setattr("etsy_listings.core.ai.discovery.LOCAL_CLI_HOST", ModelCli().host)
