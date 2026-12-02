"""The custom-designs feature's timed jobs and their intervals."""

from datetime import timedelta

from etsy_listings.core.application.custom_design_jobs import custom_design_jobs


def test_the_six_jobs_run_at_the_technical_design_s_intervals() -> None:
    assert {job.name: job.every for job in custom_design_jobs()} == {
        "etsy_receipts": timedelta(hours=1),
        "printify_orders": timedelta(hours=1),
        "deadlines": timedelta(minutes=10),
        "design_runs": timedelta(minutes=1),
        "blocked_retry": timedelta(hours=1),
        "retention": timedelta(days=1),
    }


def test_each_job_names_its_work_for_the_backup_status() -> None:
    labels = [job.label for job in custom_design_jobs()]
    assert all(labels)
    assert len(set(labels)) == len(labels)
