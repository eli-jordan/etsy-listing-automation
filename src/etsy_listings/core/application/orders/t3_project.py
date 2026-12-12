"""The T3 project design runs start in, rooted at the workspace: that T3 Code has it, and
what its agents need to find the custom-order-design skill and run ``t3``, checked and
written in place.

Nothing here names a checkout or a port, so Set up from any checkout writes the same files.
Each run's brief names the checkout and the server that started it instead
(:func:`run_host_words`): a run a worktree's server starts uses that worktree's
``etsy-listings``, and one the main server starts uses the main checkout's.

T3 Code's Claude sessions read ``.claude/settings.json``'s ``env`` and ``CLAUDE.md``, not
``AGENTS.md``; Codex reads ``AGENTS.md``. So the note lives in ``AGENTS.md`` and
``CLAUDE.md`` imports it."""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Final

import etsy_listings
from etsy_listings.core.ai.host import CommandHost
from etsy_listings.core.clients.t3 import T3Projects

SKILL: Final = "custom-order-design"
SKILL_LINK: Final = Path(".claude") / "skills" / SKILL
SETTINGS: Final = Path(".claude") / "settings.json"
SERVER_VAR: Final = "ETSY_LISTINGS_SERVER"
"""What ``etsy-listings design`` calls, ``http://localhost:8000`` when unset. ``serve`` sets it
in its own process to its own address, which :func:`run_host_words` reads; the workspace's
settings no longer pin it."""
NOTE_START: Final = "<!-- etsy-listings: design runs -->"
NOTE_END: Final = "<!-- /etsy-listings: design runs -->"
CLAUDE_IMPORT: Final = "@AGENTS.md"
COMMANDS: Final = ("t3",)
_OWN_COMMAND: Final = "etsy-listings"

# The t3 CLI has no grouping flag. T3 identifies a group across projects by its UUID.
ORDER_GROUP_INSTRUCTIONS: Final = (
    "First, unless this thread is already grouped, call `t3_thread_group` with "
    '`{"action":"group","group":{"id":"a2734966-1a20-4d5f-8e56-67593727c582",'
    '"name":"Etsy Orders"}}`. If grouping is unavailable, continue with the order.\n\n'
)


@dataclass(frozen=True)
class AgentHost:
    """What the running app knows about itself, which the project's agents need."""

    repo: Path | None
    """The checkout holding the skill; ``None`` when the app runs from an installed wheel."""
    command_dirs: dict[str, Path | None]
    """Where each of :data:`COMMANDS` is, ``None`` when the app can't find it."""
    path: str
    """The app's own ``PATH``, kept after the command folders."""
    projects: T3Projects | None = None
    """Asks ``t3`` for the project design runs start in; ``None`` leaves it unchecked."""
    project: str | None = None
    """``design_runs.t3_project`` when set; otherwise the workspace root is the project."""
    title: str = ""
    """The title Set up gives a new project: the shop's name."""


@dataclass(frozen=True)
class Gap:
    key: str
    message: str
    fixable: bool


@dataclass(frozen=True)
class T3ProjectState:
    root: Path
    gaps: tuple[Gap, ...]

    @property
    def ready(self) -> bool:
        return not self.gaps


def agent_host(host: CommandHost, *, project: str | None = None, title: str = "") -> AgentHost:
    return AgentHost(
        repo=own_checkout(),
        command_dirs={"t3": _found(host, "t3")},
        path=os.environ.get("PATH", ""),
        projects=T3Projects(host),
        project=project,
        title=title,
    )


def own_checkout() -> Path | None:
    """The etsy-listings checkout this app runs from; ``None`` from an installed wheel."""
    for folder in Path(etsy_listings.__file__).parents:
        if (folder / ".claude" / "skills" / SKILL / "SKILL.md").is_file():
            return folder
    return None


def run_host_words(repo: Path | None = None) -> str:
    """The lines a design run's thread gets after its brief: the checkout and the server that
    started it, so the run uses this app's ``etsy-listings``, whichever checkout that is."""
    repo = own_checkout() if repo is None else repo
    server = os.environ.get(SERVER_VAR)
    lines = []
    if repo is not None:
        lines.append(
            f"REPO: `{repo}`, the etsy-listings checkout of the server that started this run."
        )
        lines.append(f'Run etsy-listings as `uv run --project "{repo}" etsy-listings`.')
    if server:
        lines.append(f"Give each `etsy-listings design` command `--server {server}`.")
    return "".join(f"{line}\n" for line in lines)


