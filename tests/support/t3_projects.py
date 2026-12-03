"""T3 Code's projects as ``t3`` answers about them: ``thread list --project <path>`` exits 1
when no project holds the path, and ``project add`` adds one. For a ``ScriptedCliHost``."""

from __future__ import annotations

import subprocess
from dataclasses import dataclass, field

from etsy_listings.core.clients.t3 import NO_PROJECT_MESSAGE, NOT_RUNNING_MESSAGE

from tests.support.cli_host import RunAnswer


def _done(returncode: int, stdout: str = "", stderr: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess([], returncode, stdout=stdout, stderr=stderr)


@dataclass
class ScriptedT3Projects:
    roots: set[str] = field(default_factory=set)
    """Folders a project holds."""
    added: list[tuple[str, str]] = field(default_factory=list)
    """``(root, title)`` per ``project add``."""
    running: bool = True

    def thread_list(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        if not self.running:
            return _done(1, stderr=f"{NOT_RUNNING_MESSAGE} at ws://127.0.0.1:3773")
        project = argv[argv.index("--project") + 1]
        if project in self.roots:
            return _done(0, "[]")
        return _done(1, stderr=f"{NO_PROJECT_MESSAGE} '{project}'. Add it first.")

    def project_add(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        root, title = argv[3], argv[argv.index("--title") + 1]
        self.added.append((root, title))
        self.roots.add(root)
        return _done(0, f"Added {title}")

    @property
    def runs(self) -> dict[tuple[str, ...], RunAnswer]:
        return {("thread", "list"): self.thread_list, ("project", "add"): self.project_add}
