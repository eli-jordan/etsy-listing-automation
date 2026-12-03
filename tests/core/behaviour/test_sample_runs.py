"""``samples`` design runs (technical design, *Jobs*; plan PR 19): **Generate** on the
Customisation tab queues one run over every sample, the design-run queue starts it like an
order's, and the agent saves each sample's proofs through ``add-version --sample``."""

from __future__ import annotations

import itertools
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.orders import samples
from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    ModelNotAllowedError,
    SampleNotNamedError,
    VersionCapError,
    add_version,
    context,
    log,
)
from etsy_listings.core.application.orders.design_runs import DesignRuns, open_samples_session
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders.runs import (
    all_listing_runs,
    listing_runs,
    load_run,
    run_dir,
    save_run,
)
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.cli_host import ScriptedCliHost
from tests.support.t3 import (
    LINK,
    T3_PATH,
    THREAD,
    DesignAgent,
    key_design,
    t3_completed,
    t3_opened,
    t3_shown,
)

NOW = datetime(2026, 12, 3, 9, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo", "required": True, "fills": "subject"}
NAME = {"id": "name", "type": "text", "label": "Name", "fills": "name"}
NB, GPT = "nano-banana-2.1", "gpt-image-2"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": [PHOTO, NAME], "proofs": [{"model": NB}, {"model": GPT}]},
    )
    path = workspace_root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    path.write_bytes(yaml.safe_dump(document).encode())
    workspace = Workspace.discover(root_override=workspace_root)
    for label, name in (("Golden, BISCUIT", "BISCUIT"), ("Frenchie, no name", "")):
        samples.save_sample(
            workspace,
            LISTING,
            sample=None,
            label=label,
            answers={"name": name},
            photo=key_design((40, 40)),
            at=NOW,
        )
    return workspace


def _running(workspace: Workspace) -> str:
    record = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
    save_run(workspace, record.model_copy(update={"state": "running"}))
    return record.id


def _add(workspace: Workspace, run: str, sample: str | None, model: str = NB) -> Any:
    return add_version(workspace, run, key_design(), AgentVersion(model, "Ok"), sample=sample)


def test_the_queue_runs_the_samples_job_and_its_proofs_land_on_each_sample(
    workspace: Workspace,
) -> None:
    def make_proofs(run: str) -> ProcessResult:
        for sample in ("s1", "s2"):
            for model in (NB, GPT):
                _add(workspace, run, sample, model)
        log(workspace, run, "Four proofs made.")
        return t3_completed({"summary": "Proofs for both samples.", "spend": 0.22})

    agent = DesignAgent({"samples": make_proofs})
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): agent},
        runs={("thread", "show"): t3_shown()},
    )
    queue = DesignRuns(workspace, T3Client(host), clock=lambda: NOW)
    run = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    assert "Job: samples" in agent.briefs[0]
    ended = load_run(workspace, run.id)
    assert (ended.state, ended.summary, ended.spend) == (
        "finished",
        "Proofs for both samples.",
        0.22,
    )
    assert (ended.thread_id, ended.link) == (THREAD, LINK)
    assert [line.text for line in ended.log] == ["Four proofs made."]
    found = list_samples(workspace, LISTING)
    assert [[p.model for p in s.proofs] for s in found] == [[NB, GPT], [NB, GPT]]
    assert (workspace.listing_samples_dir(LISTING) / "s2" / "proofs" / "v2.png").is_file()


def test_a_samples_run_saves_its_thread_link_while_it_works(workspace: Workspace) -> None:
    """The panel polls while a run works, so **Agent session** shows as soon as it's saved."""
    seen: list[Any] = []

    def make_proofs(run: str) -> ProcessResult:
        record = load_run(workspace, run)
        for _ in range(500):
            if record.link:
                break
            time.sleep(0.02)
            record = load_run(workspace, run)
        seen.append(record)
        _add(workspace, run, "s1")
        return t3_completed({"summary": "One proof."})

    agent = DesignAgent({"samples": make_proofs})
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): agent},
        runs={("thread", "list"): agent.listed, ("thread", "show"): t3_shown()},
    )
    delays = lambda: itertools.repeat(0.01)  # noqa: E731 -- a schedule for this test only
    queue = DesignRuns(workspace, T3Client(host, delays=delays), clock=lambda: NOW)
    run = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    assert agent.titles[0].startswith(f"Design run {run.id} (samples) ")
    assert (seen[0].state, seen[0].thread_id, seen[0].link) == ("running", THREAD, LINK)
    ended = load_run(workspace, run.id)
    assert (ended.state, ended.thread_id, ended.link) == ("finished", THREAD, LINK)


