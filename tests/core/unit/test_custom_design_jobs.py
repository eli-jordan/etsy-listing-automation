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
from etsy_listings.core.clients.printify import OrderLineItemSpec, OrderSpec, ShippingAddress
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.orders import Order, OrderStore, Tracking, Variant, transitions
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_listing, set_etsy_shop_id, set_shop_id
from tests.support.cli_host import ScriptedCliHost, finished
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette
from tests.support.listings import applied
from tests.support.pipeline import a_catalog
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
        if order_runs(store.workspace, 1)[0].state == "asking":
            break
        threading.Event().wait(0.05)
    assert order_runs(store.workspace, 1)[0].id == record.id
    assert order_runs(store.workspace, 1)[0].state == "asking"


def test_the_print_files_job_upscales_with_x4plus_through_the_app_s_cli_host(
    workspace_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Technical design, *Print files and fulfilment*: after approval the app makes the print
    file. The binary is named by the override, so nothing downloads. A model an older
    settings.yaml still names is ignored."""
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

    print_dir = workspace.order_dir(1) / layout.ORDER_PRINT_DIR
    assert (print_dir / layout.ORDER_PRINT_FILE).is_file()
    argv = clients.cli_host.last_managed.argv
    assert argv[0] == str(binary)
    assert argv[argv.index("-n") + 1] == "realesrgan-x4plus"


PRINTIFY_SHOP_ID = 28877318


def _shipping_workspace(root: Path) -> Workspace:
    set_shop_id(root, PRINTIFY_SHOP_ID)
    set_etsy_shop_id(root, SHOP_ID)
    edit_listing(root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    return Workspace.discover(root_override=root)


def _shipping_clients(receipt: int) -> FakeClients:
    clients = FakeClients(catalog=a_catalog())
    paid = {**cassette("receipt-paid.json"), "receipt_id": receipt}
    clients.etsy_receipts.seed_receipt(SHOP_ID, Receipt.model_validate(paid))
    return clients


def _copying_upscaler(argv: list[str], **_: object) -> ProcessResult:
    source, target = Path(argv[argv.index("-i") + 1]), Path(argv[argv.index("-o") + 1])
    target.write_bytes(source.read_bytes())
    return finished()


def test_the_print_files_job_creates_the_printify_order_on_hold_through_the_app_s_clients(
    workspace_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Technical design, *Print files and fulfilment*: steps 1 to 4 follow approval."""
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(tmp_path / "realesrgan-ncnn-vulkan"))
    workspace = _shipping_workspace(workspace_root)
    store = OrderStore(workspace)
    approved_order(store, 1, key_design())
    clients = _shipping_clients(1)
    clients.cli_host = ScriptedCliHost(managed={(): _copying_upscaler})
    jobs = {job.name: job for job in custom_design_jobs(workspace, clients.factories())}

    jobs["print_files"].run()

    order = store.require(1)
    assert (order.status, order.printify_order_id) == ("on_hold_in_printify", "fake-order-1")
    assert [spec.external_id for spec in clients.printify_orders.created] == ["1"]


def test_the_printify_orders_job_pushes_tracking_through_the_app_s_clients(
    workspace_root: Path,
) -> None:
    workspace = _shipping_workspace(workspace_root)
    store = OrderStore(workspace)
    approved_order(store, 1, key_design())
    transitions.print_file_ready(store, 1, at=NOW)
    clients = _shipping_clients(1)
    printify_id = clients.printify_orders.create_order(PRINTIFY_SHOP_ID, _any_spec(external_id="1"))
    transitions.printify_status(store, 1, status="on_hold", printify_order_id=printify_id, at=NOW)
    clients.printify_orders.submit(PRINTIFY_SHOP_ID, printify_id)
    clients.printify_orders.ship(PRINTIFY_SHOP_ID, printify_id, carrier="usps", number="9400")
    jobs = {job.name: job for job in custom_design_jobs(workspace, clients.factories())}

    jobs["printify_orders"].run()

    assert store.require(1).status == "shipped"
    assert [(r, s.carrier_name) for r, s in clients.etsy_receipts.shipments_sent] == [(1, "USPS")]


def test_the_retention_job_clears_orders_delivered_90_days_ago_through_the_app_s_clients(
    workspace_root: Path,
) -> None:
    """Technical design, *Retention and backups*: the buyer's photo goes and the order's
    Printify product is deleted."""
    workspace = _shipping_workspace(workspace_root)
    store = OrderStore(workspace)
    approved_order(store, 1, key_design())
    transitions.print_file_ready(store, 1, at=NOW)
    products = FakePrintifyClient()
    clients = _shipping_clients(1)
    clients.printify = products
    clients.printify_orders = FakePrintifyOrderClient(products=products)
    printify_id = clients.printify_orders.create_order(PRINTIFY_SHOP_ID, _any_spec(external_id="1"))
    transitions.printify_status(store, 1, status="on_hold", printify_order_id=printify_id, at=NOW)
    tracking = Tracking(number="9400", carrier="USPS")
    transitions.shipment(store, 1, tracking=tracking, at=NOW)
    delivered = datetime.now(UTC) - timedelta(days=91)
    transitions.closed(store, 1, at=delivered)
    jobs = {job.name: job for job in custom_design_jobs(workspace, clients.factories())}

    jobs["retention"].run()

    assert not (workspace.order_dir(1) / layout.ORDER_VERSIONS_DIR).exists()
    assert products.deleted == ["fake-order-product-1-1"]


def _any_spec(*, external_id: str) -> OrderSpec:
    address = ShippingAddress(
        first_name="T", last_name="B", country="US", address1="1", city="c", zip="z"
    )
    item = OrderLineItemSpec(706, 29, 1021, {"front": "https://images.printify.test/x.png"})
    return OrderSpec(external_id=external_id, line_items=(item,), address_to=address)
