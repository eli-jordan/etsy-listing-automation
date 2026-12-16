"""``samples`` design runs (technical design, *Jobs*, *Samples' proofs*; plan PR 19):
**Generate** on the Customisation tab queues one run over every sample, the design-run queue
sends it into the listing's one thread like an order's, and the agent saves each sample's
proofs through ``add-version --sample``, each replacing the sample's proof from its model."""

from __future__ import annotations

import itertools
import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.application.orders import samples
from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    VersionCapError,
    add_version,
    context,
    log,
    open_session,
)
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.orders.runs import (
    all_listing_runs,
    listing_runs,
    listing_thread,
    load_run,
    run_dir,
    save_run,
)
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.print_files import FakeUpscaler
from tests.support.t3 import LINK, THREAD, DesignAgent, Turn, key_design, turn_finished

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


@pytest.mark.parametrize(
    ("answers", "photo", "refusal"),
    [
        ({"name": "BISCUIT"}, False, "Photo"),
        ({"name": "THIRTEEN LETTERS"}, True, "'Name' takes up to 12"),
        ({"size": "Square"}, True, "isn't one of the options for 'Badge'"),
        ({"colour": "red"}, True, "no question 'colour'"),
        ({"photo": "photo.jpg"}, True, "takes a photo file"),
    ],
)
def test_a_sample_s_answers_must_fit_the_listing_s_questions(
    workspace: Workspace, answers: dict[str, str], *, photo: bool, refusal: str
) -> None:
    size = {
        "id": "size",
        "type": "choice",
        "label": "Badge",
        "options": ["Round", "Oval"],
        "fills": "shape",
    }
    name = {**NAME, "max_length": 12}
    edit_listing(workspace.root, custom={"questions": [PHOTO, name, size], "proofs": []})
    before = list_samples(workspace, LISTING)

    with pytest.raises(RefusedError, match=refusal):
        samples.save_sample(
            workspace,
            LISTING,
            sample=None,
            label="Golden",
            answers=answers,
            photo=key_design((40, 40)) if photo else None,
            at=NOW,
        )

    assert list_samples(workspace, LISTING) == before


def test_a_text_answer_is_cut_at_the_256_etsy_takes_when_the_question_sets_no_limit(
    workspace: Workspace,
) -> None:
    with pytest.raises(RefusedError, match="takes up to 256"):
        samples.save_sample(
            workspace,
            LISTING,
            sample=None,
            label="Long",
            answers={"name": "X" * 257},
            photo=key_design((40, 40)),
            at=NOW,
        )


def test_a_stock_listing_has_no_samples_and_generate_needs_one(workspace: Workspace) -> None:
    for sample in list_samples(workspace, LISTING):
        samples.remove_sample(workspace, LISTING, sample.id)
    with pytest.raises(ConflictError, match="add a sample first"):
        samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    edit_listing(workspace.root, kind="stock", custom=None)
    with pytest.raises(ConflictError, match="isn't a custom listing"):
        samples.save_sample(
            workspace, LISTING, sample=None, label="x", answers={}, photo=None, at=NOW
        )


def test_generate_is_refused_while_a_samples_run_is_queued(workspace: Workspace) -> None:
    queued = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    with pytest.raises(ConflictError, match=f"samples run {queued.id} is still queued"):
        samples.request_run(workspace, LISTING, max_spend=None, at=NOW)


def _running(workspace: Workspace) -> str:
    record = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
    save_run(workspace, record.model_copy(update={"state": "running"}))
    return record.id


def _add(workspace: Workspace, run: str, sample: str | None, model: str = NB) -> Any:
    said = AgentVersion(model, "Ok")
    return add_version(workspace, run, key_design(), said, FakeUpscaler(), sample=sample, at=NOW)


def _queue(agent: DesignAgent) -> DesignRuns:
    delays = lambda: itertools.repeat(0.01)  # noqa: E731 -- a schedule for these tests only
    return DesignRuns(
        agent.workspace, T3Client(agent.host()), clock=lambda: NOW, delays=delays, idle_grace=0
    )


def _end(workspace: Workspace, run: str) -> None:
    samples.end_run(workspace, run, state="finished", at=NOW, summary=None, spend=None, error=None)


def test_the_queue_runs_the_samples_job_and_its_proofs_land_on_each_sample(
    workspace: Workspace,
) -> None:
    def make_proofs(run: str) -> Turn:
        for sample in ("s1", "s2"):
            for model in (NB, GPT):
                _add(workspace, run, sample, model)
        log(workspace, run, "Four proofs made.")
        return turn_finished({"summary": "Proofs for both samples.", "spend": 0.22})

    agent = DesignAgent(workspace, {"samples": make_proofs})
    queue = _queue(agent)
    run = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    queue.tick()
    assert queue.wait(timeout=60)

    assert "Job: samples" in agent.briefs[0]
    assert f"`etsy-listings design finish {run.id}`" in agent.briefs[0]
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


def test_every_generate_goes_into_the_listing_s_one_thread(workspace: Workspace) -> None:
    def one_proof(run: str) -> Turn:
        _add(workspace, run, "s1")
        return turn_finished({"summary": "One proof."})

    agent = DesignAgent(workspace, {"samples": one_proof})
    queue = _queue(agent)
    for _ in range(2):
        samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
        queue.tick()
        assert queue.wait(timeout=60)

    assert agent.sent == [("start", THREAD), ("send", THREAD)]
    assert agent.titles == [f"Samples: {LISTING}"]
    assert all("t3_thread_group" not in brief for brief in agent.briefs)
    thread = listing_thread(workspace, LISTING)
    assert thread is not None
    assert (thread.thread_id, thread.link) == (THREAD, LINK)