def test_a_new_run_replaces_a_samples_older_proofs(workspace: Workspace) -> None:
    first = _running(workspace)
    _add(workspace, first, "s1")
    _add(workspace, first, "s1", GPT)
    samples.end_run(
        workspace,
        first,
        state="finished",
        at=NOW,
        thread_id=None,
        link=None,
        summary=None,
        spend=None,
        error=None,
    )
    second = _running(workspace)
    _add(workspace, second, "s1", GPT)

    [s1, _] = list_samples(workspace, LISTING)
    assert [(p.id, p.model) for p in s1.proofs] == [("v1", GPT)]
    assert s1.run == second


def test_the_context_lists_every_samples_answers(workspace: Workspace) -> None:
    run = _running(workspace)

    found = context(workspace, run)

    assert found.order is None
    assert found.run.job == "samples"
    assert [s.label for s in found.samples] == ["Golden, BISCUIT", "Frenchie, no name"]
    photo = Path(found.samples[0].answers["photo"])
    assert photo.is_file()
    assert photo.parent.name == "s1"
    assert found.samples[1].answers == {"photo": str(photo.parent.parent / "s2" / "photo.png")}
    assert found.allowed_models == [NB, GPT]
    assert found.budget["max_versions"] == 4
    assert Path(found.paths["run"]).name == run


def test_a_samples_run_tries_providers_in_the_shop_s_order(workspace: Workspace) -> None:
    """The Admin page's Custom designs panel orders Kie and Kittl, and sets the Kittl reserve,
    for every design run, samples included (plan PR 20)."""
    path = workspace.root / "settings.yaml"
    document = yaml.safe_load(path.read_text(encoding="utf-8"))
    document["custom_designs"]["providers"] = ["kie", "kittl"]
    document["custom_designs"]["kittl_reserve_per_day"] = 4
    path.write_bytes(yaml.safe_dump(document).encode())

    found = context(workspace, _running(workspace))

    assert found.budget["providers"] == ["kie", "kittl"]
    assert found.budget["kittl_reserve_per_day"] == 4


def test_a_samples_proof_must_name_an_allowed_model_its_sample_and_fit_the_cap(
    workspace: Workspace,
) -> None:
    run = _running(workspace)

    with pytest.raises(SampleNotNamedError):
        _add(workspace, run, None)
    with pytest.raises(samples.SampleMissingError):
        _add(workspace, run, "s9")
    with pytest.raises(ModelNotAllowedError):
        _add(workspace, run, "s1", "flux-2")
    for _ in range(4):
        _add(workspace, run, "s1")
    with pytest.raises(VersionCapError):
        _add(workspace, run, "s2")


def test_agent_session_opens_a_samples_thread_the_seller_works_in(workspace: Workspace) -> None:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "start"): t3_opened(), ("thread", "show"): t3_shown()},
    )

    record = open_samples_session(workspace, LISTING, T3Client(host), at=NOW)

    assert (record.state, record.link) == ("interactive", LINK)
    assert "--sample" in (run_dir(workspace, record) / "brief.txt").read_text("utf-8")
    _add(workspace, record.id, "s2")
    assert list_samples(workspace, LISTING)[1].proofs[0].model == NB


def test_runs_named_for_another_listing_are_left_out(workspace: Workspace) -> None:
    """A renamed or copied listing folder carries runs whose ids name the old listing; their
    folders resolve there, so the queue and the panel leave them alone."""
    run = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
    copy = workspace.listing_dir("pet-copy")
    copy.mkdir()
    shutil.copytree(workspace.listing_samples_dir(LISTING), copy / "samples")

    assert listing_runs(workspace, "pet-copy") == []
    assert [r.id for r in all_listing_runs(workspace)] == [run.id]
    assert len(list_samples(workspace, "pet-copy")) == 2
