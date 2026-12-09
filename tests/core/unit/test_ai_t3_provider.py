"""``application/ai/t3_provider.py``: each AI task as a waited T3 thread on one fallback
entry, its repair on the same thread, and readiness as the workspace's T3 project."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.ai.brief import BriefRequest
from etsy_listings.core.ai.errors import (
    ProviderCancelledError,
    ProviderTimeoutError,
    ProviderUnavailableError,
    SeoAllProvidersUnavailableError,
)
from etsy_listings.core.ai.models import Deadline, ProviderReadiness, ProviderTask, RepairContext
from etsy_listings.core.ai.orchestrator import generate_brief
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.ai.t3_provider import (
    NO_PROJECT,
    T3Provider,
    t3_providers,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.settings import AiProviderSettings
from etsy_listings.core.workspace import Workspace

from tests.support.cli_host import ManagedAnswer, ScriptedCliHost, completed, finished
from tests.support.t3 import NOT_RUNNING, T3_PATH, THREAD, t3_refused, t3_waited

READY = ProviderReadiness(ready=True)


def _host(managed: ManagedAnswer, *, listed: object = None) -> ScriptedCliHost:
    return ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "list"): listed if listed is not None else completed("[]")},
        managed={(): managed},
    )


def _providers(workspace: Workspace, host: ScriptedCliHost) -> list[T3Provider]:
    providers = t3_providers(workspace, workspace.capture_settings(), host=host)
    return [p for p in providers if isinstance(p, T3Provider)]


def _entry(name: str, model: str, options: dict[str, str] | None = None) -> AiProviderSettings:
    return AiProviderSettings(name=name, model=model, options=options or {})


def _provider(host: ScriptedCliHost, entry: AiProviderSettings | None = None) -> T3Provider:
    entry = entry or _entry("codex", "m")
    return T3Provider(entry, "shop-workspace", T3Client(host), lambda: READY)


def _task(tmp_path: Path) -> ProviderTask:
    return ProviderTask(
        prompt_text="Read the design.",
        response_schema={"type": "object"},
        design_image=tmp_path / "design.png",
        title="AI SEO: sunset-tee · brief",
    )


def _generate(provider: T3Provider, tmp_path: Path, repair: RepairContext | None = None):
    return provider.generate(_task(tmp_path), Deadline.starting_now(seconds=60), repair=repair)


def test_each_cli_entry_becomes_its_t3_provider_model_and_options(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    workspace.settings_file().write_text(
        "ai:\n  providers:\n    - name: grok\n      model: retired\n      effort: high\n"
        "    - name: codex\n      enabled: false\n    - name: claude\n"
    )
    captured = _providers(workspace, _host(t3_waited()))

    assert [p.entry for p in captured] == [
        _entry("cursor", "retired", {}),
        _entry("claudeAgent", "claude-opus-5-5", {}),
    ]
    assert {p.project for p in captured} == {str(workspace.root)}
    workspace.settings_file().write_text(
        "ai:\n  providers: [{name: codex, effort: low}]\n"
        "custom_designs: {design_runs: {t3_project: shop-workspace}}\n"
    )
    (codex,) = _providers(workspace, _host(t3_waited()))
    assert (codex.entry, codex.project) == (
        _entry("codex", "gpt-6.2-sol", {"reasoningEffort": "low"}),
        "shop-workspace",
    )
    assert captured[0].entry.model == "retired", "a captured chain keeps its entries"


def test_a_task_starts_a_titled_thread_that_is_shown_the_design(tmp_path: Path) -> None:
    host = _host(t3_waited({"brief": "A sunset."}))
    entry = _entry("codex", "gpt-6.2-sol", {"reasoningEffort": "high"})

    raw = _generate(_provider(host, entry), tmp_path)

    call = host.last_managed
    assert call.argv[:13] == [
        T3_PATH,
        "thread",
        "start",
        "shop-workspace",
        "-",
        "--title",
        "AI SEO: sunset-tee · brief",
        "--provider",
        "codex",
        "--model",
        "gpt-6.2-sol",
        "--option",
        "reasoningEffort=high",
    ]
    assert call.input_text.startswith("Read the design.")
    assert f"absolute path: {tmp_path / 'design.png'}\n" in call.input_text
    assert (raw.provider, raw.raw_output, raw.thread_id) == (
        "codex",
        '{"brief": "A sunset."}',
        THREAD,
    )


def test_a_repair_is_sent_into_the_same_thread(tmp_path: Path) -> None:
    host = _host(t3_waited({"brief": "Fixed."}))
    provider = _provider(host)

    raw = _generate(provider, tmp_path, RepairContext("{}", ("missing brief",), thread_id=THREAD))

    call = host.last_managed
    assert call.argv[:5] == [T3_PATH, "thread", "send", THREAD, "-"]
    assert "- missing brief" in call.input_text
    assert "Read the design." not in call.input_text
    assert raw.raw_output == '{"brief": "Fixed."}'
    with pytest.raises(ProviderUnavailableError, match="no thread to repair"):
        _generate(provider, tmp_path, RepairContext("{}", ()))


def test_a_turn_with_no_structured_output_is_validated_from_its_reply(tmp_path: Path) -> None:
    raw = _generate(_provider(_host(t3_waited(None, reply="Not JSON."))), tmp_path)

    assert raw.raw_output == "Not JSON."


@pytest.mark.parametrize(
    ("answer", "error", "match"),
    [
        (t3_waited(returncode=1, error="usage limit"), ProviderUnavailableError, "usage limit"),
        (t3_waited(returncode=2), ProviderUnavailableError, "stopped to ask"),
        (finished(stderr=NOT_RUNNING, returncode=1), ProviderUnavailableError, "Start T3 Code"),
        (finished(returncode=3), ProviderUnavailableError, "t3 exited 3"),
        (
            ProcessResult(None, "", "", timed_out=True, cancelled=False),
            ProviderTimeoutError,
            "timed out",
        ),
        (
            ProcessResult(None, "", "", timed_out=False, cancelled=True),
            ProviderCancelledError,
            "cancelled",
        ),
    ],
)
def test_a_turn_that_did_not_answer_says_why(
    answer: ProcessResult, error: type[Exception], match: str, tmp_path: Path
) -> None:
    with pytest.raises(error, match=match):
        _generate(_provider(_host(answer)), tmp_path)


DISABLED = 'Provider instance "codex" is disabled for project 041b22c4.\n'
"""What `t3 thread start` printed for a turned-off provider instance on 2026-12-09."""


def test_the_fallback_order_runs_each_entry_until_one_answers(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    workspace.settings_file().write_text("ai:\n  providers: [{name: codex}, {name: claude}]\n")
    disabled = finished(stderr=DISABLED, returncode=1)
    answers = iter([disabled, t3_waited({"brief": "A sunset."})])
    host = _host(lambda argv, **kwargs: next(answers))
    request = BriefRequest(design_image=workspace_root / "design.png", listing="sunset-tee")

    assert generate_brief(request, "Read artwork", _providers(workspace, host)).brief == (
        "A sunset."
    )
    models = [call.argv[call.argv.index("--model") + 1] for call in host.managed_calls]
    assert models == ["gpt-6.2-sol", "claude-opus-5-5"]
    titles = {call.argv[call.argv.index("--title") + 1] for call in host.managed_calls}
    assert titles == {"AI SEO: sunset-tee · brief"}
    failing = _providers(workspace, _host(disabled))
    with pytest.raises(SeoAllProvidersUnavailableError, match='"codex" is disabled'):
        generate_brief(request, "Read artwork", failing)


@pytest.mark.parametrize(
    ("listed", "readiness"),
    [
        (completed("[]"), READY),
        (
            t3_refused("No T3 Code project matches 'x'. Pass a project id.\n"),
            ProviderReadiness(ready=False, reason=NO_PROJECT),
        ),
        (t3_refused(), ProviderReadiness(ready=False, reason="T3 Code isn't running.")),
    ],
)
def test_readiness_is_the_workspace_s_t3_project_asked_once(
    workspace_root: Path, listed: object, readiness: ProviderReadiness
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    host = _host(t3_waited(), listed=listed)

    providers = _providers(workspace, host)

    assert len(providers) == 3
    assert {p.readiness() for p in providers} == {readiness}
    assert host.ran == [[T3_PATH, "thread", "list", "--project", str(workspace.root), "--json"]]
