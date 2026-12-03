"""The design runs' T3 project: what its agents need, checked and written in the workspace."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from etsy_listings.core.application.orders.t3_project import (
    AgentHost,
    agent_host,
    check,
    note_text,
    set_up,
)
from etsy_listings.core.clients.t3 import T3Projects

from tests.support.cli_host import ScriptedCliHost
from tests.support.t3_projects import ScriptedT3Projects

SERVER = "http://127.0.0.1:8000"


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    skill = tmp_path / "repo" / ".claude" / "skills" / "custom-order-design"
    skill.mkdir(parents=True)
    (skill / "SKILL.md").write_bytes(b"---\nname: custom-order-design\n---\n")
    return tmp_path / "repo"


@pytest.fixture
def root(tmp_path: Path) -> Path:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "shop.yaml").write_bytes(b"{}\n")
    return workspace


def _host(repo: Path | None, tmp_path: Path, **changes: object) -> AgentHost:
    fields: dict[str, object] = {
        "repo": repo,
        "command_dirs": {"etsy-listings": tmp_path / "venv" / "Scripts", "t3": tmp_path / "t3"},
        "server_url": SERVER,
        "path": os.pathsep.join([str(tmp_path / "system"), str(tmp_path / "t3")]),
    }
    fields.update(changes)
    return AgentHost(**fields)  # type: ignore[arg-type]  # -- the test's overrides, by name


def _env(root: Path) -> dict[str, str]:
    return dict(json.loads((root / ".claude" / "settings.json").read_bytes())["env"])


def test_a_new_workspace_lacks_everything_and_check_writes_nothing(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    state = check(root, _host(repo, tmp_path))

    assert not state.ready
    assert sorted(g.key for g in state.gaps) == [
        "import",
        "note",
        "path",
        "path",
        "server",
        "skill",
    ]
    assert all(g.fixable for g in state.gaps)
    assert sorted(p.name for p in root.iterdir()) == ["shop.yaml"]


def test_set_up_links_the_skill_names_the_repo_and_sets_path_and_the_server(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    host = _host(repo, tmp_path)

    state = set_up(root, host)

    assert state.ready, state.gaps
    assert (root / ".claude" / "skills" / "custom-order-design" / "SKILL.md").is_file()
    agents = (root / "AGENTS.md").read_bytes().decode()
    assert agents == note_text(repo)
    assert f"`{repo}`" in agents
    assert (root / "CLAUDE.md").read_bytes() == b"@AGENTS.md\n"
    env = _env(root)
    assert env["ETSY_LISTINGS_SERVER"] == SERVER
    path = env["PATH"].split(os.pathsep)
    assert path == [
        str(tmp_path / "venv" / "Scripts"),
        str(tmp_path / "t3"),
        str(tmp_path / "system"),
    ]


def test_set_up_keeps_what_the_files_already_hold(root: Path, repo: Path, tmp_path: Path) -> None:
    (root / "AGENTS.md").write_bytes(b"# Shop notes\n\nKeep this.\n")
    (root / "CLAUDE.md").write_bytes(b"Be brief.\n")
    (root / ".claude").mkdir()
    settings = {"permissions": {"allow": ["Bash"]}, "env": {"KIE_API_KEY": "k"}}
    (root / ".claude" / "settings.json").write_bytes(json.dumps(settings).encode())

    set_up(root, _host(repo, tmp_path))

    agents = (root / "AGENTS.md").read_bytes().decode()
    assert agents.startswith("# Shop notes\n\nKeep this.\n\n<!-- etsy-listings: design runs -->")
    assert (root / "CLAUDE.md").read_bytes() == b"Be brief.\n\n@AGENTS.md\n"
    written = json.loads((root / ".claude" / "settings.json").read_bytes())
    assert written["permissions"] == {"allow": ["Bash"]}
    assert written["env"]["KIE_API_KEY"] == "k"


def test_files_are_written_with_lf_line_endings(root: Path, repo: Path, tmp_path: Path) -> None:
    (root / "AGENTS.md").write_bytes(b"# Shop notes\r\n")

    set_up(root, _host(repo, tmp_path))

    for name in ("AGENTS.md", "CLAUDE.md", ".claude/settings.json"):
        assert b"\r" not in (root / name).read_bytes(), name


def test_a_moved_repo_rewrites_the_note_in_place(root: Path, repo: Path, tmp_path: Path) -> None:
    old = tmp_path / "old-repo"
    (root / "AGENTS.md").write_bytes(f"# Notes\n\n{note_text(old)}\nAfter.\n".encode())

    state = set_up(root, _host(repo, tmp_path))

    agents = (root / "AGENTS.md").read_bytes().decode()
    assert state.ready
    assert str(old) not in agents
    assert agents == f"# Notes\n\n{note_text(repo)}After.\n"


def test_another_port_is_the_only_gap_after_set_up(root: Path, repo: Path, tmp_path: Path) -> None:
    set_up(root, _host(repo, tmp_path))

    moved = check(root, _host(repo, tmp_path, server_url="http://127.0.0.1:8123"))

    assert [g.key for g in moved.gaps] == ["server"]


def test_an_unreadable_settings_file_is_left_for_the_seller(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    (root / ".claude").mkdir()
    (root / ".claude" / "settings.json").write_bytes(b"{not json")

    state = set_up(root, _host(repo, tmp_path))

    [gap] = state.gaps
    assert (gap.key, gap.fixable) == ("settings", False)
    assert (root / ".claude" / "settings.json").read_bytes() == b"{not json"


def test_what_the_app_cant_find_is_not_fixable(root: Path, tmp_path: Path) -> None:
    host = _host(None, tmp_path, command_dirs={"etsy-listings": tmp_path, "t3": None})

    state = set_up(root, host)

    unfixable = {g.key: g.message for g in state.gaps if not g.fixable}
    assert set(unfixable) == {"repo", "command:t3"}
    assert unfixable["command:t3"] == "The app can't find t3."
    assert not (root / "AGENTS.md").exists(), "no repo to name"


def test_a_skill_folder_without_its_skill_is_not_overwritten(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    (root / ".claude" / "skills" / "custom-order-design").mkdir(parents=True)

    state = set_up(root, _host(repo, tmp_path))

    [gap] = state.gaps
    assert (gap.key, gap.fixable) == ("skill", False)


def test_the_running_app_finds_its_checkout_its_commands_and_t3(tmp_path: Path) -> None:
    t3 = tmp_path / "t3bin" / "t3.cmd"

    host = agent_host(ScriptedCliHost(installed={"t3": str(t3)}), server_url=SERVER)

    assert host.repo is not None
    assert (host.repo / ".claude" / "skills" / "custom-order-design" / "SKILL.md").is_file()
    assert host.command_dirs["t3"] == t3.parent
    assert host.command_dirs["etsy-listings"] is not None
    assert host.server_url == SERVER


def _with_projects(
    repo: Path, tmp_path: Path, projects: ScriptedT3Projects, **changes: object
) -> AgentHost:
    cli = ScriptedCliHost(installed={"t3": str(tmp_path / "t3" / "t3.cmd")}, runs=projects.runs)
    return _host(repo, tmp_path, projects=T3Projects(cli), title="TakeAHikeTees", **changes)


def test_a_workspace_no_t3_project_holds_is_a_gap_set_up_adds_with_the_shop_s_name(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    projects = ScriptedT3Projects()
    host = _with_projects(repo, tmp_path, projects)

    gaps = {g.key: g for g in check(root, host).gaps}
    assert gaps["project"].message == "No T3 Code project for this workspace yet."
    assert gaps["project"].fixable
    assert projects.added == []

    state = set_up(root, host)

    assert state.ready, state.gaps
    assert projects.added == [(str(root), "TakeAHikeTees")]


def test_a_project_t3_already_has_is_no_gap(root: Path, repo: Path, tmp_path: Path) -> None:
    host = _with_projects(repo, tmp_path, ScriptedT3Projects(roots={str(root)}))

    assert "project" not in {g.key for g in check(root, host).gaps}


def test_a_named_project_t3_lacks_is_left_for_the_seller(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    projects = ScriptedT3Projects()
    host = _with_projects(repo, tmp_path, projects, project="naturally-inked")

    state = set_up(root, host)

    [gap] = state.gaps
    assert (gap.key, gap.fixable) == ("project", False)
    assert "naturally-inked" in gap.message
    assert projects.added == []


def test_t3_code_not_running_leaves_the_project_unchecked(
    root: Path, repo: Path, tmp_path: Path
) -> None:
    host = _with_projects(repo, tmp_path, ScriptedT3Projects(running=False))

    gaps = {g.key: g for g in check(root, host).gaps}

    assert not gaps["project"].fixable
    assert gaps["project"].message.endswith("T3 Code isn't running.")
