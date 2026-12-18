"""The preparation queue and the catalog's map readiness, each read in one pass."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.server.api.app import create_app

from tests.support.marigold import PreparationRuntime, journal_job, marigold_template


@pytest.fixture
def client(workspace_root: Path):
    workspace = marigold_template(workspace_root)
    marigold_template(workspace_root, name="other")
    with TestClient(create_app(workspace, preparation_runtime=PreparationRuntime())) as client:
        store = client.app.state.services.preparations.store
        for job in [
            journal_job("done", 1, phase="completed"),
            journal_job("first", 2),
            journal_job("failed", 3, phase="failed", template="other"),
            journal_job("second", 4, template="other"),
            journal_job("running", 5, phase="running"),
        ]:
            store.write(job)
        yield client


@pytest.fixture
def listings(client, monkeypatch: pytest.MonkeyPatch) -> list[None]:
    calls: list[None] = []
    store = client.app.state.services.preparations.store
    original = store.jobs

    def counted():
        calls.append(None)
        return original()

    monkeypatch.setattr(store, "jobs", counted)
    return calls


def positions(response) -> dict[str, int | None]:
    return {job["id"]: job["queue_position"] for job in response.json()}


def test_every_job_carries_its_queue_position_from_one_queue_read(client, listings) -> None:
    response = client.get("/api/preparation/jobs")

    assert positions(response) == {
        "done": None,
        "first": 1,
        "failed": None,
        "second": 2,
        "running": None,
    }
    assert len(listings) == 1


def test_an_empty_active_only_poll_reads_the_queue_once(client, listings) -> None:
    store = client.app.state.services.preparations.store
    for identity in ("first", "second", "running"):
        store.write(store.read(identity), phase="completed")
    listings.clear()

    response = client.get("/api/preparation/jobs", params={"active_only": True})

    assert response.json() == []
    assert len(listings) == 1


def test_a_template_status_reads_the_queue_once(client, listings) -> None:
    status = client.get("/api/templates/other/preparation").json()

    assert status["active_job"]["queue_position"] == 2
    assert len(listings) == 1


def test_active_only_leaves_out_finished_jobs(client) -> None:
    response = client.get("/api/preparation/jobs", params={"active_only": True})

    assert positions(response) == {"first": 1, "second": 2, "running": None}


def test_active_only_pages_after_filtering(client) -> None:
    response = client.get(
        "/api/preparation/jobs", params={"active_only": True, "offset": 1, "limit": 1}
    )

    assert positions(response) == {"second": 2}


def test_a_template_status_numbers_its_queued_job_among_all_templates(client) -> None:
    status = client.get("/api/templates/other/preparation").json()

    assert status["active_job"]["queue_position"] == 2
    assert status["latest_job"]["id"] == "second"


def test_a_template_with_a_job_under_way_is_preparing(client) -> None:
    assert client.get("/api/templates/other/coverage").json() == {
        "ready": False,
        "preparing": True,
    }


def test_readiness_answers_for_every_marigold_template_without_reading_jobs(
    client, listings
) -> None:
    response = client.get("/api/preparation/readiness")

    assert response.headers["cache-control"] == "no-store"
    readiness = response.json()
    assert sorted(readiness) == ["other", "shirt"]
    assert readiness["shirt"]["state"] == "needs_preparation"
    assert readiness["shirt"]["can_render"] is False
    assert listings == []
