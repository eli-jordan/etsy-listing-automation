"""The custom-designs feature's timed jobs, their intervals, and what the
receipts job does with the app's clients."""

from datetime import timedelta
from pathlib import Path

from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_listing, set_etsy_shop_id
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette
from tests.support.listings import applied

SHOP_ID = 67961328


def test_the_six_jobs_run_at_the_technical_design_s_intervals(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    jobs = custom_design_jobs(workspace, FakeClients().factories())
    assert {job.name: job.every for job in jobs} == {
        "etsy_receipts": timedelta(hours=1),
        "printify_orders": timedelta(hours=1),
        "deadlines": timedelta(minutes=10),
        "design_runs": timedelta(minutes=1),
        "blocked_retry": timedelta(hours=1),
        "retention": timedelta(days=1),
    }


def test_each_job_names_its_work_for_the_backup_status(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    labels = [job.label for job in custom_design_jobs(workspace, FakeClients().factories())]
    assert all(labels)
    assert len(set(labels)) == len(labels)


def test_the_receipts_job_takes_in_orders_through_the_app_s_etsy_clients(
    workspace_root: Path,
) -> None:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    photo = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
    edit_listing(workspace_root, kind="custom", custom={"questions": [photo]})
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=4630158848)
    receipt = Receipt.model_validate(cassette("receipt-paid.json"))
    clients = FakeClients()
    clients.etsy_receipts.seed_receipt(SHOP_ID, receipt)
    clients.uploads.update(
        dict.fromkeys((v.photo_url for v in receipt.transactions[0].photo_answers), b"jpeg")
    )
    [job] = [
        j for j in custom_design_jobs(workspace, clients.factories()) if j.name == "etsy_receipts"
    ]

    job.run()

    assert OrderStore(workspace).receipts() == [receipt.receipt_id]