def test_a_new_proof_replaces_the_samples_proof_from_its_model_under_the_same_id(
    workspace: Workspace,
) -> None:
    """So a listing mockup that prints ``samples/s1/proofs/v2.png`` shows the new proof."""
    first = _running(workspace)
    _add(workspace, first, "s1")
    _add(workspace, first, "s1", GPT)
    _end(workspace, first)
    second = _running(workspace)
    _add(workspace, second, "s1", GPT)

    [s1, _] = list_samples(workspace, LISTING)
    assert [(p.id, p.model) for p in s1.proofs] == [("v1", NB), ("v2", GPT)]
    assert s1.run == second
    folder = workspace.listing_samples_dir(LISTING) / "s1" / "proofs"
    assert sorted(p.name for p in folder.glob("*.png")) == ["v1.png", "v2.png"]
    [old] = (folder / "history").glob("v2-*.json")
    replaced = json.loads(old.read_text(encoding="utf-8"))
    assert (replaced["model"], replaced["replaced_by"]) == (GPT, second)
    assert old.with_suffix(".png").is_file()


def test_generate_retires_proofs_from_models_no_longer_on_the_listing(
    workspace: Workspace,
) -> None:
    first = _running(workspace)
    _add(workspace, first, "s1")
    _add(workspace, first, "s1", GPT)
    _end(workspace, first)
    edit_listing(
        workspace.root,
        kind="custom",
        custom={"questions": [PHOTO, NAME], "proofs": [{"model": NB}]},
    )

    samples.request_run(workspace, LISTING, max_spend=None, at=NOW)

    [s1, _] = list_samples(workspace, LISTING)
    assert [(p.id, p.model) for p in s1.proofs] == [("v1", NB)]
    history = workspace.listing_samples_dir(LISTING) / "s1" / "proofs" / "history"
    assert [p.name.partition("-")[0] for p in history.glob("*.png")] == ["v2"]


def test_a_proof_takes_an_id_no_retired_proof_used(workspace: Workspace) -> None:
    first = _running(workspace)
    _add(workspace, first, "s1", GPT)
    _end(workspace, first)
    edit_listing(
        workspace.root,
        kind="custom",
        custom={"questions": [PHOTO, NAME], "proofs": [{"model": NB}]},
    )
    second = samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
    save_run(workspace, second.model_copy(update={"state": "running"}))

    _add(workspace, second.id, "s1")

    [s1, _] = list_samples(workspace, LISTING)
    assert [(p.id, p.model) for p in s1.proofs] == [("v2", NB)]


def test_editing_a_sample_moves_its_proofs_to_the_history(workspace: Workspace) -> None:
    run = _running(workspace)
    _add(workspace, run, "s1")

    samples.save_sample(
        workspace,
        LISTING,
        sample="s1",
        label="Golden, BISCUIT",
        answers={"name": "BISCUIT II"},
        photo=None,
        at=NOW,
    )

    [s1, _] = list_samples(workspace, LISTING)
    assert s1.proofs == []
    history = workspace.listing_samples_dir(LISTING) / "s1" / "proofs" / "history"
    assert len(list(history.glob("v1-*.png"))) == 1


def test_a_proof_is_refused_for_a_sample_saved_since_the_run_read_its_context(
    workspace: Workspace,
) -> None:
    run = _running(workspace)
    context(workspace, run, at=NOW)
    later = NOW.replace(hour=10)
    samples.save_sample(
        workspace,
        LISTING,
        sample="s1",
        label="Golden",
        answers={"name": "REX"},
        photo=None,
        at=later,
    )
    with pytest.raises(ConflictError, match="last read it"):
        _add(workspace, run, "s1")

    context(workspace, run, at=later.replace(minute=5))
    _add(workspace, run, "s1")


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

    with pytest.raises(RefusedError, match="makes samples' proofs: name the sample"):
        _add(workspace, run, None)
    with pytest.raises(MissingError, match="has no sample"):
        _add(workspace, run, "s9")
    with pytest.raises(RefusedError, match="isn't a model this listing allows; it"):
        _add(workspace, run, "s1", "flux-2")
    for _ in range(4):
        _add(workspace, run, "s1")
    with pytest.raises(VersionCapError):
        _add(workspace, run, "s2")


def test_a_seller_session_on_the_samples_goes_in_the_listing_s_thread(
    workspace: Workspace,
) -> None:
    def one_proof(run: str) -> Turn:
        _add(workspace, run, "s1")
        return turn_finished({"summary": "One proof."})

    queue = _queue(DesignAgent(workspace, {"samples": one_proof}))
    samples.request_run(workspace, LISTING, max_spend=None, at=NOW)
    queue.tick()
    assert queue.wait(timeout=60)

    record = open_session(workspace, LISTING, at=NOW)

    assert (record.state, record.thread_id, record.link) == ("interactive", THREAD, LINK)
    assert record.caps is not None
    assert record.caps.max_versions is None
    assert "--sample" in (run_dir(workspace, record) / "brief.txt").read_text("utf-8")
    for _ in range(6):
        _add(workspace, record.id, "s2")
    assert [p.model for p in list_samples(workspace, LISTING)[1].proofs] == [NB]
    assert open_session(workspace, LISTING, at=NOW).id == record.id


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
