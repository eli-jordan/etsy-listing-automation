"""The custom-designs feature's timed jobs, their intervals, and what the
receipts job does with the app's clients."""

import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.orders import Order, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import runs_of
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_listing, set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost, finished
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette
from tests.support.listings import applied
from tests.support.print_files import approved_order, key_design
from tests.support.t3 import T3_PATH, t3_asking, t3_shown

SHOP_ID = 67961328
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)


def test_the_seven_jobs_run_at_the_technical_design_s_intervals(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    jobs = custom_design_jobs(workspace, FakeClients().factories())
    assert {job.name: job.every for job in jobs} == {
        "etsy_receipts": timedelta(hours=1),
        "printify_orders": timedelta(hours=1),
        "deadlines": timedelta(minutes=10),
        "design_runs": timedelta(minutes=1),
        "print_files": timedelta(minutes=1),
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


def test_the_design_runs_job_starts_queued_runs_through_the_app_s_t3(
    workspace_root: Path,
) -> None:
    settings = b"custom_designs:\n  design_runs:\n    t3_project: shop-workspace\n"
    (workspace_root / "settings.yaml").write_bytes(settings)
    workspace = Workspace.discover(root_override=workspace_root)
    store = OrderStore(workspace)
    order = Order(receipt=1, listing="x", ordered_at=NOW, variant=Variant(colour="", size=""))
    transitions.intake(store, order, at=NOW)
    record = request_run(workspace, 1, job="photo-check", at=NOW)
    asked = threading.Event()

    def ask(_argv: list[str], **_: object) -> ProcessResult:
        asked.set()
        return t3_asking()

    clients = FakeClients()
    clients.cli_host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): ask},
        runs={("thread", "show"): t3_shown()},
    )
    jobs = {job.name: job for job in custom_design_jobs(workspace, clients.factories())}

    jobs["design_runs"].run()

    assert asked.wait(10)
    for _ in range(200):
        if runs_of(store, 1)[0].state == "asking":
            break
        threading.Event().wait(0.05)
    assert runs_of(store, 1)[0].id == record.id
    assert runs_of(store, 1)[0].state == "asking"


def test_the_print_files_job_upscales_with_the_set_model_through_the_app_s_cli_host(
    workspace_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Technical design, *Print files and fulfilment*: after approval the app makes the print
    file. The binary is named by the override, so nothing downloads."""
    binary = tmp_path / "tools" / "realesrgan-ncnn-vulkan"
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(binary))
    upscaler = b"custom_designs:\n  upscaler:\n    model: realesrgan-x4plus-anime\n"
    (workspace_root / "settings.yaml").write_bytes(upscaler)
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    workspace = Workspace.discover(root_override=workspace_root)
    store = OrderStore(workspace)
    approved_order(store, 1, key_design())

    def upscale(argv: list[str], **_: object) -> ProcessResult:
        source, target = Path(argv[argv.index("-i") + 1]), Path(argv[argv.index("-o") + 1])
        target.write_bytes(source.read_bytes())
        return finished()

    clients = FakeClients()
    clients.cli_host = ScriptedCliHost(managed={(): upscale})
    jobs = {job.name: job for job in custom_design_jobs(workspace, clients.factories())}

    jobs["print_files"].run()

    assert store.require(1).status == "finishing"
    argv = clients.cli_host.last_managed.argv
    assert argv[0] == str(binary)
    assert argv[argv.index("-n") + 1] == "realesrgan-x4plus-anime"
