"""The preparation journal parses each file once and still sees changes made outside it."""

from pathlib import Path

import pytest

from etsy_listings.core.application.preparation.models import Job
from etsy_listings.core.application.preparation.store import Store
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.calibration import json_bytes

from tests.support.marigold import journal_job


@pytest.fixture
def store(workspace_root: Path) -> Store:
    return Store(Workspace.discover(root_override=workspace_root))


@pytest.fixture
def parses(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []
    original = Job.model_validate_json

    def counted(data: bytes | str) -> Job:
        job = original(data)
        seen.append(job.id)
        return job

    monkeypatch.setattr(Job, "model_validate_json", counted)
    return seen


def rewrite(store: Store, job: Job) -> None:
    path = store.workspace.preparation_job_file(job.id)
    path.write_bytes(json_bytes(job.model_dump(mode="json")))


def test_repeated_reads_parse_unchanged_journals_once(store: Store, parses: list[str]) -> None:
    store.write(journal_job("first", 2))
    store.write(journal_job("second", 1))
    fresh = Store(store.workspace)

    assert [job.id for job in fresh.jobs()] == ["second", "first"]
    assert [job.id for job in fresh.jobs()] == ["second", "first"]
    assert sorted(parses) == ["first", "second"]


def test_a_write_is_read_back_without_parsing(store: Store, parses: list[str]) -> None:
    written = store.write(journal_job("job", 1), phase="running")

    assert store.read("job") is written
    assert store.jobs() == [written]
    assert parses == []


def test_an_edit_made_outside_the_store_is_seen_on_the_next_read(
    store: Store, parses: list[str]
) -> None:
    store.write(journal_job("job", 1))
    rewrite(store, journal_job("job", 1, phase="cancelled"))

    assert store.read("job").phase == "cancelled"
    assert parses == ["job"]


def test_a_deleted_journal_leaves_the_listing_and_the_cache(store: Store) -> None:
    store.write(journal_job("kept", 1))
    store.write(journal_job("gone", 2))
    store.workspace.preparation_job_file("gone").unlink()

    assert [job.id for job in store.jobs()] == ["kept"]
    with pytest.raises(FileNotFoundError):
        store.read("gone")


def test_a_journal_naming_another_job_is_refused(store: Store) -> None:
    store.write(journal_job("job", 1))
    other = journal_job("other", 1)
    store.workspace.preparation_job_file("job").write_bytes(
        json_bytes(other.model_dump(mode="json"))
    )

    with pytest.raises(ValueError, match="does not match"):
        store.read("job")


def test_an_oversized_journal_is_refused(store: Store) -> None:
    store.write(journal_job("job", 1))
    store.workspace.preparation_job_file("job").write_bytes(b" " * (4 * 1024 * 1024 + 1))

    with pytest.raises(ValueError, match="size limit"):
        store.read("job")
