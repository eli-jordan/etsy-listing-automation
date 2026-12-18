"""The template scans skip only folders their readers never read, so edits to what they do read
still show at once."""

from pathlib import Path

import pytest

from etsy_listings.core.application import mockup_templates
from etsy_listings.core.application.mockup_templates import list_templates
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.facts import WorkspaceFacts

from tests.support.marigold import marigold_template


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return marigold_template(workspace_root)


def _write(path: Path, data: bytes = b"x") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _token(workspace: Workspace) -> object:
    return dict(WorkspaceFacts.gather(workspace).templates_token)["shirt"]


@pytest.fixture
def overviews(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    made: list[str] = []
    real = mockup_templates._overview

    def counting(workspace: Workspace, name: str):
        made.append(name)
        return real(workspace, name)

    monkeypatch.setattr(mockup_templates, "_overview", counting)
    return made


def test_maps_being_written_leave_the_facts_alone(workspace: Workspace) -> None:
    before = _token(workspace)

    _write(workspace.template_maps_dir("shirt") / "staging" / "g1" / "manifest.json")

    assert _token(workspace) == before


def test_a_mask_edit_reaches_the_facts_even_for_a_placement_named_staging(
    workspace: Workspace,
) -> None:
    before = _token(workspace)

    _write(workspace.template_renderer_dir("shirt") / "masks" / "staging" / "edited.png")

    assert _token(workspace) != before


def test_the_current_maps_reach_the_facts(workspace: Workspace) -> None:
    before = _token(workspace)

    _write(workspace.template_map_current("shirt"), b"{}")

    assert _token(workspace) != before


def test_renderer_files_leave_the_overview_alone_and_the_config_does_not(
    workspace: Workspace, overviews: list[str]
) -> None:
    list_templates(workspace)
    overviews.clear()

    _write(workspace.template_renderer_dir("shirt") / "masks" / "edited.png")
    list_templates(workspace)
    assert overviews == []

    config = workspace.template_config_file("shirt")
    config.write_bytes(config.read_bytes() + b"labels: [sale]\n")
    [shirt] = [t for t in list_templates(workspace) if t.name == "shirt"]
    assert overviews == ["shirt"]
    assert shirt.labels == ["sale"]
