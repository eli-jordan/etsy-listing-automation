"""The preparation journal parses each file once and still sees changes made outside it."""

from pathlib import Path

import pytest

from etsy_listings.core.application.preparation.coordinator import Preparations
from etsy_listings.core.application.preparation.models import Job
from etsy_listings.core.preparation.runtime import Runtime
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.calibration import json_bytes

from tests.support.marigold import journal_job


@pytest.fixture
def preparations(workspace_root: Path) -> Preparations:
    return Preparations(Workspace.discover(root_override=workspace_root), runtime=Runtime())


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


def save(preparations: Preparations, job: Job, *, as_id: str | None = None) -> Path:
    path = preparations.workspace.preparation_job_file(as_id or job.id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json_bytes(job.model_dump(mode="json")))
    return path


def test_repeated_reads_parse_unchanged_journals_once(
    preparations: Preparations, parses: list[str]
) -> None:
    save(preparations, journal_job("first", 2))
    save(preparations, journal_job("second", 1))

    assert [job.id for job in preparations.list_jobs()] == ["second", "first"]
    assert [job.id for job in preparations.list_jobs()] == ["second", "first"]
    assert sorted(parses) == ["first", "second"]


def test_a_write_is_read_back_without_parsing_again(
    preparations: Preparations, parses: list[str]
) -> None:
    save(preparations, journal_job("job", 1))

    cancelled = preparations.cancel("job")

    assert preparations.status("job") is cancelled
    assert preparations.list_jobs(active_only=True) == []
    assert parses == ["job"]


def test_an_edit_made_outside_the_app_is_seen_on_the_next_read(
    preparations: Preparations,
) -> None:
    save(preparations, journal_job("job", 1))
    assert preparations.status("job").phase == "queued"

    save(preparations, journal_job("job", 1, phase="failed"))

    assert preparations.status("job").phase == "failed"


def test_a_deleted_journal_leaves_the_listing(preparations: Preparations) -> None:
    save(preparations, journal_job("kept", 1))
    gone = save(preparations, journal_job("gone", 2))
    assert len(preparations.list_jobs()) == 2

    gone.unlink()

    assert [job.id for job in preparations.list_jobs()] == ["kept"]
    with pytest.raises(FileNotFoundError):
        preparations.status("gone")


def test_a_journal_naming_another_job_is_refused(preparations: Preparations) -> None:
    save(preparations, journal_job("other", 1), as_id="job")

    with pytest.raises(ValueError, match="does not match"):
        preparations.status("job")


def test_an_oversized_journal_is_refused(preparations: Preparations) -> None:
    save(preparations, journal_job("job", 1)).write_bytes(b" " * (4 * 1024 * 1024 + 1))

    with pytest.raises(ValueError, match="size limit"):
        preparations.status("job")


def test_queued_ids_follow_queue_order(preparations: Preparations) -> None:
    save(preparations, journal_job("later", 3))
    save(preparations, journal_job("running", 1, phase="running"))
    save(preparations, journal_job("sooner", 2))

    assert preparations.queued_job_ids() == ["sooner", "later"]
