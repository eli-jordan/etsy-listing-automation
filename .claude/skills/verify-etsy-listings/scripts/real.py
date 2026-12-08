"""Real services for a verification run, behind guards that keep them to what the seller allowed.

Allowed: Etsy **drafts** in the real shop (created, edited, deleted when the run made them);
Printify products (created, published to an Etsy draft, deleted); real T3 Code design runs
with Kittl and Kie under a spend cap; the real Marigold worker. Refused: activating or
publishing an Etsy listing, any write to an Etsy receipt, reading real receipts (no real
buyer's order enters a run), creating a Printify order, deleting anything the run did not
create. No run drives printify.com, so nothing is ever approved there.

Credentials come from the live workspace, read-only: ``shop.yaml``, ``.env`` and the Etsy
sign-in are copied into the throwaway workspace. The copy is **never refreshed**: Etsy
rotates the refresh token on every use, so refreshing would log the live app out. When the
copied access token goes stale, the run copies the live file again (read-only), picking up
the live app's own refresh; if that is stale too, Etsy calls are refused until the live app
refreshes it.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import yaml
from runs import LIVE_WORKSPACE, REPO, RunState
from seed import RECEIPTS

from tests.support.etsy_cassettes import cassette as etsy_cassette

if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from etsy_listings.core import connections
from etsy_listings.core.ai.host import LocalCliHost
from etsy_listings.core.application.dependencies import DEFAULT_CLIENTS, ClientFactories
from etsy_listings.core.clients.etsy.oauth import TokenResponse
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError, StoredTokens, TokenStore
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.printify import PrintifyApiError
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_target import ETSY_LISTING_ID_KEY
from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

COPIED_FILES = ("shop.yaml", ".env")
OVERLAID_DIRS = ("garment-profiles", "pricing-plans")
LIVE_TOKENS = LIVE_WORKSPACE / layout.AUTH_DIR / layout.ETSY_TOKENS_FILE
SPEND_CAP = Decimal("1.00")
"""Kittl and Kie spend one run may make, summed over every design run's ledger."""
RUN_SPEND = "0.50"
RUN_GENERATIONS = 2
"""At most two images per design run."""
TEST_RECIPIENT = "verify-etsy-listings test - never ordered"
"""Each design run's own budget (``custom_designs.budget.max_spend``)."""
LEDGER = "real-ledger.jsonl"
"""In evidence/: everything the run created on a real service, for cleanup and the report."""
DRAFT_STATES = frozenset({"draft", "edit"})
T3_TITLE = "verify-etsy-listings {run} (safe to remove)"
PRINT_DESIGN = "verify-print-size"
HELD_RECEIPT = RECEIPTS["Generating"]
PRINT_DESIGN_SIZE = (4200, 4800)
SAMPLE = "s1"
SAMPLE_PHOTO = REPO / "src/ui/design/assets/custom-orders/pet-french-bulldog.jpg"
"""The seeded sample's pet photo: the design board's, a photo the design agent can draw."""
"""Sample ids are `s<number>`; the app skips any other folder."""
SAMPLE_PROOF_SIZE = (1856, 2304)
CUSTOM_TITLE = "verify-etsy-listings custom test draft - safe to delete"
TEST_LEAD = "A test draft made by an automated check. It is deleted when the check ends."
TEST_PRICE = "349 NOK"
HTTP_NOT_FOUND = 404


class GuardRefusedError(RefusedError):
    """A guard refused a call the seller ruled out for verification runs."""


def refuse(what: str) -> GuardRefusedError:
    return GuardRefusedError(f"verify-etsy-listings refused: {what} (real runs stay drafts)")


# --- the throwaway workspace's real config ------------------------------------------------


def copy_live_config(root: Path) -> None:
    """The live shop's ids, defaults, keys and garment setup, read-only. Listings, designs,
    orders and the Etsy sign-in are never copied."""
    for name in COPIED_FILES:
        shutil.copy2(LIVE_WORKSPACE / name, root / name)
    for name in OVERLAID_DIRS:
        if (LIVE_WORKSPACE / name).is_dir():
            shutil.copytree(LIVE_WORKSPACE / name, root / name, dirs_exist_ok=True)