def _found(host: CommandHost, command: str) -> Path | None:
    found = host.which(command)
    return None if found is None else Path(found).parent


def check(root: Path, host: AgentHost) -> T3ProjectState:
    gaps: list[Gap] = []
    for probe in _PROBES:
        gaps += probe(root, host)
    return T3ProjectState(root, tuple(gaps))


def set_up(root: Path, host: AgentHost) -> T3ProjectState:
    """Write what :func:`check` finds missing and can fix, then check again."""
    keys = {gap.key for gap in check(root, host).gaps if gap.fixable}
    failed: dict[str, str] = {}
    for key, write in _WRITERS.items():
        if key in keys and (error := write(root, host)):
            failed[key] = error
    state = check(root, host)
    gaps = tuple(
        replace(gap, message=f"{gap.message} {failed[gap.key]}") if gap.key in failed else gap
        for gap in state.gaps
    )
    return T3ProjectState(root, gaps)


def _host_gaps(root: Path, host: AgentHost) -> list[Gap]:
    del root
    gaps = []
    if host.repo is None:
        gaps.append(
            Gap(
                "repo",
                f"The app isn't running from an etsy-listings checkout with the {SKILL} skill.",
                fixable=False,
            )
        )
    for command, folder in host.command_dirs.items():
        if folder is None:
            gaps.append(Gap(f"command:{command}", f"The app can't find {command}.", fixable=False))
    return gaps


def _project_gaps(root: Path, host: AgentHost) -> list[Gap]:
    """``t3`` itself missing is already a host gap, so the project goes unchecked then."""
    if host.projects is None or host.command_dirs.get("t3") is None:
        return []
    lookup = host.projects.lookup(host.project or str(root))
    if lookup.found == "found":
        return []
    if lookup.found == "unknown":
        message = f"The app can't check the T3 Code project: {lookup.error}"
        return [Gap("project", message, fixable=False)]
    if host.project:
        message = f"No T3 Code project matches {host.project}, which settings.yaml names."
        return [Gap("project", message, fixable=False)]
    return [Gap("project", "No T3 Code project for this workspace yet.", fixable=True)]


def _add_project(root: Path, host: AgentHost) -> str | None:
    assert host.projects is not None
    error = host.projects.add(root, host.title or root.name)
    return None if error is None else f"T3 Code didn't add it: {error}"


def _skill_gaps(root: Path, host: AgentHost) -> list[Gap]:
    link = root / SKILL_LINK
    if (link / "SKILL.md").is_file() or host.repo is None:
        return []
    if os.path.lexists(link):
        message = f"{SKILL_LINK.as_posix()} holds no SKILL.md: remove it, then Set up."
        return [Gap("skill", message, fixable=False)]
    return [Gap("skill", f"No {SKILL_LINK.as_posix()} link to the repo's skill.", fixable=True)]


def _link_skill(root: Path, host: AgentHost) -> None:
    assert host.repo is not None
    link = root / SKILL_LINK
    link.parent.mkdir(parents=True, exist_ok=True)
    target = host.repo / ".claude" / "skills" / SKILL
    if sys.platform == "win32":
        import _winapi  # noqa: PLC0415 -- Windows only: a junction needs no admin or developer mode

        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


NOTE_TEXT: Final = (
    f"{NOTE_START}\n"
    "## Design runs\n\n"
    "The app starts this workspace's design runs in T3 Code. Each run's brief names REPO, the "
    "etsy-listings checkout of the server that started it, how to run `etsy-listings`, and "
    "that server's address. Use those, so a run started from a branch uses that branch's "
    f"code. A session without them uses the checkout `{SKILL_LINK.as_posix()}` links to.\n"
    f"{NOTE_END}\n"
)


def _read(path: Path) -> str:
    return path.read_bytes().decode("utf-8") if path.is_file() else ""


def _note_gaps(root: Path, host: AgentHost) -> list[Gap]:
    del host
    gaps = []
    if NOTE_TEXT not in _read(root / "AGENTS.md"):
        gaps.append(
            Gap("note", "AGENTS.md doesn't explain how design runs find the repo.", fixable=True)
        )
    if CLAUDE_IMPORT not in _read(root / "CLAUDE.md").splitlines():
        gaps.append(Gap("import", "CLAUDE.md doesn't import AGENTS.md.", fixable=True))
    return gaps


