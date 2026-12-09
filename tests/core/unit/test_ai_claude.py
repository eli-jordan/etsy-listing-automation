"""``ai/claude.py``: the Claude Code CLI adapter behind `AiProvider`.

Same doubling strategy as `test_ai_codex.py`: every provider runs on a
`ScriptedCliHost` that answers the readiness probes and the managed
generate call -- no real `claude` process runs in this suite.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.ai import claude
from etsy_listings.core.ai.errors import ProviderGenerationError, ProviderUnavailableError
from etsy_listings.core.ai.models import Deadline, ProviderReadiness, ProviderTask
from etsy_listings.core.ai.orchestrator import run_task
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.ai.prompt import RESPONSE_SCHEMA
from etsy_listings.core.ai.providers import FakeAiProvider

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

_HELP_TEXT = """
Options:
  --json-schema <schema>                JSON Schema for structured output
  --no-session-persistence              Disable session persistence
  --output-format <format>              Output format (only works with --print)
  --permission-mode <mode>              Permission mode to use for the session
  --permission-prompts <target>         Who answers permission prompts with --print
  --tools <tools...>                    Specify the list of available tools
"""

_AUTH = ("auth", "status")
_HELP = ("-p", "--help")
_SIGNED_IN = completed(json.dumps({"loggedIn": True}))


def _envelope(**fields: Any) -> str:
    return json.dumps({"type": "result", **fields})


def _generating(result: ProcessResult) -> ScriptedCliHost:
    """`claude` on PATH, every managed run answering ``result``. `generate()`
    resolves the binary through `which` rather than trusting the bare name is
    launchable (see `LocalCliProvider._resolved_binary`)."""
    return ScriptedCliHost(installed={"claude": "/resolved/claude"}, managed={(): result})


_RETIRED = "There's an issue with the selected model (retired-model). It may not exist."


@pytest.mark.parametrize(
    ("stdout", "stderr", "code", "effort"),
    [
        pytest.param(_RETIRED, "", 1, None, id="stdout"),
        pytest.param("", _RETIRED, 1, None, id="stderr"),
        pytest.param(_envelope(is_error=True, result=_RETIRED), "", 0, None, id="error-envelope"),
        pytest.param(
            _envelope(is_error=True, error={"type": "model_not_found"}),
            "",
            0,
            None,
            id="structured-error",
        ),
        pytest.param(
            _envelope(
                is_error=True,
                error={"code": "model_not_found", "message": "The selected model cannot be used."},
            ),
            "",
            0,
            None,
            id="structured-code",
        ),
        pytest.param(
            _envelope(
                is_error=True, result="error: invalid value 'extreme' for '--effort <LEVEL>'"
            ),
            "",
            0,
            "extreme",
            id="effort-envelope",
        ),
    ],
)
def test_rejected_saved_claude_model_falls_back_through_the_process_contract(
    tmp_path: Path, stdout: str, stderr: str, code: int, effort: str | None
) -> None:
    # Observed vendor wording, Anthropic claude-code issue #103174, recorded
    # in the Admin audit. No installed CLI or live generation is needed.
    host = _generating(ProcessResult(code, stdout, stderr, False, False))
    provider = claude.ClaudeProvider(tmp_path, model="retired-model", effort=effort, host=host)
    fallback = FakeAiProvider("grok", responses=["valid"])

    result = run_task(
        ProviderTask("test", {}, tmp_path / "unused.png"), lambda raw: raw, [provider, fallback]
    )

    assert result == "valid"
    assert len(fallback.tasks) == 1
    assert provider.model == "retired-model"
    assert provider.effort == effort


@pytest.mark.parametrize(
    "envelope",
    [
        {"is_error": True, "result": "The generated model output may not exist on disk."},
        {
            "is_error": True,
            "result": "There's an issue with the selected model output: malformed JSON.",
        },
        {"is_error": True, "result": "The response mentioned model_not_found."},
        {"is_error": True, "result": "generation failed", "telemetry": {"code": "model_not_found"}},
        {"is_error": True, "error": {"type": "generation_error", "message": "generation failed"}},
    ],
)
def test_generation_failures_do_not_fall_back_for_an_incidental_model_mention(
    tmp_path: Path, envelope: dict[str, Any]
) -> None:
    host = _generating(finished(json.dumps(envelope)))
    fallback = FakeAiProvider("grok", responses=["valid"])
    with pytest.raises(ProviderGenerationError):
        run_task(
            ProviderTask("test", {}, tmp_path / "unused.png"),
            lambda raw: raw,
            [claude.ClaudeProvider(tmp_path, host=host), fallback],
        )
    assert fallback.tasks == []


def _provider(tmp_path: Path, host: ScriptedCliHost) -> claude.ClaudeProvider:
    return claude.ClaudeProvider(workspace_root=tmp_path, host=host)


# --------------------------------------------------------------- readiness


def _installed(runs: dict[tuple[str, ...], RunAnswer]) -> ScriptedCliHost:
    """`claude` on PATH, its probes answering from ``runs``."""
    return ScriptedCliHost(installed={"claude": "/usr/bin/claude"}, runs=runs)


def test_readiness_fails_when_executable_is_missing(tmp_path: Path) -> None:
    readiness = _provider(tmp_path, ScriptedCliHost()).readiness()

    assert readiness == ProviderReadiness(ready=False, reason="claude was not found on PATH")


@pytest.mark.parametrize(
    ("runs", "said"),
    [
        ({_AUTH: completed(json.dumps({"loggedIn": False}))}, "authenticated"),
        ({_AUTH: completed("not json")}, "valid JSON"),
        ({_AUTH: OSError("boom")}, "boom"),
        ({_AUTH: completed(returncode=1)}, "auth status"),
        ({_AUTH: _SIGNED_IN, _HELP: OSError("boom")}, "boom"),
        ({_AUTH: _SIGNED_IN, _HELP: completed(returncode=1)}, "-p --help"),
        ({_AUTH: _SIGNED_IN, _HELP: completed("Usage: claude [options] [prompt]\n")}, "tools"),
    ],
    ids=[
        "not-logged-in",
        "status-not-json",
        "status-unrunnable",
        "status-exits",
        "help-raises",
        "help-exits",
        "flags-missing",
    ],
)
def test_readiness_fails_and_says_which_probe_failed(
    tmp_path: Path, runs: dict[tuple[str, ...], RunAnswer], said: str
) -> None:
    readiness = _provider(tmp_path, _installed(runs)).readiness()

    assert readiness.ready is False
    assert said in (readiness.reason or "")


def test_readiness_is_ready_when_every_check_passes(tmp_path: Path) -> None:
    """The same rule `test_ai_codex.py` states: a prompt file's existence is
    a fact about a request, not about this CLI."""
    host = _installed({_AUTH: _SIGNED_IN, _HELP: completed(_HELP_TEXT)})

    assert _provider(tmp_path, host).readiness() == ProviderReadiness(ready=True)
    assert host.ran == [
        ["/usr/bin/claude", "auth", "status"],
        ["/usr/bin/claude", "-p", "--help"],
    ]


# ------------------------------------------------------------------ generate


def test_generate_builds_the_expected_argv(tmp_path: Path) -> None:
    envelope = _envelope(subtype="success", is_error=False, result='{"ok": true}')
    host = _generating(finished(envelope))
    deadline = Deadline.starting_now(seconds=60)

    result = _provider(tmp_path, host).generate(seo_task(tmp_path), deadline)

    assert result.provider == "claude"
    assert result.raw_output == '{"ok": true}'
    assert len(host.managed_calls) == 1
    call = host.last_managed
    assert call.argv == [
        "/resolved/claude",
        "-p",
        "--output-format",
        "json",
        "--no-session-persistence",
        "--tools",
        "Read,Grep,Glob",
        "--permission-mode",
        "dontAsk",
        "--permission-prompts",
        "none",
        "--json-schema",
        json.dumps(RESPONSE_SCHEMA),
    ]
    assert call.cwd == tmp_path
    assert call.deadline is deadline
    design = str(seo_request(tmp_path).design_image)
    assert not any(design in arg for arg in call.argv)


def test_generate_sends_the_seller_prompt_context_and_repair_over_stdin(tmp_path: Path) -> None:
    host = _generating(finished(_envelope(is_error=False, result="{}")))

    generate(_provider(tmp_path, host), tmp_path, repair=REPAIR)

    stdin_text = host.last_managed.input_text
    assert_carries_the_request(stdin_text, tmp_path)
    assert str(seo_request(tmp_path).design_image) in stdin_text
    assert_carries_the_repair(stdin_text)


@pytest.mark.parametrize(
    ("result", "error"),
    [
        *INTERRUPTED,
        # An availability failure from the exit code, recognised by its text.
        pytest.param(
            finished(stderr="Error: not authenticated", returncode=1),
            ProviderUnavailableError,
            id="unavailable-exit",
        ),
        pytest.param(
            finished(stderr="boom", returncode=1), ProviderGenerationError, id="unrecognised-exit"
        ),
        pytest.param(finished("not json at all"), ProviderGenerationError, id="unparseable"),
        pytest.param(
            finished(_envelope(is_error=True, result="overloaded")),
            ProviderGenerationError,
            id="is-error-envelope",
        ),
        # `claude -p --output-format json` reports an auth/quota/rate-limit
        # failure inside its `is_error: true` envelope, with exit code 0 --
        # the same recognised-availability text an exit-code failure would
        # carry. It is classified the same way (`classify_process_failure`),
        # not read as a generic generation error.
        pytest.param(
            finished(_envelope(is_error=True, result="Error: not authenticated")),
            ProviderUnavailableError,
            id="unavailable-envelope",
        ),
    ],
)
def test_generate_classifies_how_the_process_ended(
    tmp_path: Path, result: ProcessResult, error: type[Exception]
) -> None:
    with pytest.raises(error):
        generate(_provider(tmp_path, _generating(result)), tmp_path)


def test_generate_reports_a_weekly_limit_envelope_without_its_telemetry(tmp_path: Path) -> None:
    # `claude -p --output-format json` exits 1 on a subscription limit and
    # prints one envelope: the seller-facing sentence is `result`, and the
    # rest (session id, token counters) must not reach the editor.
    envelope = _envelope(
        is_error=True,
        api_error_status=429,
        session_id="23b260fd-9790-4e62-8e60-818834fa4acb",
        usage={"input_tokens": 0, "output_tokens": 0},
        result="You've hit your weekly limit · resets Sep 29, 7am (Europe/Oslo)",
    )
    host = _generating(finished(envelope, returncode=1))

    with pytest.raises(ProviderUnavailableError) as excinfo:
        generate(_provider(tmp_path, host), tmp_path)

    message = str(excinfo.value)
    assert message == "claude: You've hit your weekly limit · resets Sep 29, 7am (Europe/Oslo)."
    assert "session_id" not in message
    assert "input_tokens" not in message


def test_generate_names_a_bare_is_error_envelope(tmp_path: Path) -> None:
    host = _generating(finished(_envelope(is_error=True)))

    with pytest.raises(ProviderGenerationError, match="claude reported is_error"):
        generate(_provider(tmp_path, host), tmp_path)


def test_generate_with_no_binary_on_path_is_unavailable_so_the_next_provider_runs(
    tmp_path: Path,
) -> None:
    # A machine with only one of the two CLIs installed. Launching the bare
    # name fails with WinError 2, which is not an availability failure the
    # orchestrator falls through on.
    host = ScriptedCliHost(managed={(): never_launched})

    with pytest.raises(ProviderUnavailableError, match="claude was not found on PATH"):
        generate(_provider(tmp_path, host), tmp_path)