def prepare_stock_listing(root: Path, listing: str) -> None:
    """The live garment profile wants a print-size design and a price for each of its sizes;
    the fixture's design is a thumbnail and its sizes are named differently. The design is
    synthetic, made here, so no real design leaves the live workspace."""
    art = _print_size_art(PRINT_DESIGN_SIZE, background=(0, 0, 0, 0))
    art.save(root / "designs" / f"{PRINT_DESIGN}.png")
    path = root / "listings" / listing / "listing.yaml"
    document = yaml.safe_load(path.read_text(encoding="utf-8"))
    document["design"] = {"default": f"designs/{PRINT_DESIGN}.png"}
    document["prices"] = dict.fromkeys(_profile_sizes(root, document), TEST_PRICE)
    path.write_bytes(yaml.safe_dump(document, sort_keys=False).encode())


def prepare_custom_listing(root: Path, listing: str) -> None:
    """The custom listing deploys as a real draft too: the live profile's sizes priced, copy
    that says it is a test, and one sample whose print-size synthetic proof every gallery
    mockup prints (a custom listing's mockups show a sample, not a design file)."""
    from tests.support.builders import write_sample  # noqa: PLC0415 -- real runs only

    folder = write_sample(
        root, SAMPLE, proofs={"v1": ("2026-12-03T09:00:00Z", (0, 0, 0))}, listing=listing
    )
    _print_size_art(SAMPLE_PROOF_SIZE, background=(0, 255, 0, 255)).save(
        folder / "proofs" / "v1.png"
    )
    # Answered as a seller's sample is, so a real Generate has a subject to draw.
    shutil.copyfile(SAMPLE_PHOTO, folder / SAMPLE_PHOTO.name)
    record = json.loads((folder / "sample.json").read_bytes())
    record.update(label="Biscuit", answers={"photo": SAMPLE_PHOTO.name, "name": "BISCUIT"})
    (folder / "sample.json").write_bytes(json.dumps(record).encode())
    path = root / "listings" / listing / "listing.yaml"
    document = yaml.safe_load(path.read_text(encoding="utf-8"))
    document["prices"] = dict.fromkeys(_profile_sizes(root, document), TEST_PRICE)
    etsy = document.setdefault("etsy", {})
    etsy["title"] = CUSTOM_TITLE
    etsy.setdefault("description", {})["lead"] = TEST_LEAD
    for entry in document.get("media", []):
        if isinstance(entry, dict):
            entry["sample"] = {"id": SAMPLE, "proof": "v1"}
    path.write_bytes(yaml.safe_dump(document, sort_keys=False).encode())


def _profile_sizes(root: Path, document: dict[str, Any]) -> list[str]:
    profile_path = root / "garment-profiles" / f"{document['garment_profile']}.yaml"
    return list(yaml.safe_load(profile_path.read_text(encoding="utf-8"))["sizes"])


