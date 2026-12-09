"""Each AI task as one T3 Code thread in the workspace's T3 project: started on one fallback
entry's provider and model, waited on for output matching the task's schema, and sent its
one repair on the same thread."""

from __future__ import annotations

import json
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import cache
from typing import Final

from etsy_listings.core.ai.errors import (
    ProviderCancelledError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from etsy_listings.core.ai.host import LOCAL_CLI_HOST, CliHost
from etsy_listings.core.ai.models import (
    Deadline,
    ProviderReadiness,
    ProviderTask,
    RawProviderResult,
    RepairContext,
)
from etsy_listings.core.ai.prompt import build_repair_prompt
from etsy_listings.core.ai.providers import AiProvider
from etsy_listings.core.clients.t3 import T3Client, T3Projects, ThreadRun, ThreadStart, Wait
from etsy_listings.core.config.settings import AiProviderSettings, Settings
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class T3Entry:
    """One fallback entry: a T3 provider instance, its model and its model options."""

    provider: str
    model: str
    options: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class _CliDefaults:
    provider: str
    model: str
    effort_option: str | None


CLI_ENTRIES: Final[dict[str, _CliDefaults]] = {
    "codex": _CliDefaults("codex", "gpt-6.2-sol", "reasoningEffort"),
    "claude": _CliDefaults("claudeAgent", "claude-opus-5-5", "effort"),
    "grok": _CliDefaults("cursor", "grok-4.7", None),
}
"""Each provider CLI's T3 provider instance, the model an "Account default" entry runs, and
the model option its reasoning effort becomes. T3 Code runs Grok Build as ``cursor`` and
publishes no effort option for it, so a Grok effort is dropped."""


def t3_entry(provider: AiProviderSettings) -> T3Entry:
    defaults = CLI_ENTRIES[provider.name]
    option, effort = defaults.effort_option, provider.effort
    options = {} if option is None or effort is None else {option: effort}
    return T3Entry(defaults.provider, provider.model or defaults.model, options)


NO_PROJECT: Final = (
    "this workspace has no T3 Code project; set it up in Admin, Custom designs, Design agent"
)


def project_readiness(projects: T3Projects, project: str) -> ProviderReadiness:
    lookup = projects.lookup(project)
    if lookup.found == "found":
        return ProviderReadiness(ready=True)
    return ProviderReadiness(
        ready=False, reason=NO_PROJECT if lookup.found == "missing" else lookup.error
    )


def design_image_words(task: ProviderTask) -> str:
    return (
        f"\n\nThe design image is at this absolute path: {task.design_image}\n"
        "Open it and look at it before answering.\n"
    )


@dataclass(frozen=True)
class T3Provider:
    entry: T3Entry
    project: str
    client: T3Client
    ready: Callable[[], ProviderReadiness]
    """Shared by every entry built together, so a readiness check asks ``t3`` once."""

    def readiness(self) -> ProviderReadiness:
        return self.ready()

    def generate(
        self,
        task: ProviderTask,
        deadline: Deadline,
        *,
        repair: RepairContext | None = None,
        cancel_event: threading.Event | None = None,
    ) -> RawProviderResult:
        wait = Wait(task.response_schema, deadline, cancel_event)
        if repair is None:
            start = ThreadStart(
                self.project,
                task.prompt_text + design_image_words(task),
                provider=self.entry.provider,
                model=self.entry.model,
                options=self.entry.options,
                title=task.title or None,
            )
            return self._result(self.client.start_and_wait(start, wait))
        if repair.thread_id is None:
            raise ProviderUnavailableError(self.entry.provider, "T3 named no thread to repair in")
        message = build_repair_prompt(repair.reasons)
        return self._result(self.client.send_and_wait(repair.thread_id, message, wait))

    def _result(self, run: ThreadRun) -> RawProviderResult:
        name = self.entry.provider
        if run.outcome == "completed":
            raw = (run.reply or "") if run.output is None else json.dumps(run.output)
            return RawProviderResult(provider=name, raw_output=raw, thread_id=run.thread_id)
        if run.outcome == "cancelled":
            raise ProviderCancelledError(name)
        if run.outcome == "timed_out":
            raise ProviderTimeoutError(name)
        if run.outcome == "asking":
            raise ProviderUnavailableError(name, "the agent stopped to ask a question")
        raise ProviderUnavailableError(name, run.error or f"the T3 run ended {run.outcome}")


def t3_providers(
    workspace: Workspace, settings: Settings, *, host: CliHost = LOCAL_CLI_HOST
) -> Sequence[AiProvider]:
    """The enabled entries in order, in ``design_runs.t3_project`` or the workspace's project."""
    project = settings.custom_designs.design_runs.t3_project or str(workspace.root)
    projects = T3Projects(host)
    ready = cache(lambda: project_readiness(projects, project))
    client = T3Client(host)
    return tuple(
        T3Provider(t3_entry(provider), project, client, ready)
        for provider in settings.ai.providers
        if provider.enabled
    )