def _write_note(root: Path, host: AgentHost) -> None:
    del host
    path = root / "AGENTS.md"
    text = _read(path).replace("\r\n", "\n")
    start, end = text.find(NOTE_START), text.find(NOTE_END)
    note = NOTE_TEXT
    if 0 <= start < end:
        text = text[:start] + note + text[end + len(NOTE_END) :].lstrip("\n")
    else:
        text = f"{text.rstrip()}\n\n{note}" if text.strip() else note
    path.write_bytes(text.encode("utf-8"))


def _write_import(root: Path, host: AgentHost) -> None:
    del host
    path = root / "CLAUDE.md"
    text = _read(path)
    path.write_bytes((f"{text.rstrip()}\n\n" if text.strip() else "").encode() + b"@AGENTS.md\n")


class _UnreadableError(ValueError):
    pass


def _settings(root: Path) -> dict[str, Any]:
    path = root / SETTINGS
    if not path.is_file():
        return {}
    try:
        settings = json.loads(path.read_bytes())
    except ValueError as exc:
        raise _UnreadableError(str(exc)) from exc
    if not isinstance(settings, dict) or not isinstance(settings.get("env", {}), dict):
        raise _UnreadableError("it isn't a JSON object with an env object")
    return settings


def _inside(folder: Path, repo: Path | None) -> bool:
    """A folder in the app's own checkout, such as its ``.venv``: true of one checkout only."""
    if repo is None:
        return False
    try:
        return folder.resolve().is_relative_to(repo.resolve())
    except OSError:
        return False


def _same_folder(a: str, b: Path) -> bool:
    return os.path.normcase(os.path.normpath(a)) == os.path.normcase(os.path.normpath(str(b)))


def _env_gaps(root: Path, host: AgentHost) -> list[Gap]:
    try:
        env = _settings(root).get("env", {})
    except _UnreadableError as exc:
        message = f"{SETTINGS.as_posix()} can't be read ({exc}): fix or remove it, then Set up."
        return [Gap("settings", message, fixable=False)]
    gaps = []
    entries = [e for e in str(env.get("PATH", "")).split(os.pathsep) if e]
    for command, folder in host.command_dirs.items():
        if folder is not None and not any(_same_folder(entry, folder) for entry in entries):
            message = f"{SETTINGS.as_posix()} doesn't put {command} on PATH."
            gaps.append(Gap("path", message, fixable=True))
    if any(_holds_own_command(Path(entry)) for entry in entries):
        message = f"{SETTINGS.as_posix()} pins one checkout's etsy-listings on PATH."
        gaps.append(Gap("path", message, fixable=True))
    if SERVER_VAR in env:
        message = f"{SETTINGS.as_posix()} pins {SERVER_VAR} to one server."
        gaps.append(Gap("server", message, fixable=True))
    return gaps


def _holds_own_command(folder: Path) -> bool:
    """A folder an etsy-listings install put its command in, such as a checkout's
    ``.venv/Scripts``: the brief says which checkout's to run instead."""
    names = (f"{_OWN_COMMAND}.exe", _OWN_COMMAND) if sys.platform == "win32" else (_OWN_COMMAND,)
    try:
        return any((folder / name).is_file() for name in names)
    except OSError:
        return False


def _write_env(root: Path, host: AgentHost) -> None:
    settings = _settings(root)
    env = dict(settings.get("env", {}))
    folders = [str(f) for f in host.command_dirs.values() if f is not None]
    kept = [
        e
        for e in host.path.split(os.pathsep)
        if e
        and not any(_same_folder(e, Path(f)) for f in folders)
        and not _inside(Path(e), host.repo)
        and not _holds_own_command(Path(e))
    ]
    env["PATH"] = os.pathsep.join([*folders, *kept])
    env.pop(SERVER_VAR, None)
    path = root / SETTINGS
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps({**settings, "env": env}, indent=2) + "\n").encode("utf-8"))


_PROBES: Final[tuple[Callable[[Path, AgentHost], list[Gap]], ...]] = (
    _host_gaps,
    _project_gaps,
    _skill_gaps,
    _note_gaps,
    _env_gaps,
)
_WRITERS: Final[dict[str, Callable[[Path, AgentHost], str | None]]] = {
    "project": _add_project,
    "skill": _link_skill,
    "note": _write_note,
    "import": _write_import,
    "path": _write_env,
    "server": _write_env,
}