def _print_size_art(size: tuple[int, int], *, background: tuple[int, int, int, int]) -> Any:
    from PIL import Image, ImageDraw  # noqa: PLC0415 -- real runs only

    image = Image.new("RGBA", size, background)
    draw = ImageDraw.Draw(image)
    width, height = size
    draw.ellipse(
        (width // 6, height // 8, width * 5 // 6, height * 7 // 8), fill=(200, 90, 40, 255)
    )
    draw.rectangle(
        (width // 3, height // 3, width * 2 // 3, height * 2 // 3), fill=(40, 60, 50, 255)
    )
    return image


def pre_write_agent_settings(root: Path) -> None:
    """The run's workspace for the design agent's Etsy root and Kie key; Admin's Set up keeps
    these when it adds its own keys."""
    path = root / ".claude" / "settings.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    env = {"ETSY_LISTINGS_ROOT": str(root), "ETSY_API_WORKSPACE": str(root)}
    path.write_bytes(json.dumps({"env": env}, indent=2).encode())


def copy_live_sign_in(root: Path) -> None:
    target = connections.etsy_tokens_file(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(LIVE_TOKENS, target)


def never_refresh_sign_in() -> None:
    """Every Etsy token store in this process "refreshes" by taking the live file's current
    token, read-only, and refuses when that is stale too. No refresh request reaches Etsy."""

    def take_live_token(refresh_token: str) -> TokenResponse:
        del refresh_token
        live = StoredTokens.parse(json.loads(LIVE_TOKENS.read_bytes()))
        now = datetime.now(UTC)
        if live is None or not live.is_fresh(now):
            expired = f"{live.expires_at:%H:%M} UTC" if live else "an unreadable time"
            raise EtsyAuthError(
                "verify-etsy-listings never refreshes the Etsy sign-in, and the live app's "
                f"access token expired at {expired}. Open the live app's Admin page (it "
                "refreshes the sign-in), then retry"
            )
        remaining = int((live.expires_at - now).total_seconds())
        return TokenResponse(live.access_token, live.refresh_token, remaining, live.scope)

    def token_store(root: Path, **_options: Any) -> TokenStore:
        return TokenStore(connections.etsy_tokens_file(root), refresh=take_live_token)

    connections.etsy_token_store = token_store  # type: ignore[assignment]  # -- the one seam every Etsy client builds its token store through


def write_design_run_settings(root: Path, project: str) -> None:
    path = root / "settings.yaml"
    document = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None
    document = document or {}
    custom = document.setdefault("custom_designs", {})
    custom.setdefault("design_runs", {}).update(t3_project=project, max_concurrent=2)
    custom.setdefault("budget", {}).update(max_spend=RUN_SPEND, max_generations=RUN_GENERATIONS)
    document.pop("backup", None)
    path.write_bytes(yaml.safe_dump(document).encode())


# --- the ledger of what the run made ------------------------------------------------------


class Ledger:
    def __init__(self, evidence: Path) -> None:
        self.path = evidence / LEDGER

    def add(self, kind: str, ident: object, **detail: object) -> None:
        line = {"kind": kind, "id": str(ident), "at": datetime.now(UTC).isoformat(), **detail}
        with self.path.open("a", encoding="utf-8") as ledger:
            ledger.write(json.dumps(line) + "\n")

    def ids(self, kind: str) -> list[str]:
        if not self.path.exists():
            return []
        lines = self.path.read_text(encoding="utf-8").splitlines()
        found = [json.loads(line) for line in lines if line.strip()]
        return list(dict.fromkeys(e["id"] for e in found if e["kind"] == kind))


# --- guards -------------------------------------------------------------------------------


class _Passthrough:
    def __init__(self, inner: Any, ledger: Ledger) -> None:
        self._inner = inner
        self._ledger = ledger

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


class EtsyListingGuard(_Passthrough):
    """Drafts only: no listing becomes active, and only the run's own drafts are deleted."""

    def create_draft_listing(self, shop_id: int, draft: Any) -> Any:
        _refuse_activation(getattr(draft, "state", None))
        listing = self._inner.create_draft_listing(shop_id, draft)
        self._ledger.add("etsy_listing", listing.listing_id, shop=shop_id)
        return listing

    def update_listing(self, shop_id: int, listing_id: int, patch: dict[str, Any]) -> Any:
        _refuse_activation(patch.get("state"))
        return self._inner.update_listing(shop_id, listing_id, patch)

    def delete_listing(self, listing_id: int) -> None:
        if str(listing_id) not in self._ledger.ids("etsy_listing"):
            raise refuse(f"deleting Etsy listing {listing_id}, which this run did not create")
        self._inner.delete_listing(listing_id)


def _refuse_activation(state: object) -> None:
    if state is not None and str(state) not in DRAFT_STATES:
        raise refuse(f"setting an Etsy listing's state to {state!r}")


class PrintifyGuard(_Passthrough):
    """Products are recorded for cleanup; only the run's own are deleted."""

    def create_product(self, shop_id: int, spec: Any) -> Any:
        product = self._inner.create_product(shop_id, spec)
        self._ledger.add("printify_product", product.id, shop=shop_id)
        return product

    def upload_image(self, file_name: str, contents: bytes) -> Any:
        upload = self._inner.upload_image(file_name, contents)
        self._ledger.add("printify_upload", upload.id, file=file_name)
        return upload

    def delete_product(self, shop_id: int, product_id: str) -> None:
        if product_id not in self._ledger.ids("printify_product"):
            raise refuse(f"deleting Printify product {product_id}, which this run did not create")
        self._inner.delete_product(shop_id, product_id)


class PrintifyOrderGuard(_Passthrough):
    """No Printify order is created (the client has no call that sends one to production)."""

    def create_order(self, shop_id: int, spec: Any) -> str:
        """Refused as Printify refuses a bad order (a definite 4xx), so fulfilment blocks the
        order with this reason instead of retrying."""
        external = getattr(spec, "external_id", "?")
        self._ledger.add("printify_order_refused", external, shop=shop_id)
        raise PrintifyApiError(
            403, code=None, reason=str(refuse(f"creating a Printify order for {external}"))
        )


class ReceiptGuard(_Passthrough):
    """No real buyer's receipt is read, and no receipt is written."""

    def receipts_changed_since(self, shop_id: int, since: int) -> list[Any]:
        del shop_id, since
        return []

    def get_receipt(self, shop_id: int, receipt_id: int) -> Any:
        """A seeded order's receipt is made up here (a test recipient, the cassette's address);
        a real buyer's is never read."""
        if receipt_id not in set(RECEIPTS.values()):
            raise refuse(f"reading Etsy receipt {receipt_id} in shop {shop_id}")
        raw = etsy_cassette("receipt-paid.json")
        lines = [t | {"receipt_id": receipt_id} for t in raw["transactions"]]
        made_up = {"receipt_id": receipt_id, "name": TEST_RECIPIENT, "transactions": lines}
        return Receipt.model_validate(raw | made_up)

    def create_receipt_shipment(self, *args: Any, **kwargs: Any) -> Any:
        del args, kwargs
        raise refuse("pushing a shipment to an Etsy receipt")


class SpendCappedHost(LocalCliHost):
    """The real ``t3``, refusing to start or send a design-run turn once the run's spend
    reaches the cap, and never giving T3 the seeded Generating order's turn: only a run someone
    asks for spends. Every order (and listing's samples) has one thread; ``thread start``
    opens it with the first turn and ``thread send`` adds each later one."""

    def __init__(self, root: Path) -> None:
        self._root = root

    def run(self, argv: Any, **kwargs: Any) -> Any:
        verb = list(argv[1:3])
        if verb in (["thread", "start"], ["thread", "send"]):
            brief = str(kwargs.get("input_text") or "")
            if _held(brief):
                # T3 never sees it: the order's "thread" stays busy, so the order stays
                # Generating until the run's own time limit ends it.
                return _completed(argv, {"threadId": HELD_THREAD, "runId": "held"})
            if spend(self._root) >= SPEND_CAP:
                spent = spend(self._root)
                message = f"{refuse(f'a design run: this run has spent ${spent} of ${SPEND_CAP}')}"
                return subprocess.CompletedProcess(list(argv), 1, "", message)
        if verb == ["thread", "show"] and HELD_THREAD in argv:
            held = {"threadId": HELD_THREAD, "status": "running", "activeRunId": "held"}
            return _completed(argv, {"thread": held, "messages": [], "error": None})
        return super().run(argv, **kwargs)


HELD_THREAD = "verify-etsy-listings-held"
"""The thread id the seeded Generating order's turn is given instead of a real one."""


def _held(brief: str) -> bool:
    run = re.search(r"^Run: (\S+)$", brief, re.MULTILINE)
    return bool(run and run.group(1).startswith(f"{HELD_RECEIPT}-"))


def _completed(argv: Any, payload: dict[str, Any]) -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess(list(argv), 0, json.dumps(payload), "")


def spend(root: Path) -> Decimal:
    """Kittl and Kie spend so far: every design run's ledger, refunds left out."""
    return sum((_ledger_spend(path) for path in root.rglob("ledger.jsonl")), Decimal(0))


def _ledger_spend(path: Path) -> Decimal:
    lines = path.read_text(encoding="utf-8").splitlines()
    entries = [json.loads(line) for line in lines if line.strip()]
    failed = {e["id"] for e in entries if e.get("state") == "failed"}
    kept = [e for e in entries if e.get("state") == "reserved" and e["id"] not in failed]
    return sum((Decimal(str(e.get("cost", 0))) for e in kept), Decimal(0))


def guarded_clients(root: Path, ledger: Ledger) -> ClientFactories:
    real = DEFAULT_CLIENTS
    return replace(
        real,
        etsy_listing=lambda r: EtsyListingGuard(real.etsy_listing(r), ledger),
        printify=lambda w: PrintifyGuard(real.printify(w), ledger),
        printify_orders=lambda w: PrintifyOrderGuard(real.printify_orders(w), ledger),
        etsy_receipts=lambda r: ReceiptGuard(real.etsy_receipts(r), ledger),
        cli_host=SpendCappedHost(root),
    )


def guarded_context(ledger: Ledger) -> Callable[..., RunContext]:
    """Deploy's run context: the real clients, behind the same guards."""

    def build(workspace: Workspace, on_event: Any = None, **kwargs: Any) -> RunContext:
        context = _REAL_RUN_CONTEXT(workspace, on_event, **kwargs)
        etsy = EtsyListingGuard(context.etsy, ledger) if context.etsy else None
        printify = PrintifyGuard(context.printify, ledger) if context.printify else None
        return replace(context, etsy=etsy, printify=printify)

    return build


_REAL_RUN_CONTEXT = connections.run_context


def guard_cli_process(state: RunState) -> None:
    """For ``verify.py cli`` children: the same sign-in, guards and refusals as the server."""
    never_refresh_sign_in()
    ledger = Ledger(Path(state.evidence))
    connections.run_context = guarded_context(ledger)  # type: ignore[assignment]  # -- the CLI reads it from the module

    def printify_client(workspace: Workspace, **_options: Any) -> PrintifyGuard:
        return PrintifyGuard(DEFAULT_CLIENTS.printify(workspace), ledger)

    connections.printify_client = printify_client  # type: ignore[assignment]  # -- as above


def finishing_orders_job(workspace: Workspace, clients: ClientFactories) -> Callable[[], None]:
    """Fulfilment's last step for each finishing order: the print file is uploaded to Printify
    for real, then the order guard refuses the create, which blocks the order with that reason."""
    from etsy_listings.core.application.orders.printify_orders import (  # noqa: PLC0415 -- real runs only
        PrintifyFulfilment,
        place_printify_order,
    )
    from etsy_listings.core.orders import OrderStore  # noqa: PLC0415 -- as above

    fulfilment = PrintifyFulfilment(
        uploads=clients.printify(workspace),
        orders=clients.printify_orders(workspace),
        catalog=clients.catalog(workspace),
        receipts=clients.etsy_receipts(workspace.root),
    )

    def place() -> None:
        store = OrderStore(workspace)
        for order in store.all_custom():
            if order.status == "finishing":
                place_printify_order(workspace, order.receipt, fulfilment, at=datetime.now(UTC))

    return place


# --- T3 Code ------------------------------------------------------------------------------


def t3_command(real_home: Path) -> Path:
    return real_home / ".t3" / "bin" / "t3.cmd"


def add_t3_project(state: RunState) -> str:
    title = T3_TITLE.format(run=state.run)
    added = _t3(state, "project", "add", state.workspace, "--title", title)
    found = re.search(r"Added project (\S+)", added)
    if found is None:
        raise RuntimeError(f"t3 project add said: {added}")
    return found.group(1)


def remove_t3_project(state: RunState) -> str:
    if not state.t3_project:
        return "no T3 project"
    return _t3(state, "project", "remove", state.t3_project, "--force").strip() or "removed"


def _t3(state: RunState, *args: str) -> str:
    command = [str(t3_command(Path(state.real_home))), *args]
    done = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)
    if done.returncode:
        raise RuntimeError(f"t3 {' '.join(args)} failed: {done.stderr or done.stdout}")
    return done.stdout


# --- cleanup ------------------------------------------------------------------------------


def teardown(state: RunState) -> list[str]:
    """Cancel the run's Printify orders, delete its products and Etsy drafts, remove its T3
    project. Returns the report; a line starting ``BY HAND`` needs the seller."""
    never_refresh_sign_in()
    root = Path(state.workspace)
    ledger = Ledger(Path(state.evidence))
    _record_lockfiles(root, ledger)
    report: list[str] = []
    for step in (_cancel_orders, _delete_products, _delete_drafts, _archive_uploads):
        report += _safely(step, root, ledger)
    report += _safely(lambda _r, _l: [f"T3 project: {remove_t3_project(state)}"], root, ledger)
    return report


def _safely(step: Callable[[Path, Ledger], list[str]], root: Path, ledger: Ledger) -> list[str]:
    try:
        return step(root, ledger)
    except Exception as failure:  # noqa: BLE001 -- every cleanup step runs; failures are reported
        return [f"BY HAND: {getattr(step, '__name__', 'step')} failed: {failure}"]


def _record_lockfiles(root: Path, ledger: Ledger) -> None:
    """Products and listings a deploy made reach the ledger through the guards; a lockfile
    also names any made through a path the guards did not see."""
    for lock_path in (root / "listings").glob(f"*/{layout.LOCK_FILE}"):
        lock = Lockfile.read(lock_path)
        remote = lock.remote if lock is not None else {}
        if remote.get(PRODUCT_ID_KEY):
            ledger.add("printify_product", remote[PRODUCT_ID_KEY], source=lock_path.parent.name)
        if remote.get(ETSY_LISTING_ID_KEY):
            ledger.add("etsy_listing", remote[ETSY_LISTING_ID_KEY], source=lock_path.parent.name)


def archive_uploads(ledger: Ledger, credentials_root: Path, transport: Any = None) -> list[str]:
    """Archive each Printify upload the run's ledger records (Printify's
    ``POST /v1/uploads/{id}/archive.json``), once; an upload the run did not record is never
    touched."""
    transport = transport or connections.printify_transport(credentials_root)
    archived = set(ledger.ids("printify_upload_archived"))
    report = []
    for upload in ledger.ids("printify_upload"):
        if upload in archived:
            report.append(f"Printify upload {upload}: already archived")
            continue
        transport.request("POST", f"/v1/uploads/{upload}/archive.json")
        ledger.add("printify_upload_archived", upload)
        report.append(f"Printify upload {upload}: archived")
    return report


def _archive_uploads(root: Path, ledger: Ledger) -> list[str]:
    return archive_uploads(ledger, root)


def _shop_ids(root: Path) -> tuple[int, int]:
    shop = yaml.safe_load((root / "shop.yaml").read_text(encoding="utf-8"))
    return int(shop["printify"]["shop_id"]), int(shop["etsy"]["shop_id"])


def _cancel_orders(root: Path, ledger: Ledger) -> list[str]:
    orders = DEFAULT_CLIENTS.printify_orders(Workspace.discover(root_override=root))
    printify_shop, _ = _shop_ids(root)
    report = []
    for order_id in ledger.ids("printify_order"):
        cancelled = orders.cancel_order(printify_shop, order_id)
        report.append(f"Printify order {order_id}: {getattr(cancelled, 'status', 'cancelled')}")
    return report


def _delete_products(root: Path, ledger: Ledger) -> list[str]:
    printify = DEFAULT_CLIENTS.printify(Workspace.discover(root_override=root))
    printify_shop, _ = _shop_ids(root)
    report = []
    for product_id in ledger.ids("printify_product"):
        printify.delete_product(printify_shop, product_id)
        report.append(f"Printify product {product_id}: deleted")
    return report


def listing_state(etsy: Any, listing_id: int) -> str | None:
    """The listing's Etsy state, or None when Etsy no longer has it (its batch read answers
    a missing id with a 404 instead of leaving it out)."""
    try:
        return etsy.listing_states([listing_id]).get(listing_id)
    except EtsyApiError as missing:
        if getattr(missing, "status_code", None) == HTTP_NOT_FOUND:
            return None
        raise


def _delete_drafts(root: Path, ledger: Ledger) -> list[str]:
    etsy = DEFAULT_CLIENTS.etsy_listing(root)
    report = []
    for listing_id in ledger.ids("etsy_listing"):
        state = listing_state(etsy, int(listing_id))
        if state is None:
            report.append(f"Etsy listing {listing_id}: already gone")
        elif state not in DRAFT_STATES:
            report.append(f"BY HAND: Etsy listing {listing_id} is {state}, not a draft; left alone")
        else:
            etsy.delete_listing(int(listing_id))
            gone = listing_state(etsy, int(listing_id)) is None
            report.append(
                f"Etsy draft {listing_id}: {'deleted' if gone else 'BY HAND: still there'}"
            )
    return report
