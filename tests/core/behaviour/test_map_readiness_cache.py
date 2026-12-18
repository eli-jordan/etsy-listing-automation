"""The catalog's map readiness: remembered per template while its folder is unchanged."""

from pathlib import Path

import pytest

from etsy_listings.core.application import preparation_views
from etsy_listings.core.application.preparation_views import map_readiness
from etsy_listings.core.workspace import Workspace

from tests.support.marigold import marigold_template


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    marigold_template(workspace_root)
    return marigold_template(workspace_root, name="other")


@pytest.fixture
def facts_read(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    read: list[str] = []
    real = preparation_views.saved_preparation_facts

    def counting(workspace: Workspace, name: str):
        read.append(name)
        return real(workspace, name)

    monkeypatch.setattr(preparation_views, "saved_preparation_facts", counting)
    return read


def test_every_marigold_template_is_answered(workspace: Workspace, facts_read) -> None:
    readiness = map_readiness(workspace)

    assert sorted(readiness) == ["other", "shirt"]
    assert readiness["shirt"].state == "needs_preparation"
    assert sorted(facts_read) == ["other", "shirt"]


def test_unchanged_templates_are_not_read_again(workspace: Workspace, facts_read) -> None:
    first = map_readiness(workspace)
    facts_read.clear()

    assert map_readiness(workspace) == first
    assert facts_read == []


def test_a_file_written_in_a_template_is_read_again_at_once(
    workspace: Workspace, facts_read
) -> None:
    map_readiness(workspace)
    facts_read.clear()
    current = workspace.template_map_current("shirt")
    current.parent.mkdir(parents=True)
    current.write_text("{not json", encoding="utf-8")

    readiness = map_readiness(workspace)

    assert facts_read == ["shirt"]
    assert readiness["shirt"].state == "out_of_date"


def test_a_template_mid_calibration_answers_again_once_it_is_recovered(
    workspace: Workspace,
) -> None:
    transaction = workspace.template_calibration_transaction("shirt")
    transaction.mkdir(parents=True)
    assert sorted(map_readiness(workspace)) == ["other"]

    transaction.rmdir()

    assert sorted(map_readiness(workspace)) == ["other", "shirt"]
