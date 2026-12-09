"""``ai/codex.py``: the Codex CLI adapter behind `AiProvider`.

Nothing here launches a real `codex` process. Every provider is built on a
`tests/support/cli_host.py.ScriptedCliHost`: readiness tests script the
probes' answers, generate/argv tests script the managed run, so they can
assert on exactly what argv, cwd, and stdin the adapter builds without
exercising `ai/process.py`'s own (separately tested) subprocess machinery.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from etsy_listings.core.ai import codex
from etsy_listings.core.ai.errors import ProviderGenerationError, ProviderUnavailableError
from etsy_listings.core.ai.models import Deadline, ProviderReadiness
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.ai.prompt import RESPONSE_SCHEMA

from tests.support.ai_providers import (
    INTERRUPTED,
    REPAIR,
    assert_carries_the_repair,
    assert_carries_the_request,
    generate,
    seo_request,
    seo_task,
)
from tests.support.cli_host import (
    RunAnswer,
    ScriptedCliHost,
    completed,
    finished,
    never_launched,
)

_EXEC_HELP = """
Usage: codex exec [OPTIONS] [PROMPT]

Options:
  -s, --sandbox <SANDBOX_MODE>
          [possible values: read-only, workspace-write, danger-full-access]
      --ephemeral
          Run without persisting session files to disk
      --output-schema <FILE>
          Path to a JSON Schema file describing the model's final response shape
  -o, --output-last-message <FILE>
          Specifies file where the last message from the agent should be written
"""

_LOGIN = ("login", "status")
_HELP = ("exec", "--help")


def _provider(tmp_path: Path, host: ScriptedCliHost) -> codex.CodexProvider:
    return codex.CodexProvider(workspace_root=tmp_path, host=host)


# --------------------------------------------------------------- readiness


def _installed(runs: dict[tuple[str, ...], RunAnswer]) -> ScriptedCliHost:
    """`codex` on PATH, its probes answering from ``runs``."""
    return ScriptedCliHost(installed={"codex": "/usr/bin/codex"}, runs=runs)


def test_readiness_fails_when_executable_is_missing(tmp_path: Path) -> None:
    readiness = _provider(tmp_path, ScriptedCliHost()).readiness()

    assert readiness == ProviderReadiness(ready=False, reason="codex was not found on PATH")


@pytest.mark.parametrize(
    ("runs", "said"),
    [
        ({_LOGIN: completed(returncode=1)}, "login status"),
        ({_LOGIN: OSError("boom")}, "boom"),
        ({_LOGIN: completed(), _HELP: completed("Usage: codex exec [OPTIONS]\n")}, "read-only"),
        ({_LOGIN: completed(), _HELP: OSError("boom")}, "boom"),
        ({_LOGIN: completed(), _HELP: completed(returncode=1)}, "exec --help"),
    ],
    ids=["not-signed-in", "login-unrunnable", "flags-missing", "help-raises", "help-exits"],
)
def test_readiness_fails_and_says_which_probe_failed(
    tmp_path: Path, runs: dict[tuple[str, ...], RunAnswer], said: str
) -> None:
    readiness = _provider(tmp_path, _installed(runs)).readiness()

    assert readiness.ready is False
    assert said in (readiness.reason or "")


def test_readiness_is_ready_when_every_check_passes(tmp_path: Path) -> None:
    """A workspace with no `prompts/` directory at all still has a ready codex: which prompt a
    request uses, and whether that file exists, is the request's business."""
    host = _installed({_LOGIN: completed(), _HELP: completed(_EXEC_HELP)})

    assert _provider(tmp_path, host).readiness() == ProviderReadiness(ready=True)
    assert host.ran[0] == ["/usr/bin/codex", "login", "status"]


# ------------------------------------------------------------------ generate


class _Codex:
    """`codex exec` as the adapter sees it: the last message lands in the
    ``-o`` file. The adapter's temp directory (schema file, last-message
    file) is cleaned up before `generate()` returns, so anything a test wants
    to inspect about those files is captured here, while they still exist."""

    def __init__(self, result: ProcessResult) -> None:
        self.result = result
        self.schemas: list[object] = []

    def __call__(self, argv: list[str], **_: object) -> ProcessResult:
        Path(argv[argv.index("-o") + 1]).write_text(self.result.stdout, encoding="utf-8")
        schema_path = Path(argv[argv.index("--output-schema") + 1])
        self.schemas.append(json.loads(schema_path.read_text(encoding="utf-8")))
        return self.result


def _generating(cli: _Codex) -> ScriptedCliHost:
    # `generate()` resolves the binary through `which` (a Windows
    # npm-installed CLI is a `.CMD` shim that a bare name cannot launch
    # without `shell=True` -- see `LocalCliProvider._resolved_binary`).
    return ScriptedCliHost(installed={"codex": "/resolved/codex"}, managed={(): cli})


def test_generate_builds_the_expected_argv(tmp_path: Path) -> None:
    cli = _Codex(finished('{"ok": true}'))
    host = _generating(cli)
    deadline = Deadline.starting_now(seconds=60)

    result = _provider(tmp_path, host).generate(seo_task(tmp_path), deadline)

    assert result.provider == "codex"
    assert result.raw_output == '{"ok": true}'
    assert len(host.managed_calls) == 1
    call = host.last_managed
    argv = call.argv
    schema_file = argv[argv.index("--output-schema") + 1]
    last_message_file = argv[argv.index("-o") + 1]
    assert argv == [
        "/resolved/codex",
        "exec",
        "-s",
        "read-only",
        "--ephemeral",
        "--skip-git-repo-check",
        "-C",
        str(tmp_path),
        "-i",
        str(seo_request(tmp_path).design_image),
        "--output-schema",
        schema_file,
        "-o",
        last_message_file,
        "--color",
        "never",
        "-",
    ]
    assert call.cwd == tmp_path
    assert call.deadline is deadline
    assert cli.schemas == [RESPONSE_SCHEMA]


def test_generate_sends_the_seller_prompt_context_and_repair_over_stdin(tmp_path: Path) -> None:
    host = _generating(_Codex(finished("{}")))

    generate(_provider(tmp_path, host), tmp_path, repair=REPAIR)

    stdin_text = host.last_managed.input_text
    assert_carries_the_request(stdin_text, tmp_path)
    assert '"tags"' in stdin_text  # the response schema is echoed in the prompt text
    assert_carries_the_repair(stdin_text)


@pytest.mark.parametrize(
    ("result", "error"),
    [
        *INTERRUPTED,
        # An availability failure, recognised by its text.
        pytest.param(
            finished(stderr="Error: not logged in.", returncode=1),
            ProviderUnavailableError,
            id="unavailable",
        ),
        pytest.param(
            finished(stderr="panic: boom", returncode=1),
            ProviderGenerationError,
            id="unrecognised",
        ),
    ],
)
def test_generate_classifies_how_the_process_ended(
    tmp_path: Path, result: ProcessResult, error: type[Exception]
) -> None:
    with pytest.raises(error):
        generate(_provider(tmp_path, _generating(_Codex(result))), tmp_path)


def test_generate_with_no_binary_on_path_is_unavailable_so_the_next_provider_runs(
    tmp_path: Path,
) -> None:
    # A machine with only one of the two CLIs installed. Launching the bare
    # name fails with WinError 2, which is not an availability failure the
    # orchestrator falls through on.
    host = ScriptedCliHost(managed={(): never_launched})

    with pytest.raises(ProviderUnavailableError, match="codex was not found on PATH"):
        generate(_provider(tmp_path, host), tmp_path)
